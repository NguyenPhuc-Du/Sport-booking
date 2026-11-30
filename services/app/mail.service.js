const nodemailer = require("nodemailer");
const QRCode = require("qrcode");

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT) === 465,
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

function hasSmtpConfig() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function money(value) {
  return `${Number(value || 0).toLocaleString("vi-VN")} ₫`;
}

function formatDateVi(iso) {
  const raw = String(iso || "").trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return raw || "—";
}

function formatDateTimeVi(dateInput) {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function drinkLines(booking) {
  return (booking.drinks || []).map(
    (item) => `${item.name} x${item.qty}: ${money(Number(item.price || 0) * Number(item.qty || 0))}`,
  );
}

function renderKeyValueRows(rows) {
  return rows
    .filter(Boolean)
    .map(
      ([label, value, valueStyle = ""], idx, arr) => `
        <tr>
          <td style="padding:10px 0;${idx < arr.length - 1 ? "border-bottom:1px dashed #e2e8f0;" : ""}color:#64748b;font-size:14px;width:42%;vertical-align:top;">
            ${esc(label)}
          </td>
          <td style="padding:10px 0;${idx < arr.length - 1 ? "border-bottom:1px dashed #e2e8f0;" : ""}color:#0f172a;font-size:14px;font-weight:600;text-align:right;vertical-align:top;${valueStyle}">
            ${value}
          </td>
        </tr>`,
    )
    .join("");
}

function renderEmailLayout({
  preheader = "",
  headerBg = "linear-gradient(135deg,#0f172a 0%,#065f46 100%)",
  headerBgFallback = "#0f172a",
  badgeText = "SPORTZONE",
  badgeBg = "rgba(16,185,129,0.2)",
  badgeColor = "#6ee7b7",
  title = "",
  subtitle = "",
  greeting = "",
  introHtml = "",
  bodyHtml = "",
  footerNote = "Đây là email tự động từ hệ thống SportZone. Vui lòng không trả lời trực tiếp email này.",
}) {
  const year = new Date().getFullYear();
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
    ${esc(preheader || title)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f1f5f9;padding:32px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 25px -5px rgba(15,23,42,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:${headerBg};background-color:${headerBgFallback};padding:28px 32px;text-align:left;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <div style="display:inline-block;padding:5px 12px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;letter-spacing:0.8px;text-transform:uppercase;">
                      ${esc(badgeText)}
                    </div>
                  </td>
                  <td align="right" style="color:#94a3b8;font-size:12px;font-weight:600;letter-spacing:0.5px;">
                    SPORTZONE.VN
                  </td>
                </tr>
              </table>
              <h1 style="margin:16px 0 6px 0;color:#ffffff;font-size:22px;line-height:1.35;font-weight:800;">
                ${esc(title)}
              </h1>
              ${
                subtitle
                  ? `<p style="margin:0;color:#cbd5e1;font-size:14px;line-height:1.5;">${esc(subtitle)}</p>`
                  : ""
              }
            </td>
          </tr>

          <!-- Content -->
          <tr>
            <td style="padding:28px 32px;">
              ${
                greeting
                  ? `<p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0f172a;">${esc(greeting)}</p>`
                  : ""
              }
              ${
                introHtml
                  ? `<div style="margin:0 0 22px 0;font-size:14px;line-height:1.65;color:#334155;">${introHtml}</div>`
                  : ""
              }
              ${bodyHtml}
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:22px 32px;text-align:center;">
              <p style="margin:0 0 6px 0;font-size:13px;font-weight:700;color:#0f172a;">
                SportZone — Nền tảng đặt sân thể thao trực tuyến
              </p>
              <p style="margin:0 0 8px 0;font-size:12px;line-height:1.6;color:#64748b;">
                ${esc(footerNote)}
              </p>
              <p style="margin:0;font-size:12px;color:#94a3b8;">
                © ${year} SportZone. Hỗ trợ khách hàng: 1900 6868 · support@sportzone.vn
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildOtpMailContent(code, purpose) {
  const isRegister = purpose === "register";
  const subject = isRegister
    ? "[SportZone] Mã OTP xác minh đăng ký tài khoản"
    : "[SportZone] Mã OTP đặt lại mật khẩu tài khoản";

  const title = isRegister
    ? "Xác minh đăng ký tài khoản"
    : "Yêu cầu đặt lại mật khẩu";
  const subtitle = isRegister
    ? "Hoàn tất bước xác thực bảo mật để kích hoạt tài khoản SportZone của bạn"
    : "Sử dụng mã xác thực một lần (OTP) bên dưới để tạo mật khẩu mới";

  const accentColor = isRegister ? "#059669" : "#2563eb";
  const accentBg = isRegister ? "#ecfdf5" : "#eff6ff";
  const accentBorder = isRegister ? "#a7f3d0" : "#bfdbfe";

  const bodyHtml = `
    <div style="background-color:${accentBg};border:1px solid ${accentBorder};border-radius:14px;padding:24px;text-align:center;margin:0 0 22px 0;">
      <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:${accentColor};margin-bottom:10px;">
        MÃ XÁC THỰC OTP (6 CHỮ SỐ)
      </div>
      <div style="display:inline-block;background-color:#ffffff;border:2px dashed ${accentColor};border-radius:12px;padding:14px 28px;font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:800;letter-spacing:10px;color:#0f172a;">
        ${esc(code)}
      </div>
      <div style="margin-top:12px;font-size:13px;color:#475569;">
        Mã có hiệu lực trong vòng <strong style="color:#0f172a;">05 phút</strong> kể từ khi nhận được email này.
      </div>
    </div>

    <div style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;font-size:13px;line-height:1.6;color:#92400e;">
      <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai. Nhân viên SportZone sẽ không bao giờ yêu cầu bạn cung cấp mã OTP. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.
    </div>
  `;

  const html = renderEmailLayout({
    preheader: `Mã OTP SportZone của bạn là ${code} (hiệu lực 5 phút)`,
    headerBg: isRegister
      ? "linear-gradient(135deg,#0f172a 0%,#065f46 100%)"
      : "linear-gradient(135deg,#0f172a 0%,#1e3a8a 100%)",
    badgeText: isRegister ? "XÁC THỰC TÀI KHOẢN" : "BẢO MẬT TÀI KHOẢN",
    badgeBg: isRegister ? "rgba(16,185,129,0.22)" : "rgba(59,130,246,0.25)",
    badgeColor: isRegister ? "#6ee7b7" : "#93c5fd",
    title,
    subtitle,
    greeting: "Xin chào Quý khách,",
    introHtml: isRegister
      ? "Cảm ơn bạn đã đăng ký tài khoản tại <strong>SportZone</strong>. Vui lòng nhập mã OTP bên dưới vào ứng dụng để hoàn tất kích hoạt tài khoản:"
      : "Hệ thống vừa nhận được yêu cầu đặt lại mật khẩu cho tài khoản <strong>SportZone</strong> liên kết với địa chỉ email này. Vui lòng nhập mã OTP bên dưới để tiếp tục:",
    bodyHtml,
  });

  const text = [
    title,
    `Mã OTP của bạn là: ${code}`,
    `Mã có hiệu lực trong 5 phút.`,
    `Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`,
  ].join("\n");

  return { subject, text, html };
}

function bookingLineItems(booking) {
  if (Array.isArray(booking.items) && booking.items.length) {
    return booking.items;
  }
  return [
    {
      facilityName: booking.facilityName,
      courtName: booking.courtName,
      date: booking.date,
      time: booking.time,
      courtPrice: booking.courtPrice,
      drinkTotal: booking.drinkTotal,
      drinks: booking.drinks,
      discount: 0,
    },
  ];
}

function buildBookingMailContent(booking) {
  const subject = `[SportZone] Xác nhận đặt sân & biên lai thanh toán #${booking.code}`;
  const customerName = booking.customerName || booking.guestName || "Quý khách";
  const lineItems = bookingLineItems(booking);
  const multi = lineItems.length > 1;
  const subtotal =
    booking.subtotal != null
      ? Number(booking.subtotal)
      : Number(booking.courtPrice || 0) + Number(booking.drinkTotal || 0);
  const discount = Number(booking.discount || 0);
  const dateFormatted = formatDateVi(booking.date);

  const lines = [
    `Xin chào ${customerName},`,
    ``,
    `Đơn đặt sân của bạn tại SportZone đã được thanh toán và xác nhận thành công.`,
    `Mã đơn: ${booking.code}`,
    `Mã GD VNPay: ${booking.vnpTransactionNo || "—"}`,
    ``,
  ];
  lineItems.forEach((item, idx) => {
    lines.push(
      multi ? `— Sân ${idx + 1} —` : `— Chi tiết sân —`,
      `Cơ sở: ${item.facilityName || "—"}`,
      `Sân: ${item.courtName || "—"}`,
      `Ngày: ${formatDateVi(item.date)}`,
      `Giờ: ${item.time || "—"}`,
      `Giá thuê sân: ${money(item.courtPrice)}`,
    );
    const itemDrinks = drinkLines(item);
    if (itemDrinks.length) {
      lines.push(`Đồ uống: ${money(item.drinkTotal)}`);
      itemDrinks.forEach((d) => lines.push(`  - ${d}`));
    }
    if (Number(item.discount) > 0) {
      lines.push(`Giảm dòng: -${money(item.discount)}`);
    }
    lines.push(``);
  });
  lines.push(`Tạm tính (trước giảm): ${money(subtotal)}`);
  if (discount > 0) {
    lines.push(
      `Giảm voucher${booking.voucherCode ? ` (${booking.voucherCode})` : ""}: -${money(discount)}`,
    );
  }
  lines.push(`Thanh toán (sau giảm): ${money(booking.amount)}`);
  lines.push(``);
  lines.push(
    `Vui lòng đến sân trước 10-15 phút và xuất trình mã QR hoặc mã đơn ${booking.code} tại quầy để check-in.`,
  );

  const scheduleBlocks = lineItems
    .map((item, idx) => {
      const rows = renderKeyValueRows([
        multi ? [`Sân #${idx + 1}`, esc(item.courtName || "—")] : null,
        ["Cơ sở thể thao", esc(item.facilityName || "—")],
        ["Sân thi đấu", esc(item.courtName || "—")],
        ["Ngày thi đấu", esc(formatDateVi(item.date))],
        ["Khung giờ", `<span style="color:#0284c7;">${esc(item.time || "—")}</span>`],
        ["Giá thuê sân", esc(money(item.courtPrice))],
        Number(item.drinkTotal) > 0
          ? [
              "Đồ uống",
              `<div>${esc(money(item.drinkTotal))}</div>${(item.drinks || [])
                .map(
                  (d) =>
                    `<div style="font-size:13px;font-weight:500;color:#334155;margin-top:2px;">• ${esc(d.name)} × ${Number(d.qty || 0)}</div>`,
                )
                .join("")}`,
            ]
          : null,
        Number(item.discount) > 0
          ? [
              "Giảm dòng",
              `<span style="color:#059669;">− ${esc(money(item.discount))}</span>`,
            ]
          : null,
      ]);
      return `
        <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:12px;">
          <div style="font-size:13px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:10px;">
            ${multi ? `Lịch đặt sân ${idx + 1}` : "Thông tin lịch đặt sân"}
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            ${rows}
          </table>
        </div>`;
    })
    .join("");

  const paymentItems = [
    ["Tạm tính (trước giảm)", esc(money(subtotal))],
  ];
  if (discount > 0) {
    paymentItems.push([
      `Giảm voucher${booking.voucherCode ? ` (${booking.voucherCode})` : ""}`,
      `<span style="color:#059669;">− ${esc(money(discount))}</span>`,
    ]);
  }
  paymentItems.push([
    "Thanh toán (sau giảm)",
    `<span style="color:#059669;font-weight:800;">${esc(money(booking.amount))}</span>`,
  ]);
  const paymentRows = renderKeyValueRows(paymentItems);

  const bodyHtml = `
    <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:14px;padding:18px 20px;margin-bottom:22px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td>
            <div style="font-size:12px;font-weight:700;color:#047857;text-transform:uppercase;letter-spacing:0.6px;">
              TỔNG ĐÃ THANH TOÁN
            </div>
            <div style="font-size:26px;font-weight:800;color:#065f46;margin-top:4px;">
              ${esc(money(booking.amount))}
            </div>
          </td>
          <td align="right" style="vertical-align:middle;">
            <span style="display:inline-block;background-color:#059669;color:#ffffff;font-size:12px;font-weight:700;padding:6px 12px;border-radius:999px;">
              ✓ ĐÃ GIỮ SÂN${multi ? ` · ${lineItems.length} SÂN` : ""}
            </span>
          </td>
        </tr>
      </table>
    </div>

    <div style="margin-bottom:8px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${renderKeyValueRows([
          ["Mã đặt sân", `<span style="font-family:monospace;font-size:15px;color:#059669;">#${esc(booking.code)}</span>`],
          ["Phương thức thanh toán", `VNPay${booking.vnpTransactionNo ? ` (Mã GD: ${esc(booking.vnpTransactionNo)})` : ""}`],
        ])}
      </table>
    </div>

    ${scheduleBlocks}

    <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:22px;">
      <div style="font-size:13px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:10px;">
        Chi tiết biên lai
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${paymentRows}
      </table>
    </div>

    <div style="background-color:#ffffff;border:2px dashed #94a3b8;border-radius:14px;padding:22px;text-align:center;margin-bottom:20px;">
      <div style="font-size:12px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.8px;margin-bottom:6px;">
        VÉ CHECK-IN ĐIỆN TỬ (QR CODE)
      </div>
      <p style="margin:0 0 14px 0;font-size:13px;color:#64748b;">
        Đưa mã QR này hoặc đọc mã đơn <strong>#${esc(booking.code)}</strong> cho nhân viên tại quầy khi đến nhận sân
      </p>
      <div style="display:inline-block;padding:12px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
        <img src="cid:booking-qr" alt="QR check-in ${esc(booking.code)}" width="180" height="180" style="display:block;" />
      </div>
    </div>

    <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 16px;font-size:12.5px;line-height:1.6;color:#1e3a8a;">
      <strong>Chính sách hủy & hoàn tiền:</strong>
      Hủy trước giờ thi đấu <strong>≥ 24 giờ</strong> được hoàn <strong>100%</strong>;
      từ <strong>6 – 24 giờ</strong> hoàn <strong>50%</strong>;
      dưới <strong>6 giờ</strong> không áp dụng hoàn tiền. Trường hợp cơ sở chủ động hủy sân, khách hàng luôn được hoàn <strong>100%</strong>.
    </div>
  `;

  const subtitleFacilities = multi
    ? `${lineItems.length} sân · ${booking.facilityName || "SportZone"}`
    : booking.facilityName || "SportZone";

  const html = renderEmailLayout({
    preheader: `Đặt sân thành công #${booking.code} · ${subtitleFacilities} (${dateFormatted} · ${booking.time || ""})`,
    headerBg: "linear-gradient(135deg,#0f172a 0%,#065f46 100%)",
    badgeText: "THANH TOÁN THÀNH CÔNG",
    badgeBg: "rgba(16,185,129,0.22)",
    badgeColor: "#6ee7b7",
    title: "Xác nhận đặt sân thành công",
    subtitle: `Mã đặt sân #${booking.code} · ${subtitleFacilities}`,
    greeting: `Xin chào ${customerName},`,
    introHtml:
      "Cảm ơn bạn đã đặt sân qua <strong>SportZone</strong>. Giao dịch thanh toán của bạn đã được ghi nhận và khung giờ thi đấu đã được giữ chỗ thành công.",
    bodyHtml,
  });

  return { subject, text: lines.join("\n"), html };
}

