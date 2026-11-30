from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak,
    KeepTogether, HRFlowable
)
from reportlab.pdfgen.canvas import Canvas
from xml.sax.saxutils import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "output" / "pdf" / "huong-dan-van-dap-voucher-va-san-con.pdf"
FONT = ROOT / "public" / "fonts" / "NotoSans-Regular.ttf"
pdfmetrics.registerFont(TTFont("Noto", str(FONT)))
pdfmetrics.registerFont(TTFont("NotoBold", str(FONT)))

NAVY = colors.HexColor("#15324B")
BLUE = colors.HexColor("#246B8E")
PALE = colors.HexColor("#EAF4F7")
MINT = colors.HexColor("#EAF6F0")
GOLD = colors.HexColor("#F4B942")
INK = colors.HexColor("#243746")
MUTED = colors.HexColor("#647887")
LINE = colors.HexColor("#D7E2E8")

styles = getSampleStyleSheet()
styles.add(ParagraphStyle(name="CoverTitle", fontName="NotoBold", fontSize=25, leading=32, textColor=colors.white, alignment=TA_LEFT, spaceAfter=8))
styles.add(ParagraphStyle(name="CoverSub", fontName="Noto", fontSize=11, leading=17, textColor=colors.HexColor("#DCEBF2")))
styles.add(ParagraphStyle(name="H1x", fontName="NotoBold", fontSize=18, leading=24, textColor=NAVY, spaceBefore=2, spaceAfter=9))
styles.add(ParagraphStyle(name="H2x", fontName="NotoBold", fontSize=12, leading=17, textColor=BLUE, spaceBefore=9, spaceAfter=5))
styles.add(ParagraphStyle(name="Bodyx", fontName="Noto", fontSize=9.2, leading=14, textColor=INK, spaceAfter=5))
styles.add(ParagraphStyle(name="Smallx", fontName="Noto", fontSize=8, leading=11, textColor=MUTED))
styles.add(ParagraphStyle(name="Codex", fontName="Noto", fontSize=8.2, leading=12, textColor=NAVY))
styles.add(ParagraphStyle(name="BoxTitle", fontName="NotoBold", fontSize=9, leading=12, textColor=NAVY))
styles.add(ParagraphStyle(name="BoxBody", fontName="Noto", fontSize=8.5, leading=12, textColor=INK))
styles.add(ParagraphStyle(name="Quote", fontName="Noto", fontSize=9, leading=14, textColor=INK, leftIndent=7, rightIndent=7))
styles.add(ParagraphStyle(name="MapRoot", fontName="NotoBold", fontSize=11, leading=15, textColor=colors.white, alignment=TA_CENTER))
styles.add(ParagraphStyle(name="MapNode", fontName="NotoBold", fontSize=8.4, leading=11, textColor=BLUE))
styles.add(ParagraphStyle(name="MapText", fontName="Noto", fontSize=7.7, leading=10.5, textColor=INK))

def P(text, style="Bodyx"):
    return Paragraph(text, styles[style])

def file_ref(path, lines):
    return f"<b>{escape(path)}</b> · dòng {lines}"

def flow_box(title, body, bg=PALE, width=29*mm):
    data = [[P(title, "BoxTitle")], [P(body, "BoxBody")]]
    t = Table(data, colWidths=[width])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0,0), (-1,-1), bg),
        ("BOX", (0,0), (-1,-1), 0.6, LINE),
        ("LEFTPADDING", (0,0),(-1,-1),7), ("RIGHTPADDING",(0,0),(-1,-1),7),
        ("TOPPADDING",(0,0),(-1,-1),6), ("BOTTOMPADDING",(0,0),(-1,-1),6),
    ]))
    return t

