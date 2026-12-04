const { priceRuleRepository: PriceRule } = require("../../repositories/price-rule.repository");
const { bookingRepository: Booking } = require("../../repositories/booking.repository");
const {
  campaignRepository: Campaign,
  voucherRepository: Voucher,
} = require("../../repositories/finance.repository");
const { paymentTransactionRepository: PaymentTransaction } = require("../../repositories/ledger.repository");
const drinkService = require("./drink.service");
const voucherStock = require("./voucher-stock.service");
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
  const text = String(raw).trim();
  const match = text.match(/(?:T|\s|^)(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function toMinutes(hhmm) {
  const clock = parseClock(hhmm) || "00:00";
  const [h, m] = clock.split(":").map(Number);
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

function dayTypeOf(dateStr) {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? "weekend" : "weekday";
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
      const recovered = await paymentService.reconcileBeforeExpire(item);
      if (recovered) continue;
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
      $or: [{ items: { $exists: false } }, { items: { $size: 0 } }, { items: { $size: 1 } }],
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
  const markRange = (start, end) => {
    if (!start || !end) return;
    let cursor = toMinutes(start);
    const endMin = toMinutes(end);
    for (; cursor < endMin; cursor += 60) {
      taken.add(fromMinutes(cursor));
    }
  };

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
      markRange(line.timeStart, line.timeEnd);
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
      (r) => start >= toMinutes(r.timeStart) && start < toMinutes(r.timeEnd)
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

function matchesDayType(voucher, dateStr) {
  const dayType = voucher.day_type || "all";
  if (dayType === "all") return true;
  return dayTypeOf(dateStr) === dayType;
}

function matchesTimeWindow(voucher, timeStart) {
  const start = voucher.time_start || "";
  const end = voucher.time_end || "";
  if (!start && !end) return true;
  if (!start || !end || !timeStart) return false;
  const t = toMinutes(timeStart);
  return t >= toMinutes(start) && t < toMinutes(end);
}

function drinkEligibleTotal(drinks, productIds) {
  // product_ids rỗng = áp dụng mọi đồ uống trong đơn
  const allowed = new Set((productIds || []).map(String).filter(Boolean));
  return (drinks || []).reduce((sum, line) => {
    if (allowed.size && !allowed.has(String(line.drinkId))) return sum;
    return sum + Number(line.price || 0) * Number(line.qty || 0);
  }, 0);
}

function computeDiscount(voucher, base) {
  let discount = 0;
  if (voucher.discount_type === "fixed") {
    discount = voucher.discount_value;
  } else {
    discount = Math.round((base * voucher.discount_value) / 100);
    // Áp trần khi max_discount > 0 (kể cả voucher 100%)
    if (
      voucher.max_discount != null &&
      Number(voucher.max_discount) > 0
    ) {
      discount = Math.min(discount, voucher.max_discount);
    }
  }
  return Math.min(Math.max(discount, 0), base);
}

function normalizeVoucherCodes(input) {
  const fromArr = Array.isArray(input?.voucherCodes) ? input.voucherCodes : [];
  const fromSingle = input?.voucherCode ? [input.voucherCode] : [];
  return [
    ...new Set(
      [...fromArr, ...fromSingle]
        .map((c) => String(c || "").trim().toUpperCase())
        .filter(Boolean),
    ),
  ];
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Voucher: sân + nước có thể cộng dồn (mỗi scope tối đa 1 mã).
 * Voucher hoá đơn (order) dùng riêng — không ghép với sân/nước.
 * @param {object} input
 */
async function quotePrice(input) {
  // Backward compat: old call quotePrice({ price }, code, venueId)
  let courtPrice;
  let drinks = [];
  let drinkTotal = 0;
  let date = "";
  let timeStart = "";
  let venueId;
  let codes = [];

  let userId = null;
  let courtId = null;
  let courtIds = [];
  let venueIds = [];
  /** Optional multi-slot hints for day/time matching: [{ date, timeStart, courtId, courtPrice }] */
  let slotHints = [];
  if (input && typeof input === "object" && "courtPrice" in input) {
    courtPrice = Number(input.courtPrice) || 0;
    drinks = input.drinks || [];
    drinkTotal = Number(input.drinkTotal) || 0;
    date = input.date || "";
    timeStart = input.timeStart || "";
    venueId = input.venueId;
    venueIds = Array.isArray(input.venueIds)
      ? input.venueIds.filter(Boolean)
      : venueId
        ? [venueId]
        : [];
    courtId = input.courtId || null;
    courtIds = Array.isArray(input.courtIds)
      ? input.courtIds.map(String).filter(Boolean)
      : courtId
        ? [String(courtId)]
        : [];
    slotHints = Array.isArray(input.slotHints) ? input.slotHints : [];
    userId = input.userId || null;
    codes = normalizeVoucherCodes(input);
  } else {
    courtPrice = Number((input && input.price) || 0);
    codes = normalizeVoucherCodes({ voucherCode: arguments[1] });
    venueId = arguments[2];
    venueIds = venueId ? [venueId] : [];
    courtIds = [];
  }

  const orderTotal = courtPrice + drinkTotal;
  if (!codes.length) {
    return {
      courtPrice,
      drinkTotal,
      discount: 0,
      amount: orderTotal,
      subtotal: orderTotal,
      voucherCode: null,
      voucherCodes: [],
      voucherDiscounts: [],
    };
  }

  const now = new Date();
  const campaignIds = venueIds.length
    ? await Campaign.find({
        deleted: false,
        status: "active",
        $or: [
          { venue_ids: { $in: venueIds } },
          { venue_id: { $in: venueIds } },
        ],
      }).distinct("_id")
    : [];
  const vouchers = await Voucher.find({
    code: { $in: codes },
    deleted: false,
    status: { $ne: "inactive" },
    start_date: { $lte: now },
    end_date: { $gte: now },
    $expr: { $lt: ["$used_count", "$quantity"] },
    ...(venueIds.length
      ? {
          $or: [
            { venue_ids: { $in: venueIds } },
            { venue_id: { $in: venueIds } },
            ...(campaignIds.length ? [{ campaign_id: { $in: campaignIds } }] : []),
          ],
        }
      : {}),
  }).select(
    "code quantity used_count day_type time_start time_end apply_scope redeemed_user_ids court_ids discount_type discount_value max_discount min_order_amount product_ids",
  ).lean();

  const byCode = new Map(vouchers.map((v) => [v.code, v]));
  const missing = codes.filter((c) => !byCode.has(c));
  if (missing.length) {
    throw httpError(400, `Mã giảm giá không hợp lệ hoặc đã hết hạn: ${missing.join(", ")}`);
  }

  const byScope = new Map();
  for (const code of codes) {
    const voucher = byCode.get(code);
    if (voucher.quantity <= voucher.used_count) {
      throw httpError(400, `Mã ${code} đã hết lượt sử dụng`);
    }
    const scopedCourts = Array.isArray(voucher.court_ids)
      ? voucher.court_ids.map(String).filter(Boolean)
      : [];
    const candidateCourts = courtIds.length
      ? courtIds
      : courtId
        ? [String(courtId)]
        : [];
    if (candidateCourts.length && scopedCourts.length) {
      const hit = candidateCourts.some((id) => scopedCourts.includes(String(id)));
      if (!hit) {
        throw httpError(400, `Mã ${code} không áp dụng cho sân này`);
      }
    }
    const hints =
      slotHints.length > 0
        ? slotHints
        : date
          ? [{ date, timeStart, courtId, courtPrice }]
          : [];
    if (hints.length) {
      const dayOk = hints.some((h) => matchesDayType(voucher, h.date));
      if (!dayOk) {
        throw httpError(400, `Mã ${code} không áp dụng cho ngày này`);
      }
      const timeOk = hints.some((h) => matchesTimeWindow(voucher, h.timeStart));
      if (!timeOk) {
        throw httpError(400, `Mã ${code} không áp dụng cho khung giờ này`);
      }
    }
    const scope = voucher.apply_scope || "court";
    if (byScope.has(scope)) {
      throw httpError(400, "Mỗi loại voucher chỉ được chọn 1 mã (sân / đồ uống / hoá đơn / tài khoản)");
    }
    if (scope === "account") {
      if (!userId) {
        throw httpError(400, `Mã ${code} dành cho tài khoản — vui lòng đăng nhập`);
      }
      const redeemed = (voucher.redeemed_user_ids || []).map(String);
      if (redeemed.includes(String(userId))) {
        throw httpError(400, `Bạn đã sử dụng mã ${code} rồi (mỗi tài khoản chỉ 1 lần)`);
      }
    }
    byScope.set(scope, voucher);
  }

  // Rule: hoá đơn đứng một mình; sân (+ đồ uống) có thể kèm voucher tài khoản (xài 1 lần)
  if (byScope.has("order") && (byScope.has("court") || byScope.has("drink") || byScope.has("account"))) {
    throw httpError(
      400,
      "Voucher hoá đơn phải dùng riêng, không cộng với voucher sân / đồ uống / tài khoản",
    );
  }

  let courtDiscount = 0;
  let drinkDiscount = 0;
  let orderDiscount = 0;
  let accountDiscount = 0;
  const voucherDiscounts = [];

  const courtVoucher = byScope.get("court");
  if (courtVoucher) {
    const scopedCourts = Array.isArray(courtVoucher.court_ids)
      ? courtVoucher.court_ids.map(String).filter(Boolean)
      : [];
    const hints =
      slotHints.length > 0
        ? slotHints
        : [{ date, timeStart, courtId, courtPrice }];
    let courtBase = 0;
    if (slotHints.length > 0) {
      for (const h of hints) {
        if (!matchesDayType(courtVoucher, h.date)) continue;
        if (!matchesTimeWindow(courtVoucher, h.timeStart)) continue;
        if (
          scopedCourts.length &&
          h.courtId &&
          !scopedCourts.includes(String(h.courtId))
        ) {
          continue;
        }
        courtBase += Number(h.courtPrice) || 0;
      }
    } else {
      courtBase = courtPrice;
    }
    if (courtBase <= 0) {
      throw httpError(400, `Mã ${courtVoucher.code} không áp dụng cho sân trong đơn`);
    }
    if (courtBase < (courtVoucher.min_order_amount || 0)) {
      throw httpError(400, `Đơn chưa đủ điều kiện áp dụng mã ${courtVoucher.code}`);
    }
    courtDiscount = computeDiscount(courtVoucher, courtBase);
    voucherDiscounts.push({
      code: courtVoucher.code,
      applyScope: "court",
      discount: courtDiscount,
    });
  }

  const drinkVoucher = byScope.get("drink");
  if (drinkVoucher) {
    let base = drinkEligibleTotal(drinks, drinkVoucher.product_ids);
    if (base <= 0 && (drinks || []).length > 0 && (drinkVoucher.product_ids || []).length > 0 && venueId) {
      const { drinkRepository: Drink } = require("../../repositories/drink.repository");
      const hasProductInVenue = await Drink.exists({
        _id: { $in: drinkVoucher.product_ids },
        venueId,
        status: "active",
      });
      if (!hasProductInVenue) {
        base = drinkEligibleTotal(drinks, []);
      }
    }
    if (base <= 0) {
      throw httpError(400, "Đơn không có đồ uống đủ điều kiện áp mã");
    }
    if (base < (drinkVoucher.min_order_amount || 0)) {
      throw httpError(400, `Đơn chưa đủ điều kiện áp dụng mã ${drinkVoucher.code}`);
    }
    drinkDiscount = computeDiscount(drinkVoucher, base);
    voucherDiscounts.push({
      code: drinkVoucher.code,
      applyScope: "drink",
      discount: drinkDiscount,
    });
  }

  const orderVoucher = byScope.get("order");
  if (orderVoucher) {
    if (orderTotal < (orderVoucher.min_order_amount || 0)) {
      throw httpError(400, `Đơn chưa đủ điều kiện áp dụng mã ${orderVoucher.code}`);
    }
    orderDiscount = computeDiscount(orderVoucher, orderTotal);
    voucherDiscounts.push({
      code: orderVoucher.code,
      applyScope: "order",
      discount: orderDiscount,
    });
  }

  const accountVoucher = byScope.get("account");
  if (accountVoucher) {
    // Tài khoản (xài 1 lần) áp trên phần còn lại sau giảm sân/đồ uống
    const accountBase = Math.max(orderTotal - courtDiscount - drinkDiscount, 0);
    if (accountBase < (accountVoucher.min_order_amount || 0)) {
      throw httpError(400, `Đơn chưa đủ điều kiện áp dụng mã ${accountVoucher.code}`);
    }
    accountDiscount = computeDiscount(accountVoucher, accountBase);
    voucherDiscounts.push({
      code: accountVoucher.code,
      applyScope: "account",
      discount: accountDiscount,
    });
  }

  const discount = courtDiscount + drinkDiscount + orderDiscount + accountDiscount;
  const appliedCodes = voucherDiscounts.map((v) => v.code);

  return {
    courtPrice,
    drinkTotal,
    discount,
    subtotal: orderTotal,
    amount: Math.max(orderTotal - discount, 0),
    voucherCode: appliedCodes.length ? appliedCodes.join(",") : null,
    voucherCodes: appliedCodes,
    voucherDiscounts,
  };
}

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
