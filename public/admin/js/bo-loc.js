/**
 * Bộ lọc danh sách dùng chung. Mỗi trang chỉ khai báo schema.
 * Trang Chủ sân gửi tối đa 2 điều kiện vì API hiện tại chỉ có t1 và t2.
 */
(function () {
  const nut = document.querySelector("[data-mo-bo-loc]");
  const schemaEl = document.getElementById("bo-loc-schema");
  const chips = document.querySelector("[data-loc-chips]");
  if (!nut || !schemaEl) return;

  const schema = JSON.parse(schemaEl.textContent);
  const theoKhoa = new Map(schema.map((muc) => [muc.key, muc]));
  const logic = window.BoLocLogic;
  if (!logic) return;
  const TOAN_CHU = logic.TOAN_CHU;
  const dialog = document.createElement("dialog");
  dialog.id = "hop-bo-loc";
  dialog.className = "ad-loc-drawer";
  dialog.setAttribute("aria-labelledby", "bo-loc-tieu-de");
  document.body.append(dialog);

  let hang = [];
  let cheDo = "and";

  function ngayIso(date) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(date);
  }

  function congNgay(so) {
    const d = new Date();
    d.setDate(d.getDate() + so);
    return ngayIso(d);
  }

  function docUrl() {
    const p = new URLSearchParams(window.location.search);
    return logic.docDieuKien({
      t1: p.get("t1"),
      o1: p.get("o1"),
      v1: p.get("v1"),
      t2: p.get("t2"),
      o2: p.get("o2"),
      v2: p.get("v2"),
      l2: p.get("l2"),
    });
  }

  function ngayNgan(iso) {
    const [nam, thang, ngay] = String(iso || "").split("-");
    return ngay && thang && nam ? `${ngay}/${thang}/${nam}` : iso;
  }

  function nhan(hangMot) {
    const muc = theoKhoa.get(hangMot.truong);
    const ten = muc ? muc.label : hangMot.truong;
    if (hangMot.tu || hangMot.den) return `${ten}: ${ngayNgan(hangMot.tu)} → ${ngayNgan(hangMot.den)}`;
    return `${ten} ${logic.nhanToan(hangMot.toan)} ${hangMot.giaTri}`;
  }

  function veChip() {
    if (!chips) return;
    const p = new URLSearchParams(window.location.search);
    const danh = [];
    if (p.get("status") === "active" || p.get("status") === "inactive") {
      danh.push({ text: `Trạng thái: ${p.get("status") === "active" ? "Hoạt động" : "Đã khóa"}`, xoa: ["status"] });
    }
    if (p.get("ky") === "thang") danh.push({ text: "Mới tháng này", xoa: ["ky"] });
    const daDoc = docUrl();
    daDoc.hang.forEach((item, index) => {
      const xoa = item.tu ? ["t1", "o1", "v1", "t2", "o2", "v2", "l2"] : index === 0 ? ["t1", "o1", "v1"] : ["t2", "o2", "v2"];
      danh.push({ text: nhan(item), xoa });
    });
    chips.hidden = danh.length === 0;
    chips.replaceChildren();
    danh.forEach((item) => {
      const a = document.createElement("a");
      a.className = "ad-chip";
      a.href = diaChi(item.xoa);
      a.textContent = item.text;
      const dau = document.createElement("span");
      dau.setAttribute("aria-hidden", "true");
      dau.textContent = "×";
      a.append(dau);
      chips.append(a);
    });
    if (danh.length) {
      const xoa = document.createElement("a");
      xoa.className = "ad-chip is-clear";
      xoa.href = diaChi(["status", "ky", "t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"]);
      xoa.textContent = "Xóa tất cả";
      chips.append(xoa);
    }
    const dem = document.querySelector("[data-loc-dem]");
    const so = daDoc.hang.length;
    if (dem) {
      dem.hidden = so === 0;
      dem.textContent = String(so);
    }
  }

  function diaChi(xoa, gan) {
    const url = new URL(window.location.href);
    (xoa || []).forEach((key) => url.searchParams.delete(key));
    Object.entries(gan || {}).forEach(([key, value]) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
    url.searchParams.delete("page");
    return url.pathname + url.search;
  }

  function di(gan) {
    document.body.classList.add("is-dang-loc");
    window.location.href = diaChi(["t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"], gan);
  }

  function doiQuery() {
    return logic.doiQuery(hang, cheDo);
  }

  function ve() {
    dialog.replaceChildren();
    const head = document.createElement("div");
    head.className = "ad-loc-head";
    head.innerHTML = "<div><h2 id=\"bo-loc-tieu-de\">Bộ lọc</h2><p>Chọn tìm theo gì, rồi nhập giá trị. Bấm Áp dụng để xem danh sách.</p></div>";
    const dong = document.createElement("button");
    dong.type = "button";
    dong.className = "ad-icon-btn";
    dong.setAttribute("aria-label", "Đóng bộ lọc");
    dong.textContent = "×";
    dong.addEventListener("click", () => dialog.close());
    head.append(dong);
    dialog.append(head);

    const than = document.createElement("div");
    than.className = "ad-loc-than";

    const che = document.createElement("div");
    che.className = "ad-loc-che";
    che.setAttribute("role", "group");
    che.setAttribute("aria-label", "Cách ghép điều kiện");
    [["and", "Khớp tất cả"], ["or", "Khớp bất kỳ"]].forEach(([ma, ten]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = ten;
      btn.className = cheDo === ma ? "is-on" : "";
      btn.addEventListener("click", () => { cheDo = ma; ve(); });
      che.append(btn);
    });
    than.append(che);
    const giai = document.createElement("p");
    giai.className = "ad-loc-goi";
    giai.textContent = cheDo === "not"
      ? "Link này đang loại điều kiện thứ hai. Bấm Khớp tất cả hoặc Khớp bất kỳ nếu muốn đổi."
      : "Khớp tất cả: phải đúng mọi điều kiện. Khớp bất kỳ: chỉ cần một điều kiện đúng.";
    than.append(giai);

    hang.forEach((item, index) => than.append(veHang(item, index)));

    const coNgay = hang.some((item) => item.truong === "createdAt");
    const them = document.createElement("button");
    them.type = "button";
    them.className = "ad-btn is-ghost ad-loc-them";
    them.textContent = "+ Thêm điều kiện";
    them.disabled = hang.length >= 2 || coNgay;
    them.addEventListener("click", () => {
      hang.push({ truong: "fullName", toan: "contains", giaTri: "" });
      ve();
    });
    than.append(them);
    if (coNgay) {
      const goi = document.createElement("p");
      goi.className = "ad-loc-goi";
      goi.textContent = "Khoảng ngày đã dùng hết 2 điều kiện. Bỏ khoảng này nếu muốn lọc thêm họ tên hoặc email.";
      than.append(goi);
    }

    const loi = document.createElement("p");
    loi.className = "ad-loc-loi";
    loi.setAttribute("data-loc-loi", "");
    than.append(loi);

    const luu = document.createElement("div");
    luu.className = "ad-loc-luu";
    const ten = document.createElement("input");
    ten.placeholder = "Đặt tên để dùng lại";
    ten.setAttribute("aria-label", "Tên bộ lọc cần lưu");
    const giu = document.createElement("button");
    giu.type = "button";
    giu.className = "ad-btn is-ghost";
    giu.textContent = "Lưu";
    giu.addEventListener("click", () => luuBo(ten.value));
    luu.append(ten, giu);
    docDaLuu().forEach((item) => {
      const mo = document.createElement("button");
      mo.type = "button";
      mo.className = "ad-chip";
      mo.textContent = item.ten;
      mo.addEventListener("click", () => { window.location.href = item.href; });
      luu.append(mo);
    });
    than.append(luu);
    dialog.append(than);

    const foot = document.createElement("footer");
    const datLai = document.createElement("button");
    datLai.type = "button";
    datLai.className = "ad-btn is-ghost";
    datLai.textContent = "Đặt lại";
    datLai.addEventListener("click", () => { hang = []; cheDo = "and"; ve(); });
    const ap = document.createElement("button");
    ap.type = "button";
    ap.className = "ad-btn";
    ap.textContent = "Áp dụng";
    ap.addEventListener("click", apDung);
    foot.append(datLai, ap);
    dialog.append(foot);
  }

  function veHang(item, index) {
    const the = document.createElement("article");
    the.className = "ad-loc-the";
    const dau = document.createElement("div");
    dau.className = "ad-loc-the-dau";
    const tieu = document.createElement("strong");
    tieu.textContent = `Điều kiện ${index + 1}`;
    const xoa = document.createElement("button");
    xoa.type = "button";
    xoa.className = "ad-loc-xoa";
    xoa.textContent = "Xóa";
    xoa.addEventListener("click", () => { hang.splice(index, 1); ve(); });
    dau.append(tieu, xoa);
    the.append(dau);

    const muc = theoKhoa.get(item.truong) || schema[0];
    if (!item.truong) item.truong = muc.key;
    the.append(nhanO("Tìm theo", chonTruong(item)));
    if (muc.type === "date") {
      the.append(nhanO("Từ ngày", oNgay(item, "tu", "Từ ngày")));
      the.append(nhanO("Đến ngày", oNgay(item, "den", "Đến ngày")));
      const preset = document.createElement("div");
      preset.className = "ad-loc-preset";
      [["Hôm nay", 0], ["7 ngày qua", -6], ["30 ngày qua", -29], ["Tháng này", null]].forEach(([tenPreset, dauNgay]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = tenPreset;
        btn.addEventListener("click", () => {
          const hom = new Date();
          item.tu = dauNgay == null ? ngayIso(new Date(hom.getFullYear(), hom.getMonth(), 1)) : congNgay(dauNgay);
          item.den = congNgay(0);
          ve();
        });
        preset.append(btn);
      });
      the.append(preset);
    } else {
      the.append(nhanO("Cách so sánh", chonToan(item)));
      const gia = document.createElement("input");
      gia.value = item.giaTri || "";
      gia.placeholder = muc.key === "phone" ? "0901..." : "Nhập để lọc";
      gia.setAttribute("aria-label", "Giá trị");
      gia.addEventListener("input", () => { item.giaTri = gia.value; });
      the.append(nhanO("Giá trị", gia));
    }
    return the;
  }

  function nhanO(ten, o) {
    const label = document.createElement("label");
    const span = document.createElement("span");
    span.textContent = ten;
    label.append(span, o);
    return label;
  }

  function chonTruong(item) {
    const truong = document.createElement("select");
    truong.setAttribute("aria-label", "Tìm theo");
    schema.forEach((muc) => {
      const opt = document.createElement("option");
      opt.value = muc.key;
      opt.textContent = muc.label;
      opt.selected = muc.key === item.truong;
      truong.append(opt);
    });
    truong.addEventListener("change", () => {
      item.truong = truong.value;
      item.toan = "contains";
      item.giaTri = "";
      item.tu = "";
      item.den = "";
      ve();
    });
    return truong;
  }

  function chonToan(item) {
    const toan = document.createElement("select");
    toan.setAttribute("aria-label", "Cách so sánh");
    TOAN_CHU.forEach(([ma, tenToan]) => {
      const opt = document.createElement("option");
      opt.value = ma;
      opt.textContent = tenToan;
      opt.selected = (item.toan || "contains") === ma;
      toan.append(opt);
    });
    toan.addEventListener("change", () => { item.toan = toan.value; });
    return toan;
  }

  function oNgay(item, khoa, nhanNgay) {
    const input = document.createElement("input");
    input.type = "date";
    input.value = item[khoa] || "";
    input.setAttribute("aria-label", nhanNgay);
    input.addEventListener("input", () => { item[khoa] = input.value; });
    return input;
  }

  function apDung() {
    const ket = doiQuery();
    const loi = dialog.querySelector("[data-loc-loi]");
    if (ket.loi) {
      if (loi) loi.textContent = ket.loi;
      return;
    }
    di(ket.gan);
  }

  function khoaLuu() {
    return `sz-loc:${nut.getAttribute("data-admin") || "chung"}:${window.location.pathname}`;
  }

  function docDaLuu() {
    try {
      return JSON.parse(localStorage.getItem(khoaLuu()) || "[]");
    } catch (error) {
      return [];
    }
  }

  function luuBo(ten) {
    const tenSach = String(ten || "").trim();
    const loi = dialog.querySelector("[data-loc-loi]");
    if (!tenSach) {
      if (loi) loi.textContent = "Nhập tên trước khi lưu.";
      return;
    }
    const ket = doiQuery();
    if (ket.loi) {
      if (loi) loi.textContent = ket.loi;
      return;
    }
    const ds = docDaLuu().filter((item) => item.ten !== tenSach);
    ds.unshift({ ten: tenSach, href: diaChi(["t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"], ket.gan) });
    localStorage.setItem(khoaLuu(), JSON.stringify(ds.slice(0, 8)));
    ve();
  }

  nut.addEventListener("click", () => {
    const daDoc = docUrl();
    hang = daDoc.hang.length ? daDoc.hang : [{ truong: schema[0].key, toan: "contains", giaTri: "" }];
    cheDo = daDoc.cheDo;
    ve();
    if (dialog.parentElement !== document.body) document.body.append(dialog);
    dialog.showModal();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName === "INPUT" && event.target.type !== "text") {
      event.preventDefault();
      apDung();
    }
    if (event.key === "Enter" && event.target.getAttribute("aria-label") === "Giá trị") {
      event.preventDefault();
      apDung();
    }
  });
  dialog.addEventListener("close", () => nut.focus());
  veChip();
})();
