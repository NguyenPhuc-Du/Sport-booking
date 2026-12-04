/**
 * Sinh 1 file SVG chứa đủ bảng + cột (mô hình SQL).
 * Output: docs/erd-sport-booking-full.svg
 */
const fs = require("fs");
const path = require("path");

const COL_H = 18;
const HEADER_H = 28;
const PAD_X = 10;
const CHAR_W = 7.2;
const MIN_W = 220;
const GAP_X = 36;
const GAP_Y = 40;
const MARGIN = 40;

/** @type {{name:string, cols:string[]}[]} */
const tables = [
  {
    name: "users",
    cols: [
      "bigint id PK",
      "string full_name",
      "string email UK",
      "string phone UK",
      "string password_hash",
      "string avatar_url",
      "string status",
      "string role",
      "int token_version",
      "string bank_name",
      "string bank_account_number",
      "string bank_account_name",
      "string bank_branch",
      "datetime last_login_at",
      "datetime deleted_at",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "roles",
    cols: [
      "bigint id PK",
      "string code UK",
      "string name",
      "text description",
      "boolean is_system",
      "boolean is_protected",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "permissions",
    cols: [
      "bigint id PK",
      "string code UK",
      "string group_name",
      "string name",
      "text description",
      "boolean is_sensitive",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "user_roles",
    cols: ["bigint id PK", "bigint user_id FK", "bigint role_id FK", "datetime created_at"],
  },
  {
    name: "role_permissions",
    cols: ["bigint id PK", "bigint role_id FK", "bigint permission_id FK", "datetime created_at"],
  },
  {
    name: "menu_items",
    cols: [
      "bigint id PK",
      "string code UK",
      "string label",
      "string path",
      "string icon",
      "string parent_code",
      "int sort_order",
      "string required_permission",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "otps",
    cols: [
      "bigint id PK",
      "string email",
      "string code_hash",
      "string purpose",
      "string payload_full_name",
      "string payload_phone",
      "string payload_password_hash",
      "int attempts",
      "datetime expires_at",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "venues",
    cols: [
      "bigint id PK",
      "bigint owner_id FK",
      "string name",
      "string address",
      "string district",
      "string city",
      "string open_time",
      "string close_time",
      "text description",
      "string image_url",
      "boolean deleted",
      "string status",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "court_types",
    cols: [
      "bigint id PK",
      "string name UK",
      "string icon_url",
      "text description",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "courts",
    cols: [
      "bigint id PK",
      "bigint venue_id FK",
      "bigint court_type_id FK",
      "string name",
      "string surface",
      "string capacity",
      "text note",
      "string status",
      "boolean deleted",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "court_images",
    cols: ["bigint id PK", "bigint court_id FK", "string image_url", "int sort_order"],
  },
  {
    name: "price_rules",
    cols: [
      "bigint id PK",
      "string name",
      "bigint court_id FK",
      "string day_type",
      "string time_start",
      "string time_end",
      "decimal price_per_hour",
      "string status",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "bookings",
    cols: [
      "bigint id PK",
      "bigint user_id FK",
      "string guest_name",
      "string guest_phone",
      "string code UK",
      "string bill_code",
      "string status",
      "string status_label",
      "bigint facility_id FK",
      "string facility_name",
      "bigint court_id FK",
      "string court_name",
      "date play_date",
      "string time_start",
      "string time_end",
      "string time_label",
      "decimal court_price",
      "decimal discount",
      "decimal drink_total",
      "decimal subtotal",
      "decimal amount",
      "boolean stock_released",
      "boolean voucher_reserved",
      "boolean voucher_released",
      "string idempotency_key",
      "int payment_attempts",
      "string latest_txn_ref",
      "string payment_method",
      "string vnp_transaction_no",
      "string vnp_pay_date",
      "datetime paid_at",
      "datetime expires_at",
      "string booked_at",
      "decimal refund_amount",
      "decimal refund_percent",
      "string refund_status",
      "datetime cancelled_at",
      "string cancelled_by",
      "string cancel_reason",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "booking_items",
    cols: [
      "bigint id PK",
      "bigint booking_id FK",
      "bigint facility_id FK",
      "string facility_name",
      "bigint court_id FK",
      "string court_name",
      "date play_date",
      "string time_start",
      "string time_end",
      "string time_label",
      "decimal hours",
      "decimal court_price",
      "decimal discount",
      "decimal drink_total",
    ],
  },
  {
    name: "booking_drinks",
    cols: [
      "bigint id PK",
      "bigint booking_id FK",
      "bigint drink_id FK",
      "string name",
      "decimal price",
      "int qty",
    ],
  },
  {
    name: "booking_item_drinks",
    cols: [
      "bigint id PK",
      "bigint booking_item_id FK",
      "bigint drink_id FK",
      "string name",
      "decimal price",
      "int qty",
    ],
  },
  {
    name: "booking_vouchers",
    cols: [
      "bigint id PK",
      "bigint booking_id FK",
      "string code",
      "string apply_scope",
      "decimal discount",
    ],
  },
  {
    name: "booking_item_vouchers",
    cols: [
      "bigint id PK",
      "bigint booking_item_id FK",
      "string code",
      "string apply_scope",
      "decimal discount",
    ],
  },
  {
    name: "payment_transactions",
    cols: [
      "bigint id PK",
      "string txn_ref UK",
      "bigint booking_id FK",
      "string booking_code",
      "bigint user_id FK",
      "bigint owner_id FK",
      "string provider",
      "decimal amount",
      "int attempt",
      "string status",
      "string vnp_transaction_no",
      "string vnp_response_code",
      "string vnp_pay_date",
      "string vnp_bank_code",
      "datetime ipn_received_at",
      "datetime paid_at",
      "decimal refund_amount",
      "string refund_status",
      "string refund_reason",
      "datetime refunded_at",
      "json raw_callback",
      "json raw_ipn",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "campaigns",
    cols: [
      "bigint id PK",
      "bigint owner_id FK",
      "bigint venue_id FK",
      "string name",
      "text description",
      "datetime start_date",
      "datetime end_date",
      "string status",
      "boolean deleted",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "campaign_venues",
    cols: ["bigint id PK", "bigint campaign_id FK", "bigint venue_id FK"],
  },
  {
    name: "vouchers",
    cols: [
      "bigint id PK",
      "bigint campaign_id FK",
      "string code UK",
      "bigint owner_id FK",
      "string name",
      "bigint venue_id FK",
      "string apply_scope",
      "string day_type",
      "string time_start",
      "string time_end",
      "string discount_type",
      "decimal discount_value",
      "decimal max_discount",
      "decimal min_order_amount",
      "int quantity",
      "int used_count",
      "datetime start_date",
      "datetime end_date",
      "string status",
      "boolean deleted",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "voucher_venues",
    cols: ["bigint id PK", "bigint voucher_id FK", "bigint venue_id FK"],
  },
  {
    name: "voucher_courts",
    cols: ["bigint id PK", "bigint voucher_id FK", "bigint court_id FK"],
  },
  {
    name: "voucher_products",
    cols: ["bigint id PK", "bigint voucher_id FK", "bigint drink_id FK"],
  },
  {
    name: "voucher_redemptions",
    cols: ["bigint id PK", "bigint voucher_id FK", "bigint user_id FK", "datetime redeemed_at"],
  },
  {
    name: "drinks",
    cols: [
      "bigint id PK",
      "string name",
      "bigint venue_id FK",
      "string image",
      "decimal price",
      "decimal cost_price",
      "int stock",
      "string supplier_label",
      "string status",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "suppliers",
    cols: [
      "bigint id PK",
      "bigint owner_id FK",
      "string name",
      "string phone",
      "string address",
      "text note",
      "string status",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "sales",
    cols: [
      "bigint id PK",
      "string code UK",
      "bigint venue_id FK",
      "string venue_name",
      "bigint booking_id FK",
      "string guest_name",
      "string guest_phone",
      "decimal subtotal",
      "decimal discount",
      "string voucher_code",
      "decimal amount",
      "string payment_method",
      "string status",
      "datetime paid_at",
      "bigint created_by FK",
      "text note",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "sale_items",
    cols: [
      "bigint id PK",
      "bigint sale_id FK",
      "bigint drink_id FK",
      "string name",
      "decimal price",
      "int qty",
      "decimal line_total",
    ],
  },
  {
    name: "stock_receipts",
    cols: [
      "bigint id PK",
      "string code UK",
      "bigint venue_id FK",
      "string venue_name",
      "bigint supplier_id FK",
      "string supplier_name",
      "decimal amount",
      "string status",
      "datetime received_at",
      "datetime cancelled_at",
      "bigint created_by FK",
      "text note",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "stock_receipt_items",
    cols: [
      "bigint id PK",
      "bigint stock_receipt_id FK",
      "bigint drink_id FK",
      "string name",
      "decimal cost_price",
      "int qty",
      "decimal line_total",
    ],
  },
  {
    name: "ledger_entries",
    cols: [
      "bigint id PK",
      "string code UK",
      "string type",
      "bigint user_id FK",
      "bigint owner_id FK",
      "bigint booking_id FK",
      "string booking_code",
      "bigint payout_id FK",
      "decimal amount",
      "decimal effect",
      "decimal balance_after",
      "decimal rate",
      "boolean collected",
      "text note",
      "datetime created_at",
    ],
  },
  {
    name: "ledger_settled_bookings",
    cols: ["bigint id PK", "bigint ledger_entry_id FK", "bigint booking_id FK"],
  },
  {
    name: "payouts",
    cols: [
      "bigint id PK",
      "string code UK",
      "bigint owner_id FK",
      "date period_from",
      "date period_to",
      "string cycle",
      "decimal gross_online",
      "decimal online_fee",
      "decimal cash_debt",
      "decimal net_payout",
      "decimal owner_owes",
      "string bank_name",
      "string bank_account_number",
      "string bank_account_name",
      "string bank_branch",
      "string status",
      "string transfer_ref",
      "text note",
      "bigint created_by FK",
      "bigint processed_by FK",
      "datetime paid_at",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "payout_bookings",
    cols: ["bigint id PK", "bigint payout_id FK", "bigint booking_id FK"],
  },
  {
    name: "commission_settings",
    cols: [
      "bigint id PK",
      "string scope",
      "bigint owner_id FK",
      "bigint facility_id FK",
      "decimal rate",
      "boolean ke_thua",
      "datetime effective_from",
      "text note",
      "bigint updated_by FK",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "commission_setting_logs",
    cols: [
      "bigint id PK",
      "string scope",
      "bigint owner_id FK",
      "bigint facility_id FK",
      "decimal rate_cu",
      "decimal rate_moi",
      "datetime effective_from",
      "text note",
      "bigint actor_id FK",
      "datetime created_at",
    ],
  },
  {
    name: "owner_commission_rates",
    cols: [
      "bigint id PK",
      "bigint user_id FK",
      "decimal commission_rate",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
  {
    name: "platform_settings",
    cols: [
      "bigint id PK",
      "string setting_key UK",
      "decimal commission_rate",
      "string payout_cycle",
      "decimal min_payout",
      "datetime created_at",
      "datetime updated_at",
    ],
  },
];

const relations = [
  ["users", "user_roles"],
  ["roles", "user_roles"],
  ["roles", "role_permissions"],
  ["permissions", "role_permissions"],
  ["users", "venues"],
  ["users", "bookings"],
  ["venues", "courts"],
  ["court_types", "courts"],
  ["courts", "court_images"],
  ["courts", "price_rules"],
  ["venues", "bookings"],
  ["courts", "bookings"],
  ["bookings", "booking_items"],
  ["bookings", "booking_drinks"],
  ["bookings", "booking_vouchers"],
  ["bookings", "payment_transactions"],
  ["bookings", "sales"],
  ["bookings", "ledger_entries"],
  ["booking_items", "booking_item_drinks"],
  ["booking_items", "booking_item_vouchers"],
  ["drinks", "booking_drinks"],
  ["drinks", "sale_items"],
  ["drinks", "stock_receipt_items"],
  ["users", "campaigns"],
  ["venues", "campaigns"],
  ["campaigns", "vouchers"],
  ["campaigns", "campaign_venues"],
  ["vouchers", "voucher_venues"],
  ["vouchers", "voucher_courts"],
  ["vouchers", "voucher_products"],
  ["vouchers", "voucher_redemptions"],
  ["venues", "drinks"],
  ["users", "suppliers"],
  ["venues", "sales"],
  ["sales", "sale_items"],
  ["suppliers", "stock_receipts"],
  ["venues", "stock_receipts"],
  ["stock_receipts", "stock_receipt_items"],
  ["users", "payouts"],
  ["payouts", "payout_bookings"],
  ["bookings", "payout_bookings"],
  ["payouts", "ledger_entries"],
  ["ledger_entries", "ledger_settled_bookings"],
  ["users", "owner_commission_rates"],
  ["users", "commission_settings"],
  ["venues", "commission_settings"],
];

function esc(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function measure(table) {
  const longest = Math.max(table.name.length + 2, ...table.cols.map((c) => c.length));
  const w = Math.max(MIN_W, PAD_X * 2 + longest * CHAR_W);
  const h = HEADER_H + table.cols.length * COL_H + 8;
  return { w, h };
}

const COLS = 6;
const sized = tables.map((t) => ({ ...t, ...measure(t) }));
const colWidths = Array(COLS).fill(0);
const positions = [];

let row = 0;
let col = 0;
const rowHeights = [];
let rowMaxH = 0;
const rowY = [MARGIN + 50];

for (let i = 0; i < sized.length; i++) {
  const t = sized[i];
  colWidths[col] = Math.max(colWidths[col], t.w);
  rowMaxH = Math.max(rowMaxH, t.h);
  positions.push({ i, row, col });
  col += 1;
  if (col >= COLS || i === sized.length - 1) {
    rowHeights[row] = rowMaxH;
    if (i < sized.length - 1) {
      rowY.push(rowY[row] + rowMaxH + GAP_Y);
      row += 1;
      col = 0;
      rowMaxH = 0;
    }
  }
}

const colX = [MARGIN];
for (let c = 1; c < COLS; c++) {
  colX[c] = colX[c - 1] + colWidths[c - 1] + GAP_X;
}

const layout = {};
for (const p of positions) {
  const t = sized[p.i];
  layout[t.name] = {
    x: colX[p.col],
    y: rowY[p.row],
    w: t.w,
    h: t.h,
    cx: colX[p.col] + t.w / 2,
    cy: rowY[p.row] + t.h / 2,
  };
}

const width = colX[COLS - 1] + colWidths[COLS - 1] + MARGIN;
const height = rowY[rowY.length - 1] + rowHeights[rowHeights.length - 1] + MARGIN;

let body = "";
body += `<text x="${MARGIN}" y="28" font-family="Segoe UI, Arial, sans-serif" font-size="20" font-weight="600" fill="#0f172a">Sport-booking ERD (SQL) — ${tables.length} bang, day du cot</text>\n`;
body += `<text x="${MARGIN}" y="48" font-family="Segoe UI, Arial, sans-serif" font-size="12" fill="#64748b">PK / FK / UK ghi tren cot · 1 file anh SVG</text>\n`;

// relation lines (behind boxes)
for (const [a, b] of relations) {
  const A = layout[a];
  const B = layout[b];
  if (!A || !B) continue;
  body += `<line x1="${A.cx}" y1="${A.cy}" x2="${B.cx}" y2="${B.cy}" stroke="#94a3b8" stroke-width="1" opacity="0.35" />\n`;
}

for (const t of sized) {
  const L = layout[t.name];
  body += `<g transform="translate(${L.x},${L.y})">\n`;
  body += `  <rect width="${t.w}" height="${t.h}" rx="8" ry="8" fill="#ffffff" stroke="#0f766e" stroke-width="1.5"/>\n`;
  body += `  <rect width="${t.w}" height="${HEADER_H}" rx="8" ry="8" fill="#0f766e"/>\n`;
  body += `  <rect y="14" width="${t.w}" height="${HEADER_H - 14}" fill="#0f766e"/>\n`;
  body += `  <text x="${PAD_X}" y="19" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="600" fill="#ffffff">${esc(t.name)}</text>\n`;
  t.cols.forEach((c, idx) => {
    const y = HEADER_H + 14 + idx * COL_H;
    const isKey = /\b(PK|FK|UK)\b/.test(c);
    body += `  <text x="${PAD_X}" y="${y}" font-family="Consolas, monospace" font-size="11" fill="${isKey ? "#0f766e" : "#334155"}">${esc(c)}</text>\n`;
  });
  body += `</g>\n`;
}

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="100%" height="100%" fill="#f8fafc"/>
  ${body}
</svg>
`;

const out = path.join(__dirname, "..", "docs", "erd-sport-booking-full.svg");
fs.writeFileSync(out, svg, "utf8");
console.log("Wrote", out);
console.log("size", width, "x", height);
console.log("tables", tables.length);