function buildBookingCancelledMailContent(booking) {
  const isOwnerCancel = booking.cancelledBy === "owner";
  const isRefundCompleted = booking.refundCompleted === true || booking.refundStatus === "completed";
  const customerName = booking.customerName || booking.guestName || "Quý khách";
  const dateFormatted = formatDateVi(booking.date);
  const timeFormatted = booking.time || `${booking.timeStart || ""} - ${booking.timeEnd || ""}`.trim();
  const refundAmount = Number(booking.refundAmount || 0);
  const refundPercent = Number(booking.refundPercent || 0);

  let subject;
  let badgeText;
  let title;
  let subtitle;
  let headerBg;
  let badgeBg;
  let badgeColor;
  let introHtml;

  if (isRefundCompleted && !isOwnerCancel) {
    subject = `[SportZone] Xác nhận đã hoàn tiền đơn đặt sân #${booking.code}`;
    badgeText = "HOÀN TIỀN THÀNH CÔNG";
    title = "Đã hoàn tất hoàn tiền đơn đặt sân";
    subtitle = `Mã đơn #${booking.code} · ${booking.facilityName || "SportZone"}`;
    headerBg = "linear-gradient(135deg,#0f172a 0%,#065f46 100%)";
    badgeBg = "rgba(16,185,129,0.22)";
    badgeColor = "#6ee7b7";
    introHtml = `Khoản tiền hoàn cho đơn đặt sân <strong>#${esc(booking.code)}</strong> của bạn đã được bộ phận đối soát SportZone xử lý hoàn tất.`;
  } else if (isOwnerCancel) {
    subject = `[SportZone] Thông báo hủy lịch đặt sân #${booking.code} từ cơ sở ${booking.facilityName || ""}`.trim();
    badgeText = "CƠ SỞ HỦY LỊCH ĐẶT SÂN";
    title = "Thông báo hủy lịch đặt sân từ cơ sở";
    subtitle = `Mã đơn #${booking.code} · ${booking.facilityName || "SportZone"}`;
    headerBg = "linear-gradient(135deg,#4c0519 0%,#9f1239 100%)";
    badgeBg = "rgba(251,113,133,0.25)";
    badgeColor = "#fecdd3";
    introHtml = `Rất tiếc, cơ sở <strong>${esc(booking.facilityName || "thi đấu")}</strong> vừa thông báo hủy lịch đặt sân <strong>#${esc(booking.code)}</strong> của bạn do thay đổi lịch vận hành hoặc bảo trì sân đột xuất. Theo chính sách bảo vệ người chơi của <strong>SportZone</strong>, mọi đơn đã thanh toán bị hủy bởi chủ sân đều được <strong>hoàn tiền 100%</strong>.`;
  } else {
    subject = `[SportZone] Xác nhận hủy đơn đặt sân #${booking.code}`;
    badgeText = "XÁC NHẬN HỦY ĐƠN";
    title = "Đơn đặt sân của bạn đã được hủy";
    subtitle = `Mã đơn #${booking.code} · ${booking.facilityName || "SportZone"}`;
    headerBg = "linear-gradient(135deg,#0f172a 0%,#78350f 100%)";
    badgeBg = "rgba(251,191,36,0.22)";
    badgeColor = "#fde68a";
    introHtml = `Hệ thống SportZone xác nhận yêu cầu hủy đơn đặt sân <strong>#${esc(booking.code)}</strong> của bạn đã được xử lý. Dưới đây là chi tiết đơn hủy và thông tin hoàn tiền theo chính sách:`;
  }

  let refundStatusLabel = "Không phát sinh hoàn tiền";
  let refundStatusColor = "#64748b";
  let refundBannerBg = "#f8fafc";
  let refundBannerBorder = "#e2e8f0";

  if (refundAmount > 0) {
    if (booking.refundStatus === "completed") {
      refundStatusLabel = "✓ Đã hoàn tiền thành công về tài khoản thanh toán";
      refundStatusColor = "#059669";
      refundBannerBg = "#ecfdf5";
      refundBannerBorder = "#a7f3d0";
    } else {
      refundStatusLabel = "⏳ Đang xử lý hoàn tiền (dự kiến 1–3 ngày làm việc)";
      refundStatusColor = "#d97706";
      refundBannerBg = "#fffbeb";
      refundBannerBorder = "#fde68a";
    }
  }

  const cancelLines = bookingLineItems(booking);
  const cancelCourtSummary =
    cancelLines.length > 1
      ? cancelLines
          .map(
            (item, idx) =>
              `#${idx + 1} ${item.facilityName || "—"} · ${item.courtName || "—"} · ${formatDateVi(item.date)} · ${item.time || "—"}`,
          )
          .join("<br/>")
      : null;
  const bookingRows = renderKeyValueRows([
    ["Mã đặt sân", `<span style="font-family:monospace;font-size:15px;color:#e11d48;">#${esc(booking.code)}</span>`],
    cancelCourtSummary
      ? ["Các sân trong đơn", cancelCourtSummary]
      : ["Cơ sở thể thao", esc(booking.facilityName || "—")],
    cancelCourtSummary ? null : ["Sân thi đấu", esc(booking.courtName || "—")],
    cancelCourtSummary ? null : ["Ngày thi đấu", esc(dateFormatted)],
    cancelCourtSummary ? null : ["Khung giờ", esc(timeFormatted || "—")],
    ["Người thực hiện hủy", isOwnerCancel ? "Chủ sân / Cơ sở vận hành" : "Khách hàng"],
    ["Thời gian cập nhật", esc(formatDateTimeVi(booking.cancelledAt || new Date()))],
    ["Lý do hủy / Ghi chú", esc(booking.cancelReason || (isOwnerCancel ? "Hoàn 100% — cơ sở hủy đơn" : "Khách hàng hủy đơn"))],
  ]);

  const refundRows = renderKeyValueRows([
    ["Tổng giá trị đơn", esc(money(booking.amount))],
    ["Tỷ lệ hoàn tiền áp dụng", `${refundPercent}%`],
    [
      "Số tiền hoàn trả",
      `<span style="font-size:17px;font-weight:800;color:${refundAmount > 0 ? "#059669" : "#64748b"};">${esc(money(refundAmount))}</span>`,
    ],
    [
      "Trạng thái hoàn tiền",
      `<span style="color:${refundStatusColor};font-weight:700;">${esc(refundStatusLabel)}</span>`,
    ],
  ]);

  const bodyHtml = `
    <!-- Refund Highlight Box -->
    <div style="background-color:${refundBannerBg};border:1px solid ${refundBannerBorder};border-radius:14px;padding:18px 20px;margin-bottom:20px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td>
            <div style="font-size:12px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.6px;">
              SỐ TIỀN HOÀN TRẢ (${refundPercent}%)
            </div>
            <div style="font-size:26px;font-weight:800;color:${refundAmount > 0 ? "#059669" : "#334155"};margin-top:4px;">
              ${esc(money(refundAmount))}
            </div>
            <div style="font-size:13px;font-weight:600;color:${refundStatusColor};margin-top:4px;">
              ${esc(refundStatusLabel)}
            </div>
          </td>
        </tr>
      </table>
    </div>

    <!-- Cancelled Booking Details -->
    <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:18px;">
      <div style="font-size:13px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:10px;">
        Thông tin lịch đặt sân đã hủy
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${bookingRows}
      </table>
    </div>

    <!-- Refund Breakdown -->
    <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;margin-bottom:18px;">
      <div style="font-size:13px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:10px;">
        Chi tiết đối soát hoàn tiền
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${refundRows}
      </table>
    </div>

    <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 16px;font-size:12.5px;line-height:1.6;color:#1e3a8a;">
      <strong>Hướng dẫn nhận tiền hoàn:</strong>
      ${
        refundAmount > 0
          ? "Tiền hoàn sẽ được chuyển trả về tài khoản ngân hàng / ví VNPay bạn đã sử dụng khi thanh toán. Nếu cần hỗ trợ kiểm tra tiến độ hoàn tiền, vui lòng liên hệ hotline 1900 6868 và cung cấp mã đơn <strong>#" +
            esc(booking.code) +
            "</strong>."
          : "Đơn đặt sân này chưa phát sinh giao dịch thanh toán hoặc thuộc khung giờ không áp dụng hoàn tiền theo quy định. Bạn có thể mở ứng dụng SportZone để chọn đặt khung giờ mới bất kỳ lúc nào."
      }
    </div>
  `;

  const html = renderEmailLayout({
    preheader: `${title} #${booking.code} — Số tiền hoàn: ${money(refundAmount)} (${refundPercent}%)`,
    headerBg,
    headerBgFallback: isOwnerCancel ? "#881337" : "#0f172a",
    badgeText,
    badgeBg,
    badgeColor,
    title,
    subtitle,
    greeting: `Xin chào ${customerName},`,
    introHtml,
    bodyHtml,
  });

  const text = [
    `Xin chào ${customerName},`,
    title,
    `Mã đơn: ${booking.code}`,
    `Cơ sở: ${booking.facilityName || "—"}`,
    `Sân: ${booking.courtName || "—"}`,
    `Ngày: ${dateFormatted}`,
    `Giờ: ${timeFormatted || "—"}`,
    `Người hủy: ${isOwnerCancel ? "Chủ sân / Cơ sở" : "Khách hàng"}`,
    `Lý do: ${booking.cancelReason || "—"}`,
    `Tổng tiền đơn: ${money(booking.amount)}`,
    `Số tiền hoàn: ${money(refundAmount)} (${refundPercent}%)`,
    `Trạng thái hoàn tiền: ${refundStatusLabel}`,
  ].join("\n");

  return { subject, text, html };
}