def flow_row(items):
    cells = []
    for i, (title, body, bg) in enumerate(items):
        cells.append(flow_box(title, body, bg))
        if i < len(items)-1:
            cells.append(P("→", "H2x"))
    widths = []
    for i in range(len(items)):
        widths.extend([29*mm, 5*mm] if i < len(items)-1 else [29*mm])
    t = Table([cells], colWidths=widths, hAlign="LEFT")
    t.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"MIDDLE"),("LEFTPADDING",(0,0),(-1,-1),0),("RIGHTPADDING",(0,0),(-1,-1),1),("TOPPADDING",(0,0),(-1,-1),2),("BOTTOMPADDING",(0,0),(-1,-1),2)]))
    return t

def bullet(text):
    return P("• " + text)

def callout(title, body, bg=MINT):
    t = Table([[P(title, "BoxTitle")], [P(body, "BoxBody")]], colWidths=[174*mm])
    t.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),bg),("BOX",(0,0),(-1,-1),0.6,LINE),("LEFTPADDING",(0,0),(-1,-1),9),("RIGHTPADDING",(0,0),(-1,-1),9),("TOPPADDING",(0,0),(-1,-1),6),("BOTTOMPADDING",(0,0),(-1,-1),6)]))
    return t

def mindmap(title, branches):
    root = Table([[P(title, "MapRoot")]], colWidths=[174*mm])
    root.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),NAVY),("BOX",(0,0),(-1,-1),0.5,NAVY),("TOPPADDING",(0,0),(-1,-1),8),("BOTTOMPADDING",(0,0),(-1,-1),8)]))
    cells=[]
    for label, body in branches:
        card=Table([[P(label,"MapNode")],[P(body,"MapText")]], colWidths=[83*mm])
        card.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),PALE if len(cells)%2==0 else MINT),("BOX",(0,0),(-1,-1),0.5,LINE),("LEFTPADDING",(0,0),(-1,-1),7),("RIGHTPADDING",(0,0),(-1,-1),7),("TOPPADDING",(0,0),(-1,-1),5),("BOTTOMPADDING",(0,0),(-1,-1),5)]))
        cells.append(card)
    rows=[]
    for i in range(0,len(cells),2):
        rows.append([cells[i], cells[i+1] if i+1<len(cells) else ""])
    branches_table=Table(rows, colWidths=[87*mm,87*mm])
    branches_table.setStyle(TableStyle([("VALIGN",(0,0),(-1,-1),"TOP"),("LEFTPADDING",(0,0),(-1,-1),1),("RIGHTPADDING",(0,0),(-1,-1),1),("TOPPADDING",(0,0),(-1,-1),2),("BOTTOMPADDING",(0,0),(-1,-1),2)]))
    return [root, P("↓  Tách thành các nhánh cần nhớ", "Smallx"), branches_table]

def footer(canvas, doc):
    canvas.saveState()
    w,h=A4
    canvas.setStrokeColor(LINE); canvas.setLineWidth(.5)
    canvas.line(18*mm, 14*mm, w-18*mm, 14*mm)
    canvas.setFont("Noto", 7.5); canvas.setFillColor(MUTED)
    canvas.drawString(18*mm, 9*mm, "Ôn vấn đáp · Dự án Sport-booking · Trang quản lý Chủ sân")
    canvas.drawRightString(w-18*mm, 9*mm, str(doc.page))
    canvas.restoreState()

story=[]
# Cover
cover=Table([[ [P("HƯỚNG DẪN ÔN VẤN ĐÁP", "CoverTitle"), P("LUỒNG CHẠY CODE", "CoverTitle"), P("Hai phần: Voucher và quản lý Sân con", "CoverSub"), Spacer(1,8*mm), P("Tài liệu bám theo cấu trúc dự án Sport-booking. Mỗi chức năng được lần từ giao diện → route → controller → service → model, kèm dòng code để mở đúng vị trí.", "CoverSub")] ]], colWidths=[174*mm], rowHeights=[75*mm])
cover.setStyle(TableStyle([("BACKGROUND",(0,0),(-1,-1),NAVY),("BOX",(0,0),(-1,-1),0,NAVY),("LEFTPADDING",(0,0),(-1,-1),14*mm),("RIGHTPADDING",(0,0),(-1,-1),14*mm),("TOPPADDING",(0,0),(-1,-1),12*mm),("BOTTOMPADDING",(0,0),(-1,-1),12*mm)]))
story += [Spacer(1,24*mm), cover, Spacer(1,14*mm), P("MẸO NHỚ NHANH", "H2x"), P("Route nhận URL; Controller nhận yêu cầu và điều phối; Service xử lý nghiệp vụ; Model định nghĩa dữ liệu lưu trong MongoDB; View hiển thị giao diện.", "Bodyx"), Spacer(1,4*mm), callout("Phạm vi tài liệu", "Tập trung vào chức năng quản lý trong trang Chủ sân. Luồng áp dụng voucher khi khách đặt sân trên ứng dụng là một luồng riêng."), PageBreak()]

