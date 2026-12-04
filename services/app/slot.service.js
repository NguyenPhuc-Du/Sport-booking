const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const { paymentTransactionRepository: PaymentTransaction } = require("../../repositories/ledger.repository");
const drinkService = require("./drink.service");
const voucherStock = require("./voucher-stock.service");
const { dayTypeOf, createQuotePrice } = require("./voucher-quote.service");
const cache = require("../../helpers/memory-cache");

const TIME_ZONE = "Asia/Ho_Chi_Minh";
const PRICE_TTL = 60 * 1000;

/**
 * Chuẩn hoá giờ về HH:mm. Hỗ trợ "8:30", "08:30:00", ISO date.
 * Trả null nếu không parse được.
 */
function parseClock(raw) {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: TIME_ZONE,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(raw);
    const hour = parts.find((p) => p.type === "hour")?.value;
    const minute = parts.find((p) => p.type === "minute")?.value;
    if (hour != null && minute != null) return `${hour}:${minute}`;
  }
  const match = String(raw).trim().match(/(?:T|\s|^)(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function toMinutes(hhmm) {
  const [h, m] = (parseClock(hhmm) || "00:00").split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(mins) {
  const safe = ((Number(mins) % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Khung đặt sân luôn theo giờ chẵn (…:00). */
function hourFloorMinutes(mins) {
  return Math.floor(mins / 60) * 60;
}

function hourCeilMinutes(mins) {
  return Math.ceil(mins / 60) * 60;
}

function nowInVietnam() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type).value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}

async function expireStablePending() {
  const expired = await Booking.find({
    status: "pending_payment",
    expiresAt: { $lte: new Date() },
  });
  if (!expired.length) return;

  let paymentService = null;
  const toCancelIds = [];

  for (const item of expired) {
    // Reconcile against VNPay QueryDR before expiring, in case IPN dropped
    try {
      if (!paymentService) paymentService = require("./payment.service");
      if (await paymentService.reconcileBeforeExpire(item)) continue;
    } catch (_) {}
    toCancelIds.push(item._id);
  }

  if (!toCancelIds.length) return;

  await Promise.all([
    Booking.updateMany(
      { _id: { $in: toCancelIds }, status: "pending_payment" },
      {
        $set: {
          status: "cancelled",
          statusLabel: "HẾT HẠN THANH TOÁN",
          cancelledAt: new Date(),
          cancelledBy: "system",
          cancelReason: "Hết thời gian giữ chỗ 15 phút",
        },
      },
    ),
    PaymentTransaction.updateMany(
      { bookingId: { $in: toCancelIds }, status: "pending" },
      { $set: { status: "expired" } },
    ),
  ]);
  await Promise.all(
    toCancelIds.flatMap((id) => [
      drinkService.releaseDrinks(id),
      voucherStock.releaseVouchers(id),
    ]),
  );
}

function lineIsPast(line, now, fallbackDate, fallbackEnd) {
  const date = line.date || fallbackDate;
  const timeEnd = line.timeEnd || fallbackEnd;
  if (!date || !timeEnd) return false;
  return date < now.date || (date === now.date && timeEnd <= now.time);
}

async function completePastBookings(filter = {}) {
  const now = nowInVietnam();
  // Đơn 1 sân / legacy: dùng date + timeEnd top-level
  await Booking.updateMany(
    {
      ...filter,
      status: "upcoming",
      $or: [
        { items: { $exists: false } },
        { items: { $size: 0 } },
        { items: { $size: 1 } },
      ],
      $and: [
        {
          $or: [
            { date: { $lt: now.date } },
            { date: now.date, timeEnd: { $lte: now.time } },
          ],
        },
      ],
    },
    { $set: { status: "completed", statusLabel: "HOÀN THÀNH" } },
  );

  // Đơn gộp nhiều sân: chỉ hoàn thành khi MỌI item đã qua giờ kết thúc
  const multi = await Booking.find({
    ...filter,
    status: "upcoming",
    "items.1": { $exists: true },
  })
    .select("_id items date timeEnd")
    .lean();
  const doneIds = multi
    .filter((booking) =>
      (booking.items || []).every((line) =>
        lineIsPast(line, now, booking.date, booking.timeEnd),
      ),
    )
    .map((booking) => booking._id);
  if (doneIds.length) {
    await Booking.updateMany(
      { _id: { $in: doneIds } },
      { $set: { status: "completed", statusLabel: "HOÀN THÀNH" } },
    );
  }
}

async function takenStarts(courtId, date) {
  await expireStablePending();
  const cid = String(courtId);
  const bookings = await Booking.find({
    status: { $in: ["pending_payment", "upcoming", "completed"] },
    $or: [
      { courtId, date },
      { "items.courtId": courtId, "items.date": date },
    ],
  })
    .select("courtId date timeStart timeEnd items")
    .lean();

  const taken = new Set();
  for (const booking of bookings) {
    const lines =
      Array.isArray(booking.items) && booking.items.length
        ? booking.items
        : [
            {
              courtId: booking.courtId,
              date: booking.date,
              timeStart: booking.timeStart,
              timeEnd: booking.timeEnd,
            },
          ];
    for (const line of lines) {
      if (String(line.courtId) !== cid || line.date !== date) continue;
      if (!line.timeStart || !line.timeEnd) continue;
      const endMin = toMinutes(line.timeEnd);
      for (let cursor = toMinutes(line.timeStart); cursor < endMin; cursor += 60) {
        taken.add(fromMinutes(cursor));
      }
    }
  }
  return taken;
}

async function buildSlots(venue, courtId, date) {
  // Slot vẫn theo giờ chẵn: bắt đầu từ giờ chẵn >= giờ mở, kết thúc ở giờ chẵn <= giờ đóng
  let start = hourCeilMinutes(toMinutes(parseClock(venue.open_time) || "06:00"));
  const end = hourFloorMinutes(toMinutes(parseClock(venue.close_time) || "22:00"));
  const now = nowInVietnam();
  const nowMinutes = toMinutes(now.time);

  const dayType = dayTypeOf(date);
  const [rules, taken] = await Promise.all([
    cache.remember(`price:${courtId}:${dayType}`, PRICE_TTL, () =>
      PriceRule.find({
        court: courtId,
        status: "active",
        dayType: { $in: [dayType, "all"] },
      }).lean(),
    ),
    takenStarts(courtId, date),
  ]);

  const slots = [];
  for (; start + 60 <= end; start += 60) {
    const matched = rules.find(
      (r) => start >= toMinutes(r.timeStart) && start < toMinutes(r.timeEnd),
    );
    if (!matched) continue;

    const time = fromMinutes(start);
    const past = date < now.date || (date === now.date && start <= nowMinutes);
    slots.push({
      time,
      price: matched.pricePerHour,
      peak: false,
      available: !taken.has(time) && !past,
    });
  }
  return slots;
}

async function findSlot(venue, courtId, date, time) {
  const slots = await buildSlots(venue, courtId, date);
  return slots.find((s) => s.time === time) || null;
}

const quotePrice = createQuotePrice(toMinutes);

module.exports = {
  buildSlots,
  findSlot,
  quotePrice,
  fromMinutes,
  toMinutes,
  parseClock,
  nowInVietnam,
  expireStablePending,
  completePastBookings,
};