function buildPayoutStatusMailContent(payout) {
  const isPaid = payout.status === "paid";
  const ownerName = payout.ownerName || "Quý đối tác Chủ sân";
  const bank = payout.bankSnapshot || {};
  const bankInfo = [bank.bankName, bank.accountNumber, bank.accountName].filter(Boolean).join(" · ") || "—";

  const subject = isPaid
    ? `[SportZone] Đã giải ngân thành công phiếu #${payout.code}`
    : `[SportZone] Thông báo trạng thái phiếu giải ngân #${payout.code}`;

  const rows = renderKeyValueRows([
    ["Mã phiếu giải ngân", `<span style="font-family:monospace;font-size:15px;">#${esc(payout.code)}</span>`],
    ["Kỳ đối soát", esc(`${payout.periodFrom || "—"} → ${payout.periodTo || "—"}`)],
    ["Số tiền giải ngân thực nhận", `<span style="color:#059669;font-size:16px;font-weight:800;">${esc(money(payout.netPayout))}</span>`],
    ["Tài khoản ngân hàng nhận", esc(bankInfo)],
    ["Mã giao dịch ngân hàng (UNC)", esc(payout.transferRef || "—")],
    ["Trạng thái", isPaid ? `<span style="color:#059669;">Đã chuyển khoản giải ngân</span>` : `<span style="color:#e11d48;">Từ chối / Chưa giải ngân</span>`],
    ["Ghi chú từ Admin", esc(payout.note || "—")],
  ]);

  const bodyHtml = `
    <div style="background-color:${isPaid ? "#ecfdf5" : "#fff1f2"};border:1px solid ${isPaid ? "#a7f3d0" : "#fecdd3"};border-radius:14px;padding:18px 20px;margin-bottom:20px;">
      <div style="font-size:12px;font-weight:700;color:${isPaid ? "#047857" : "#be123c"};text-transform:uppercase;letter-spacing:0.6px;">
        ${isPaid ? "SỐ TIỀN ĐÃ CHUYỂN KHOẢN GIẢI NGÂN" : "SỐ TIỀN YÊU CẦU RÚT"}
      </div>
      <div style="font-size:26px;font-weight:800;color:${isPaid ? "#065f46" : "#9f1239"};margin-top:4px;">
        ${esc(money(payout.netPayout))}
      </div>
    </div>

    <div style="background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:18px 20px;">
      <div style="font-size:13px;font-weight:800;color:#0f172a;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:10px;">
        Chi tiết phiếu giải ngân
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${rows}
      </table>
    </div>
  `;

  const html = renderEmailLayout({
    preheader: `${subject} — ${money(payout.netPayout)}`,
    headerBg: isPaid
      ? "linear-gradient(135deg,#0f172a 0%,#065f46 100%)"
      : "linear-gradient(135deg,#4c0519 0%,#9f1239 100%)",
    badgeText: isPaid ? "GIẢI NGÂN THÀNH CÔNG" : "CẬP NHẬT GIẢI NGÂN",
    badgeBg: isPaid ? "rgba(16,185,129,0.22)" : "rgba(251,113,133,0.25)",
    badgeColor: isPaid ? "#6ee7b7" : "#fecdd3",
    title: isPaid ? "Đã chuyển khoản giải ngân doanh thu" : "Thông báo cập nhật phiếu giải ngân",
    subtitle: `Mã phiếu #${payout.code}`,
    greeting: `Xin chào ${ownerName},`,
    introHtml: isPaid
      ? "Bộ phận tài chính – đối soát <strong>SportZone</strong> đã hoàn tất chuyển khoản giải ngân doanh thu cho cơ sở của bạn. Vui lòng kiểm tra biến động số dư tài khoản ngân hàng theo mã tham chiếu dưới đây:"
      : "Phiếu yêu cầu giải ngân của bạn vừa được cập nhật trạng thái từ bộ phận đối soát <strong>SportZone</strong>:",
    bodyHtml,
  });

  const text = [
    `Xin chào ${ownerName},`,
    subject,
    `Mã phiếu: ${payout.code}`,
    `Số tiền: ${money(payout.netPayout)}`,
    `Tài khoản nhận: ${bankInfo}`,
    `Mã giao dịch: ${payout.transferRef || "—"}`,
    `Ghi chú: ${payout.note || "—"}`,
  ].join("\n");

  return { subject, text, html };
}