# Overview
story += [P("01 · Sơ đồ tổng quát", "H1x"), P("Các trang Chủ sân dùng cùng một cấu trúc xử lý. Sau khi đăng nhập, đường dẫn gốc và các nhóm route được lắp ở đây:", "Bodyx"), P(file_ref("routes/owner/index.route.js", "15–26, 32–37"), "Codex"), flow_row([("Giao diện", "Form / nút bấm", PALE),("Route", "Chọn handler", MINT),("Controller", "Điều phối", PALE),("Service", "Nghiệp vụ + DB", MINT),("Model", "Cấu trúc dữ liệu", PALE)]), Spacer(1,5*mm), P("Các file trung tâm để mở khi ôn", "H2x"), bullet(file_ref("routes/owner/finance.route.js", "7–37") + " — route của chương trình khuyến mãi và Voucher."), bullet(file_ref("controllers/owner/finance.controller.js", "88–339") + " — controller các thao tác Voucher/chương trình."), bullet(file_ref("services/owner/finance.service.js", "466–987") + " — truy vấn và xử lý nghiệp vụ khuyến mãi."), bullet(file_ref("routes/owner/facility.route.js", "8–42") + " — route của cơ sở và Sân con."), bullet(file_ref("controllers/owner/facility.controller.js", "7–239") + " — controller hiển thị, thêm, sửa và trạng thái sân."), bullet(file_ref("services/owner/facility.service.js", "8–158") + " — đọc/ghi dữ liệu cơ sở và Court."), Spacer(1,4*mm), callout("Khi được hỏi ‘chạy qua file nào?’", "Nói tên file theo thứ tự rồi nêu vai trò mỗi file. Sau đó chỉ ra hàm và các dòng chính. Không cần đọc thuộc toàn bộ file.", PALE), PageBreak()]

# Voucher
story += [P("02 · Voucher: tạo mới", "H1x"), P("Đây là luồng nên luyện trước vì thể hiện đủ form, route, kiểm tra dữ liệu, xử lý nghiệp vụ và lưu dữ liệu.", "Bodyx"), flow_row([("Bấm tạo", "Danh sách", PALE),("GET route", "Mở form", MINT),("Controller", "Nạp dữ liệu", PALE),("Form", "Nhập voucher", MINT),("POST route", "Gửi dữ liệu", PALE)]), Spacer(1,4*mm), flow_row([("Validate", "Kiểm tra đầu vào", MINT),("Controller", "Gọi service", PALE),("Service", "Tạo voucher", MINT),("Model", "Lưu MongoDB", PALE),("Redirect", "Về danh sách", MINT)]), Spacer(1,4*mm), P("Lần theo file và dòng", "H2x"), bullet(file_ref("views/owner/pages/finance/vouchers.pug", "31–33") + " — nút mở form tạo Voucher."), bullet(file_ref("routes/owner/finance.route.js", "27–33") + " — GET mở form; POST `/create` chạy validate rồi gọi controller."), bullet(file_ref("controllers/owner/finance.controller.js", "232–252") + " — kiểm tra campaign, lấy sân/đồ uống và render form."), bullet(file_ref("views/owner/pages/finance/create.pug", "104–107") + " — form gửi POST, kèm `campaign_id`."), bullet(file_ref("controllers/owner/finance.controller.js", "254–270") + " — nhận dữ liệu, gọi service, thông báo và chuyển trang."), bullet(file_ref("services/owner/finance.service.js", "736–837") + " — xác minh điều kiện, dựng Voucher mới rồi `save()`."), bullet(file_ref("models/finance.model.js", "5–148") + " — schema Voucher: mã, campaign, cơ sở/sân, mức giảm, số lượt, trạng thái."), Spacer(1,4*mm), callout("Lời mẫu để trả lời", "‘Người dùng chọn Tạo voucher, trình duyệt gửi GET để mở form. Khi bấm lưu, form gửi POST /finance/create. Route kiểm tra dữ liệu, controller gọi createVoucher trong finance.service. Service kiểm tra campaign, mã và điều kiện giảm giá, tạo Voucher rồi save theo schema finance.model. Cuối cùng controller báo kết quả và chuyển về danh sách.’"), PageBreak()]

