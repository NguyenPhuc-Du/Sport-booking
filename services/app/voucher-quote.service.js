const {
  campaignRepository: Campaign,
  voucherRepository: Voucher,
} = require("../../repositories/finance.repository");
const { parseCodes } = require("./voucher-stock.service");

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function dayTypeOf(dateStr) {
  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6 ? "weekend" : "weekday";
}

function matchesDayType(voucher, dateStr) {
  const dayType = voucher.day_type || "all";
  return dayType === "all" || dayTypeOf(dateStr) === dayType;
}

function matchesTimeWindow(voucher, timeStart, toMinutes) {
  const start = voucher.time_start || "";
  const end = voucher.time_end || "";
  if (!start && !end) return true;
  if (!start || !end || !timeStart) return false;
  const t = toMinutes(timeStart);
  return t >= toMinutes(start) && t < toMinutes(end);
}

function drinkEligibleTotal(drinks, productIds) {
  const allowed = new Set((productIds || []).map(String).filter(Boolean));
  return (drinks || []).reduce((sum, line) => {
    if (allowed.size && !allowed.has(String(line.drinkId))) return sum;
    return sum + Number(line.price || 0) * Number(line.qty || 0);
  }, 0);
}

function computeDiscount(voucher, base) {
  let discount =
    voucher.discount_type === "fixed"
      ? voucher.discount_value
      : Math.round((base * voucher.discount_value) / 100);
  if (
    voucher.discount_type !== "fixed" &&
    voucher.max_discount != null &&
    Number(voucher.max_discount) > 0
  ) {
    discount = Math.min(discount, voucher.max_discount);
  }
  return Math.min(Math.max(discount, 0), base);
}

function normalizeVoucherCodes(input) {
  const fromArr = Array.isArray(input?.voucherCodes) ? input.voucherCodes : [];
  const fromSingle = input?.voucherCode ? [input.voucherCode] : [];
  return parseCodes([...fromArr, ...fromSingle]);
}

function parseQuoteInput(args) {
  const [input, legacyCode, legacyVenueId] = args;
  if (input && typeof input === "object" && "courtPrice" in input) {
    const venueId = input.venueId;
    const courtId = input.courtId || null;
    return {
      courtPrice: Number(input.courtPrice) || 0,
      drinks: input.drinks || [],
      drinkTotal: Number(input.drinkTotal) || 0,
      date: input.date || "",
      timeStart: input.timeStart || "",
      venueId,
      venueIds: Array.isArray(input.venueIds)
        ? input.venueIds.filter(Boolean)
        : venueId
          ? [venueId]
          : [],
      courtId,
      courtIds: Array.isArray(input.courtIds)
        ? input.courtIds.map(String).filter(Boolean)
        : courtId
          ? [String(courtId)]
          : [],
      slotHints: Array.isArray(input.slotHints) ? input.slotHints : [],
      userId: input.userId || null,
      codes: normalizeVoucherCodes(input),
    };
  }
  return {
    courtPrice: Number((input && input.price) || 0),
    drinks: [],
    drinkTotal: 0,
    date: "",
    timeStart: "",
    venueId: legacyVenueId,
    venueIds: legacyVenueId ? [legacyVenueId] : [],
    courtId: null,
    courtIds: [],
    slotHints: [],
    userId: null,
    codes: normalizeVoucherCodes({ voucherCode: legacyCode }),
  };
}

function applyScopeDiscount(voucher, base, scope, voucherDiscounts) {
  if (base < (voucher.min_order_amount || 0)) {
    throw httpError(400, `Đơn chưa đủ điều kiện áp dụng mã ${voucher.code}`);
  }
  const discount = computeDiscount(voucher, base);
  voucherDiscounts.push({ code: voucher.code, applyScope: scope, discount });
  return discount;
}