module.exports.sendOtpMail = async (email, code, purpose) => {
  if (!hasSmtpConfig() || !email) return;
  const { subject, text, html } = buildOtpMailContent(code, purpose);
  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text,
    html,
  });
};

module.exports.sendBookingMail = async (email, booking) => {
  if (!hasSmtpConfig() || !email) return;
  const { subject, text, html } = buildBookingMailContent(booking);

  const qrPng = await QRCode.toBuffer(String(booking.code), {
    type: "png",
    width: 280,
    margin: 1,
    errorCorrectionLevel: "M",
  });

  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text,
    html,
    attachments: [
      {
        filename: `qr-${booking.code}.png`,
        content: qrPng,
        cid: "booking-qr",
        contentType: "image/png",
      },
    ],
  });
};

module.exports.sendBookingCancelledMail = async (email, booking) => {
  if (!hasSmtpConfig() || !email) return;
  const { subject, text, html } = buildBookingCancelledMailContent(booking);
  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text,
    html,
  });
};

module.exports.sendPayoutStatusMail = async (email, payout) => {
  if (!hasSmtpConfig() || !email) return;
  const { subject, text, html } = buildPayoutStatusMailContent(payout);
  await transporter.sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: email,
    subject,
    text,
    html,
  });
};

module.exports.buildOtpMailContent = buildOtpMailContent;
module.exports.buildBookingMailContent = buildBookingMailContent;
module.exports.buildBookingCancelledMailContent = buildBookingCancelledMailContent;
module.exports.buildPayoutStatusMailContent = buildPayoutStatusMailContent;