story += [P("03 · Voucher: xem, sửa, xóa", "H1x"), P("Xem danh sách", "H2x"), flow_row([("GET danh sách", "Route finance", PALE),("vouchersIndex", "Lọc + phân trang", MINT),("Service", "Đếm / lấy mã", PALE),("Pug view", "Render bảng", MINT)]), Spacer(1,3*mm), bullet(file_ref("routes/owner/finance.route.js", "27") + " → controller `vouchersIndex`."), bullet(file_ref("controllers/owner/finance.controller.js", "192–230") + " → tìm campaign, đọc filter, phân trang, render trang."), bullet(file_ref("services/owner/finance.service.js", "672–703") + " → đếm và lấy Voucher theo campaign."), bullet(file_ref("views/owner/pages/finance/vouchers.pug", "164 trở đi") + " → hiển thị bảng Voucher."),
        P("Sửa Voucher", "H2x"), bullet(file_ref("routes/owner/finance.route.js", "36–37") + " → GET `/edit/:id` và PATCH `/edit/:id`."), bullet(file_ref("controllers/owner/finance.controller.js", "287–313, 315–339") + " → lấy dữ liệu hiển thị form; nhận PATCH và gọi service cập nhật."), bullet(file_ref("services/owner/finance.service.js", "847–859, 862–986") + " → tìm Voucher; kiểm tra điều kiện rồi cập nhật và lưu."),
        P("Xóa Voucher", "H2x"), bullet(file_ref("routes/owner/finance.route.js", "35") + " → DELETE `/delete/:id`."), bullet(file_ref("controllers/owner/finance.controller.js", "273–285") + " → gọi `deleteVoucher`, thông báo và chuyển hướng."), bullet(file_ref("services/owner/finance.service.js", "839–845") + " → đánh dấu `deleted: true` cho Voucher thuộc Chủ sân."), Spacer(1,4*mm), callout("Câu hỏi có thể gặp", "Service tạo Voucher kiểm tra những gì? Mã trùng được xử lý ở đâu? Vì sao cần `campaign_id`? Sau khi xóa, dữ liệu bị xóa hẳn hay chỉ đánh dấu? Hãy dựa vào các dòng service nêu trên để trả lời."), PageBreak()]

