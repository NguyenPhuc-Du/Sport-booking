const FULL_REFUND_HOURS = 24;
const PARTIAL_REFUND_HOURS = 6;
const PARTIAL_REFUND_PERCENT = 50;

function bookingStartDate(booking) {
  if (!booking || !booking.date || !booking.timeStart) return null;
  // Vietnam timezone (+07:00)
  const dt = new Date(`${booking.date}T${booking.timeStart}:00+07:00`);
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function hoursUntilStart(booking, now = new Date()) {
  const start = bookingStartDate(booking);
  if (!start) return 0;
  return (start.getTime() - now.getTime()) / (60 * 60 * 1000);
}

/**
 * Calculates refund eligibility according to SportZone cancellation policy:
 * - Unpaid (pending_payment): no money collected -> 0đ (not_applicable)
 * - Owner cancels paid booking: 100% refund
 * - User cancels paid booking:
 *   - >= 24h before match start: 100% refund
 *   - 6h..24h before match start: 50% refund
 *   - < 6h before match start: 0% refund
 */
function calculateRefund(booking, cancelledBy = "user", now = new Date()) {
  const amount = Math.round(Number(booking?.amount) || 0);
  const isPaid =
    booking &&
    booking.status !== "pending_payment" &&
    booking.paymentMethod !== "cash" &&
    amount > 0;

  if (!isPaid) {
    return {
      eligible: false,
      percent: 0,
      amount: 0,
      status: "not_applicable",
      reason:
        booking?.paymentMethod === "cash"
          ? "Đơn thanh toán tiền mặt tại sân"
          : "Đơn chưa thanh toán",
    };
  }

  if (cancelledBy === "owner" || cancelledBy === "system") {
    return {
      eligible: true,
      percent: 100,
      amount,
      status: "pending",
      reason: "Hoàn 100% — cơ sở / hệ thống hủy đơn",
    };
  }

  const hours = hoursUntilStart(booking, now);
  if (hours >= FULL_REFUND_HOURS) {
    return {
      eligible: true,
      percent: 100,
      amount,
      status: "pending",
      reason: `Hoàn 100% — hủy trước giờ chơi trên ${FULL_REFUND_HOURS} giờ`,
    };
  }
  if (hours >= PARTIAL_REFUND_HOURS) {
    return {
      eligible: true,
      percent: PARTIAL_REFUND_PERCENT,
      amount: Math.round((amount * PARTIAL_REFUND_PERCENT) / 100),
      status: "pending",
      reason: `Hoàn ${PARTIAL_REFUND_PERCENT}% — hủy trước giờ chơi từ ${PARTIAL_REFUND_HOURS} đến ${FULL_REFUND_HOURS} giờ`,
    };
  }

  return {
    eligible: false,
    percent: 0,
    amount: 0,
    status: "not_applicable",
    reason: `Không hoàn tiền — hủy sát giờ chơi dưới ${PARTIAL_REFUND_HOURS} giờ`,
  };
}

module.exports = {
  FULL_REFUND_HOURS,
  PARTIAL_REFUND_HOURS,
  PARTIAL_REFUND_PERCENT,
  hoursUntilStart,
  calculateRefund,
};
