/**
 * Kỳ đối soát và hộp xác nhận. Không đổi dữ liệu cho đến khi người dùng xác nhận.
 */
(function () {
  const form = document.querySelector("[data-ky]");
  const hop = document.getElementById("ds-confirm");
  if (!form || !hop) return;

  const fromHien = form.querySelector("[data-hien=from]");
  const toHien = form.querySelector("[data-hien=to]");
  const from = form.querySelector("[name=from]");
  const to = form.querySelector("[name=to]");
  const cycle = form.querySelector("[name=cycle]");
  const loi = form.querySelector("[data-ky-loi]");
  let cho = null;

  function isoHom(date) {
    const thang = String(date.getMonth() + 1).padStart(2, "0");
    const ngay = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${thang}-${ngay}`;
  }

  function hienTu(iso) {
    const [nam, thang, ngay] = String(iso || "").split("-");
    return ngay ? `${ngay}/${thang}/${nam}` : "";
  }

  function isoTu(text) {
    const khop = String(text || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!khop) return "";
    const ngay = Number(khop[1]);
    const thang = Number(khop[2]);
    const nam = Number(khop[3]);
    const date = new Date(nam, thang - 1, ngay);
    if (date.getFullYear() !== nam || date.getMonth() !== thang - 1 || date.getDate() !== ngay) return "";
    return isoHom(date);
  }

  function doc(iso) {
    const [nam, thang, ngay] = String(iso).split("-").map(Number);
    return new Date(nam, thang - 1, ngay);
  }

  function gan(a, b) {
    from.value = a;
    to.value = b;
    fromHien.value = hienTu(a);
    toHien.value = hienTu(b);
  }

  form.querySelectorAll("[data-cycle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      form.querySelectorAll("[data-cycle]").forEach((item) => item.classList.toggle("is-on", item === btn));
      const code = btn.getAttribute("data-cycle");
      cycle.value = code;
      if (code === "custom") {
        fromHien.focus();
        return;
      }
      const hom = new Date();
      const dau = new Date();
      if (code === "monthly") dau.setMonth(dau.getMonth() - 1);
      else dau.setDate(dau.getDate() - Number(btn.getAttribute("data-days") || 7));
      gan(isoHom(dau), isoHom(hom));
      if (loi) loi.textContent = "";
      form.requestSubmit();
    });
  });

  form.querySelectorAll("[data-shift]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const huong = Number(btn.getAttribute("data-shift"));
      const a = doc(from.value);
      const b = doc(to.value);
      if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return;
      if (cycle.value === "monthly") {
        a.setMonth(a.getMonth() + huong);
        b.setMonth(b.getMonth() + huong);
      } else {
        const buoc = cycle.value === "biweekly" ? 14 : 7;
        a.setDate(a.getDate() + huong * buoc);
        b.setDate(b.getDate() + huong * buoc);
      }
      gan(isoHom(a), isoHom(b));
      form.requestSubmit();
    });
  });

  form.addEventListener("submit", (event) => {
    const a = isoTu(fromHien.value);
    const b = isoTu(toHien.value);
    if (!a || !b || a > b) {
      event.preventDefault();
      if (loi) loi.textContent = "Nhập từ ngày và đến ngày dạng dd/mm/yyyy. Từ ngày phải trước hoặc trùng đến ngày.";
      return;
    }
    from.value = a;
    to.value = b;
    if (loi) loi.textContent = "";
  });

  function dong(nhan, gia) {
    const body = hop.querySelector("[data-ds-body]");
    const dt = document.createElement("dt");
    dt.textContent = nhan;
    const dd = document.createElement("dd");
    dd.textContent = gia || "—";
    body.append(dt, dd);
  }

  document.addEventListener("submit", (event) => {
    const muc = event.target;
    if (!(muc instanceof HTMLFormElement)) return;
    const laChot = muc.hasAttribute("data-dong");
    const laThu = muc.hasAttribute("data-thu");
    if (!laChot && !laThu) return;
    event.preventDefault();
    event.stopPropagation();
    cho = muc;
    const nut = muc.querySelector("button[type=submit]");
    const title = hop.querySelector("[data-ds-title]");
    const body = hop.querySelector("[data-ds-body]");
    const canh = hop.querySelector("[data-ds-canh]");
    const ok = hop.querySelector("[data-ds-ok]");
    body.replaceChildren();
    if (laChot) {
      title.textContent = "Chốt kỳ";
      dong("Chủ sân", nut.dataset.ten);
      dong("Kỳ", `${nut.dataset.tu} – ${nut.dataset.den}`);
      dong("Doanh thu", nut.dataset.doanh);
      dong("Hoa hồng", nut.dataset.phi);
      dong("Tỷ lệ áp dụng", nut.dataset.tyle);
      canh.textContent = "Sau khi chốt không thể sửa số liệu của kỳ này.";
      ok.textContent = "Xác nhận chốt kỳ";
    } else {
      title.textContent = "Đánh dấu đã thu";
      dong("Chủ sân", nut.dataset.ten);
      dong("Kỳ", `${nut.dataset.tu} – ${nut.dataset.den}`);
      dong("Số chưa thu", nut.dataset.thuSo);
      canh.textContent = "Mọi dòng hoa hồng chưa thu trong kỳ này sẽ được đánh dấu đã thu.";
      ok.textContent = "Xác nhận đã thu";
    }
    ok.disabled = false;
    if (hop.parentElement !== document.body) document.body.append(hop);
    hop.showModal();
    ok.focus();
  }, true);

  hop.querySelector("[data-ds-huy]").addEventListener("click", () => hop.close());
  hop.addEventListener("close", () => {
    const ok = hop.querySelector("[data-ds-ok]");
    ok.disabled = false;
  });
  hop.querySelector("[data-ds-ok]").addEventListener("click", () => {
    const ok = hop.querySelector("[data-ds-ok]");
    ok.disabled = true;
    ok.textContent = "Đang xử lý...";
    if (cho) cho.submit();
  });
})();