# Courts
story += [P("04 · Sân con: danh sách và thêm mới", "H1x"), P("Trong dự án, ‘cơ sở’ là Venue; ‘sân con’ là Court và mỗi Court thuộc một Venue qua `venue_id`.", "Bodyx"), P("Danh sách sân con", "H2x"), flow_row([("GET /facilities", "Route", PALE),("index", "Controller", MINT),("facility.service", "Lấy Venue/Court", PALE),("index.pug", "Hiển thị", MINT)]), Spacer(1,3*mm), bullet(file_ref("routes/owner/index.route.js", "33–35") + " → gắn nhóm `/facilities` vào ứng dụng."), bullet(file_ref("routes/owner/facility.route.js", "8") + " → GET `/` gọi `controller.index`."), bullet(file_ref("controllers/owner/facility.controller.js", "7–37") + " → lấy cơ sở, đếm sân, phân trang và render."), bullet(file_ref("services/owner/facility.service.js", "8–11, 43–63, 74–95") + " → tìm Venue của chủ sân rồi lấy Court."), bullet(file_ref("views/owner/pages/facilities/index.pug", "11–29, 37 trở đi") + " → bộ lọc và bảng sân."),
        P("Thêm sân con", "H2x"), flow_row([("Bấm thêm", "GET form", PALE),("Controller", "Nạp cơ sở/loại", MINT),("Pug form", "Nhập dữ liệu", PALE),("POST route", "Nhận + upload ảnh", MINT),("Service", "Kiểm tra + lưu", PALE)]), Spacer(1,3*mm), bullet(file_ref("routes/owner/facility.route.js", "27–33") + " → GET mở form; POST nhận ảnh rồi gọi `createPost`."), bullet(file_ref("controllers/owner/facility.controller.js", "39–51, 95–103") + " → nạp dữ liệu form; khi submit thì gọi `createCourtsForOwner`."), bullet(file_ref("views/owner/pages/facilities/create.pug", "17–43, 49–110") + " → form chọn Venue, loại sân và nhập thông tin sân."), bullet(file_ref("services/owner/facility.service.js", "144–158") + " → xác minh Venue thuộc đúng chủ sân, tạo Court và lưu."), bullet(file_ref("models/court.model.js", "3–53") + " → định nghĩa Court; `venue_id` là liên kết đến Venue."), Spacer(1,4*mm), callout("Lời mẫu để trả lời", "‘Trang danh sách gọi GET /facilities. Route gọi controller.index; controller nhờ facility.service lấy các cơ sở và sân con của chủ sân rồi render index.pug. Khi thêm sân, form gửi POST /facilities/createCourts. Service xác minh cơ sở thuộc chủ sân, tạo Court và lưu; Court liên kết với Venue bằng venue_id.’"), PageBreak()]

story += [P("05 · Sân con: sửa, xem, đổi trạng thái", "H1x"), P("Sửa sân", "H2x"), bullet(file_ref("routes/owner/facility.route.js", "35–41") + " → GET `/editCourts/:id` mở form; POST nhận thông tin sửa và ảnh."), bullet(file_ref("controllers/owner/facility.controller.js", "53–71") + " → lấy sân, cơ sở và loại sân để render form sửa."), bullet(file_ref("controllers/owner/facility.controller.js", "105–128") + " → lấy dữ liệu form, gọi `updateOneCourts`, báo kết quả."), bullet(file_ref("services/owner/facility.service.js", "134–142") + " → giới hạn theo các cơ sở thuộc chủ sân và cập nhật Court."),
        P("Xem chi tiết", "H2x"), bullet(file_ref("routes/owner/facility.route.js", "34") + " → GET `/detailCourts/:id`."), bullet(file_ref("controllers/owner/facility.controller.js", "73–93") + " → lấy thông tin sân và render trang chi tiết."), bullet(file_ref("services/owner/facility.service.js", "120–132") + " → đọc Court và populate thông tin loại sân, Venue."),
        P("Đổi trạng thái bảo trì / hoạt động", "H2x"), bullet(file_ref("routes/owner/facility.route.js", "26") + " → PATCH `/changeStatus/:id/:status`."), bullet(file_ref("controllers/owner/facility.controller.js", "224–240") + " → nhận yêu cầu, gọi service, báo kết quả."), bullet(file_ref("services/owner/facility.service.js", "105–114") + " → đổi trạng thái sân thuộc chủ sân."),
        P("Model và quan hệ dữ liệu", "H2x"), bullet(file_ref("models/court.model.js", "5–10") + " → `venue_id` là ObjectId tham chiếu `Venue`; đây là quan hệ sân con thuộc cơ sở."), bullet(file_ref("models/facilities.model.js", "3–67") + " → schema Venue, trong đó `owner_id` xác định chủ sở hữu."), Spacer(1,4*mm), callout("Ghi nhớ khi giải thích quyền truy cập", "Service không chỉ tìm theo mã sân. Nó còn lấy danh sách cơ sở của chủ sân và dùng các mã cơ sở đó để giới hạn dữ liệu được xem hoặc sửa."), P("06 · Bài tập tự vấn đáp", "H1x"), P("Hãy che phần trả lời và tập nói thành lời trong 1–2 phút cho từng câu:", "Bodyx"), bullet("Tạo Voucher thì request bắt đầu ở file nào? GET và POST khác nhau ở bước nào?"), bullet("Service `createVoucher` kiểm tra điều kiện nào trước khi lưu?"), bullet("Vì sao một Voucher gắn với campaign và có thể có `court_ids`?"), bullet("Thêm sân con đi qua route nào, controller nào, service nào?"), bullet("Service xác minh điều gì để chắc chắn Venue thuộc đúng Chủ sân?"), bullet("Court liên hệ với Venue bằng trường nào? Model khai báo quan hệ ở đâu?"), Spacer(1,4*mm), callout("Công thức chốt bài", "Tên chức năng → URL/route → controller → service → model → kết quả trả về. Khi nêu dòng code, mở đúng file và chỉ vào vị trí tương ứng.", PALE)]

