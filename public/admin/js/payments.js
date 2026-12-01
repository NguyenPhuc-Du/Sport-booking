/**
 * Lọc giao dịch: ngày dd/mm/yyyy và tiền có dấu chấm.
 * Không tự gửi khi đang gõ. Việc chốt nằm ở tim-nhap.js.
 * Drawer dùng thẻ dialog nên Esc và focus nằm trong hộp.
 */
(function () {
  const form = document.querySelector("[data-gd-loc]");
  if (!form) return;
  const loi = form.querySelector("[data-gd-loi]");
  const fromHien = form.querySelector("[data-hien=from]");
  const toHien = form.querySelector("[data-hien=to]");
  const from = form.querySelector("[name=from]");
  const to = form.querySelector("[name=to]");

  function iso(text) {
    const khop = String(text || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!khop) return text.trim() ? "sai" : "";
    const ngay = Number(khop[1]);
    const thang = Number(khop[2]);
    const nam = Number(khop[3]);
    const date = new Date(nam, thang - 1, ngay);
    if (date.getFullYear() !== nam || date.getMonth() !== thang - 1 || date.getDate() !== ngay) return "sai";
    return `${nam}-${String(thang).padStart(2, "0")}-${String(ngay).padStart(2, "0")}`;
  }

  function so(text) {
    const chuoi = String(text || "").replace(/\D/g, "");
    return chuoi ? Number(chuoi) : null;
  }

  function dinhTien(input) {
    const raw = input.value.replace(/\D/g, "");
    input.value = raw ? new Intl.NumberFormat("vi-VN").format(Number(raw)) : "";
  }

  form.querySelectorAll("[name=soTu], [name=soDen]").forEach((input) => {
    input.addEventListener("input", () => dinhTien(input));
  });

  function hienNgay(isoText) {
    const [nam, thang, ngay] = String(isoText || "").split("-");
    return ngay ? `${ngay}/${thang}/${nam}` : "";
  }

  function tien(so) {
    return so ? new Intl.NumberFormat("vi-VN").format(Number(so)) : "";
  }

  form.querySelectorAll("[data-gan-ngay]").forEach((nut) => {
    nut.addEventListener("click", () => {
      const [tu, den] = nut.getAttribute("data-gan-ngay").split("|");
      fromHien.value = hienNgay(tu);
      toHien.value = hienNgay(den);
      form.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  form.querySelectorAll("[data-gan-tien]").forEach((nut) => {
    nut.addEventListener("click", () => {
      const [tu, den] = nut.getAttribute("data-gan-tien").split("|");
      form.soTu.value = tien(tu);
      form.soDen.value = tien(den);
      form.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  form.addEventListener("submit", (event) => {
    if (event.defaultPrevented) return;
    const a = iso(fromHien.value);
    const b = iso(toHien.value);
    const tu = so(form.soTu.value);
    const den = so(form.soDen.value);
    if (a === "sai" || b === "sai" || (a && b && a > b)) {
      event.preventDefault();
      loi.textContent = "Nhập từ ngày và đến ngày dạng dd/mm/yyyy. Từ ngày phải trước hoặc trùng đến ngày.";
      return;
    }
    if (tu != null && den != null && tu > den) {
      event.preventDefault();
      loi.textContent = "Số tiền từ phải nhỏ hơn hoặc bằng số tiền đến.";
      return;
    }
    from.value = a;
    to.value = b;
    loi.textContent = "";
    form.querySelectorAll("input[name], select[name]").forEach((field) => {
      if (!String(field.value || "").trim()) field.disabled = true;
    });
  });

  document.querySelectorAll("[data-copy]").forEach((nut) => {
    nut.addEventListener("click", (event) => {
      event.stopPropagation();
      const ma = nut.getAttribute("data-copy") || "";
      if (navigator.clipboard) navigator.clipboard.writeText(ma);
      nut.setAttribute("aria-label", "Đã sao chép");
    });
  });

  const hop = document.getElementById("gd-drawer");
  if (hop) {
    if (hop.parentElement !== document.body) document.body.append(hop);
    hop.showModal();
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !hop.open) return;
      event.stopImmediatePropagation();
      hop.close();
    }, true);
    const dong = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete("chon");
      window.history.replaceState({}, "", url.pathname + url.search);
      const dang = document.querySelector("tr.is-chon");
      if (dang) dang.classList.remove("is-chon");
    };
    hop.addEventListener("close", dong);
    const nutDong = hop.querySelector("[data-gd-dong]");
    if (nutDong) nutDong.addEventListener("click", () => hop.close());
    const inAn = hop.querySelector("[data-gd-in]");
    if (inAn) inAn.addEventListener("click", () => window.print());
  }
})();