function createQuotePrice(toMinutes) {
  /**
   * Voucher: sân + nước có thể cộng dồn (mỗi scope tối đa 1 mã).
   * Voucher hoá đơn (order) dùng riêng — không ghép với sân/nước.
   */
  return async function quotePrice() {
    const {
      courtPrice,
      drinks,
      drinkTotal,
      date,
      timeStart,
      venueId,
      venueIds,
      courtId,
      courtIds,
      slotHints,
      userId,
      codes,
    } = parseQuoteInput(arguments);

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
    })
      .select(
        "code quantity used_count day_type time_start time_end apply_scope redeemed_user_ids court_ids discount_type discount_value max_discount min_order_amount product_ids",
      )
      .lean();

    const byCode = new Map(vouchers.map((v) => [v.code, v]));
    const missing = codes.filter((c) => !byCode.has(c));
    if (missing.length) {
      throw httpError(
        400,
        `Mã giảm giá không hợp lệ hoặc đã hết hạn: ${missing.join(", ")}`,
      );
    }

    const candidateCourts = courtIds.length
      ? courtIds
      : courtId
        ? [String(courtId)]
        : [];
    const hints =
      slotHints.length > 0
        ? slotHints
        : date
          ? [{ date, timeStart, courtId, courtPrice }]
          : [];

    const byScope = new Map();
    for (const code of codes) {
      const voucher = byCode.get(code);
      if (voucher.quantity <= voucher.used_count) {
        throw httpError(400, `Mã ${code} đã hết lượt sử dụng`);
      }
      const scopedCourts = Array.isArray(voucher.court_ids)
        ? voucher.court_ids.map(String).filter(Boolean)
        : [];
      if (
        candidateCourts.length &&
        scopedCourts.length &&
        !candidateCourts.some((id) => scopedCourts.includes(String(id)))
      ) {
        throw httpError(400, `Mã ${code} không áp dụng cho sân này`);
      }
      if (hints.length) {
        if (!hints.some((h) => matchesDayType(voucher, h.date))) {
          throw httpError(400, `Mã ${code} không áp dụng cho ngày này`);
        }
        if (!hints.some((h) => matchesTimeWindow(voucher, h.timeStart, toMinutes))) {
          throw httpError(400, `Mã ${code} không áp dụng cho khung giờ này`);
        }
      }
      const scope = voucher.apply_scope || "court";
      if (byScope.has(scope)) {
        throw httpError(
          400,
          "Mỗi loại voucher chỉ được chọn 1 mã (sân / đồ uống / hoá đơn / tài khoản)",
        );
      }
      if (scope === "account") {
        if (!userId) {
          throw httpError(400, `Mã ${code} dành cho tài khoản — vui lòng đăng nhập`);
        }
        if ((voucher.redeemed_user_ids || []).map(String).includes(String(userId))) {
          throw httpError(
            400,
            `Bạn đã sử dụng mã ${code} rồi (mỗi tài khoản chỉ 1 lần)`,
          );
        }
      }
      byScope.set(scope, voucher);
    }

    if (
      byScope.has("order") &&
      (byScope.has("court") || byScope.has("drink") || byScope.has("account"))
    ) {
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
      const courtBase =
        slotHints.length > 0
          ? slotHints.reduce((sum, h) => {
              if (!matchesDayType(courtVoucher, h.date)) return sum;
              if (!matchesTimeWindow(courtVoucher, h.timeStart, toMinutes)) return sum;
              if (
                scopedCourts.length &&
                h.courtId &&
                !scopedCourts.includes(String(h.courtId))
              ) {
                return sum;
              }
              return sum + (Number(h.courtPrice) || 0);
            }, 0)
          : courtPrice;
      if (courtBase <= 0) {
        throw httpError(
          400,
          `Mã ${courtVoucher.code} không áp dụng cho sân trong đơn`,
        );
      }
      courtDiscount = applyScopeDiscount(
        courtVoucher,
        courtBase,
        "court",
        voucherDiscounts,
      );
    }

    const drinkVoucher = byScope.get("drink");
    if (drinkVoucher) {
      let base = drinkEligibleTotal(drinks, drinkVoucher.product_ids);
      if (
        base <= 0 &&
        drinks.length > 0 &&
        (drinkVoucher.product_ids || []).length > 0 &&
        venueId
      ) {
        const { drinkRepository: Drink } = require("../../repositories/drink.repository");
        const hasProductInVenue = await Drink.exists({
          _id: { $in: drinkVoucher.product_ids },
          venueId,
          status: "active",
        });
        if (!hasProductInVenue) base = drinkEligibleTotal(drinks, []);
      }
      if (base <= 0) {
        throw httpError(400, "Đơn không có đồ uống đủ điều kiện áp mã");
      }
      drinkDiscount = applyScopeDiscount(
        drinkVoucher,
        base,
        "drink",
        voucherDiscounts,
      );
    }

    const orderVoucher = byScope.get("order");
    if (orderVoucher) {
      orderDiscount = applyScopeDiscount(
        orderVoucher,
        orderTotal,
        "order",
        voucherDiscounts,
      );
    }

    const accountVoucher = byScope.get("account");
    if (accountVoucher) {
      const accountBase = Math.max(orderTotal - courtDiscount - drinkDiscount, 0);
      accountDiscount = applyScopeDiscount(
        accountVoucher,
        accountBase,
        "account",
        voucherDiscounts,
      );
    }

    const discount =
      courtDiscount + drinkDiscount + orderDiscount + accountDiscount;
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
  };
}

module.exports = {
  dayTypeOf,
  computeDiscount,
  createQuotePrice,
};