map_data = [
    ("XEM DANH SÁCH VOUCHER", [
        ("Route", "GET /campaigns/:id/vouchers · " + file_ref("routes/owner/finance.route.js", "27")),
        ("Controller", "vouchersIndex: campaign, lọc, phân trang, render · " + file_ref("controllers/owner/finance.controller.js", "192–230")),
        ("Service", "Đếm/lấy mã theo campaign · " + file_ref("services/owner/finance.service.js", "672–703")),
        ("Giao diện", "Bộ lọc và bảng mã · " + file_ref("views/owner/pages/finance/vouchers.pug", "31–36, 164–261")),
    ]),
    ("TẠO VOUCHER", [
        ("Mở form", "GET, lấy campaign/sân/đồ uống · " + file_ref("routes/owner/finance.route.js", "28") + " · " + file_ref("controllers/owner/finance.controller.js", "232–252")),
        ("Form", "Gửi dữ liệu + campaign_id · " + file_ref("views/owner/pages/finance/create.pug", "104–107")),
        ("POST", "Validate rồi gọi createPost · " + file_ref("routes/owner/finance.route.js", "29–33") + " · " + file_ref("controllers/owner/finance.controller.js", "254–270")),
        ("Service / Model", "Kiểm tra, tạo rồi save · " + file_ref("services/owner/finance.service.js", "736–837") + " · " + file_ref("models/finance.model.js", "5–148")),
    ]),
    ("SỬA VOUCHER", [
        ("Mở trang", "GET /edit/:id · " + file_ref("routes/owner/finance.route.js", "36") + " · " + file_ref("controllers/owner/finance.controller.js", "287–313")),
        ("Form", "Hiển thị dữ liệu cần sửa · " + file_ref("views/owner/pages/finance/edit.pug", "1 trở đi")),
        ("Gửi cập nhật", "PATCH qua validate · " + file_ref("routes/owner/finance.route.js", "37") + " · " + file_ref("controllers/owner/finance.controller.js", "315–339")),
        ("Cập nhật", "Tìm, kiểm tra, lưu Voucher · " + file_ref("services/owner/finance.service.js", "847–859, 862–986")),
    ]),
    ("XÓA VOUCHER", [
        ("Nút xóa", "Form thao tác trên bảng · " + file_ref("views/owner/pages/finance/vouchers.pug", "264–266")),
        ("Route", "DELETE /delete/:id · " + file_ref("routes/owner/finance.route.js", "35")),
        ("Controller", "Gọi service, flash, redirect · " + file_ref("controllers/owner/finance.controller.js", "273–285")),
        ("Service", "Đánh dấu deleted=true · " + file_ref("services/owner/finance.service.js", "839–845")),
    ]),
    ("XEM DANH SÁCH SÂN CON", [
        ("Đường dẫn", "GET /facilities · " + file_ref("routes/owner/index.route.js", "33") + " · " + file_ref("routes/owner/facility.route.js", "8")),
        ("Controller", "Lấy Venue, đếm Court, phân trang · " + file_ref("controllers/owner/facility.controller.js", "7–37")),
        ("Service", "Venue của owner → Court · " + file_ref("services/owner/facility.service.js", "8–11, 43–63, 74–95")),
        ("View", "Bộ lọc và danh sách sân · " + file_ref("views/owner/pages/facilities/index.pug", "11–29, 37–90")),
    ]),
    ("THÊM SÂN CON", [
        ("Mở form", "GET /createCourts · " + file_ref("routes/owner/facility.route.js", "27") + " · " + file_ref("controllers/owner/facility.controller.js", "39–51")),
        ("Form", "Chọn Venue/loại sân, nhập thông tin · " + file_ref("views/owner/pages/facilities/create.pug", "17–110")),
        ("POST", "Upload ảnh, gọi createPost · " + file_ref("routes/owner/facility.route.js", "28–33") + " · " + file_ref("controllers/owner/facility.controller.js", "95–103")),
        ("Service / Model", "Kiểm tra Venue, tạo Court · " + file_ref("services/owner/facility.service.js", "144–158") + " · " + file_ref("models/court.model.js", "3–53")),
    ]),
    ("SỬA SÂN CON", [
        ("Mở form", "GET /editCourts/:id · " + file_ref("routes/owner/facility.route.js", "35") + " · " + file_ref("controllers/owner/facility.controller.js", "53–71")),
        ("Form", "Các trường thông tin cần sửa · " + file_ref("views/owner/pages/facilities/edit.pug", "1 trở đi")),
        ("POST sửa", "Gom dữ liệu/ảnh, gọi update · " + file_ref("routes/owner/facility.route.js", "36–41") + " · " + file_ref("controllers/owner/facility.controller.js", "105–128")),
        ("Service", "Giới hạn Venue của owner, update Court · " + file_ref("services/owner/facility.service.js", "134–142")),
    ]),
    ("XEM CHI TIẾT SÂN CON", [
        ("Route", "GET /detailCourts/:id · " + file_ref("routes/owner/facility.route.js", "34")),
        ("Controller", "Tìm sân rồi render chi tiết · " + file_ref("controllers/owner/facility.controller.js", "73–93")),
        ("Service", "Đọc Court, populate loại sân/Venue · " + file_ref("services/owner/facility.service.js", "120–132")),
        ("Quan hệ", "Court.venue_id trỏ đến Venue · " + file_ref("models/court.model.js", "3–15")),
    ]),
    ("ĐỔI TRẠNG THÁI SÂN", [
        ("Giao diện", "Nút trạng thái trong bảng · " + file_ref("views/owner/pages/facilities/index.pug", "68–90, 109–110")),
        ("Route", "PATCH /changeStatus/:id/:status · " + file_ref("routes/owner/facility.route.js", "26")),
        ("Controller", "Nhận id/status, gọi service · " + file_ref("controllers/owner/facility.controller.js", "224–240")),
        ("Service", "Cập nhật trạng thái Court · " + file_ref("services/owner/facility.service.js", "105–114")),
    ]),
]

for i in range(0, len(map_data), 2):
    story += [PageBreak(), P("Sơ đồ tư duy · File và dòng code", "H1x"), P("Đọc từ ô chức năng ở giữa ra các nhánh. Mỗi nhánh cho biết file cần mở và đoạn dòng cần xem.", "Bodyx"), P(map_data[i][0], "H2x")]
    story += mindmap(map_data[i][0], map_data[i][1])
    if i + 1 < len(map_data):
        story += [Spacer(1,6*mm), P(map_data[i+1][0], "H2x")]
        story += mindmap(map_data[i+1][0], map_data[i+1][1])

doc=SimpleDocTemplate(str(OUT), pagesize=A4, rightMargin=18*mm, leftMargin=18*mm, topMargin=17*mm, bottomMargin=21*mm, title="Hướng dẫn ôn vấn đáp: Voucher và Sân con", author="OpenAI")
doc.build(story, onFirstPage=footer, onLaterPages=footer)
print(OUT)
