(function () {
  const form = document.querySelector("[data-ky]");
  const confirmDialog = document.getElementById("ds-confirm");
  if (!form || !confirmDialog) return;

  const fromDisplay = form.querySelector("[data-hien=from]");
  const toDisplay = form.querySelector("[data-hien=to]");
  const fromInput = form.querySelector("[name=from]");
  const toInput = form.querySelector("[name=to]");
  const cycleInput = form.querySelector("[name=cycle]");
  const errorEl = form.querySelector("[data-ky-loi]");
  let pendingForm = null;

  function toIso(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${date.getFullYear()}-${month}-${day}`;
  }

  function toDisplayDate(iso) {
    const [year, month, day] = String(iso || "").split("-");
    return day ? `${day}/${month}/${year}` : "";
  }

  function parseDisplayDate(text) {
    const match = String(text || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return "";
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";
    return toIso(date);
  }

  function parseIso(iso) {
    const [year, month, day] = String(iso).split("-").map(Number);
    return new Date(year, month - 1, day);
  }

  function setPeriod(startIso, endIso) {
    fromInput.value = startIso;
    toInput.value = endIso;
    fromDisplay.value = toDisplayDate(startIso);
    toDisplay.value = toDisplayDate(endIso);
  }

  form.querySelectorAll("[data-cycle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      form.querySelectorAll("[data-cycle]").forEach((item) => item.classList.toggle("is-on", item === btn));
      const code = btn.getAttribute("data-cycle");
      cycleInput.value = code;
      if (code === "custom") {
        fromDisplay.focus();
        return;
      }
      const today = new Date();
      const start = new Date();
      if (code === "monthly") start.setMonth(start.getMonth() - 1);
      else start.setDate(start.getDate() - Number(btn.getAttribute("data-days") || 7));
      setPeriod(toIso(start), toIso(today));
      if (errorEl) errorEl.textContent = "";
      form.requestSubmit();
    });
  });

  form.querySelectorAll("[data-shift]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const direction = Number(btn.getAttribute("data-shift"));
      const a = parseIso(fromInput.value);
      const b = parseIso(toInput.value);
      if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return;
      if (cycleInput.value === "monthly") {
        a.setMonth(a.getMonth() + direction);
        b.setMonth(b.getMonth() + direction);
      } else {
        const step = cycleInput.value === "biweekly" ? 14 : 7;
        a.setDate(a.getDate() + direction * step);
        b.setDate(b.getDate() + direction * step);
      }
      setPeriod(toIso(a), toIso(b));
      form.requestSubmit();
    });
  });

  form.addEventListener("submit", (event) => {
    const a = parseDisplayDate(fromDisplay.value);
    const b = parseDisplayDate(toDisplay.value);
    if (!a || !b || a > b) {
      event.preventDefault();
      if (errorEl) errorEl.textContent = "Nhập từ ngày và đến ngày dạng dd/mm/yyyy. Từ ngày phải trước hoặc trùng đến ngày.";
      return;
    }
    fromInput.value = a;
    toInput.value = b;
    if (errorEl) errorEl.textContent = "";
  });

  function appendSummaryRow(label, value) {
    const body = confirmDialog.querySelector("[data-ds-body]");
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value || "—";
    body.append(dt, dd);
  }

  document.addEventListener("submit", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLFormElement)) return;
    const isClose = target.hasAttribute("data-dong");
    const isCollect = target.hasAttribute("data-thu");
    if (!isClose && !isCollect) return;
    event.preventDefault();
    event.stopPropagation();
    pendingForm = target;
    const btn = target.querySelector("button[type=submit]");
    const title = confirmDialog.querySelector("[data-ds-title]");
    const body = confirmDialog.querySelector("[data-ds-body]");
    const warning = confirmDialog.querySelector("[data-ds-canh]");
    const ok = confirmDialog.querySelector("[data-ds-ok]");
    body.replaceChildren();
    if (isClose) {
      title.textContent = "Chốt kỳ";
      appendSummaryRow("Chủ sân", btn.dataset.ten);
      appendSummaryRow("Kỳ", `${btn.dataset.tu} – ${btn.dataset.den}`);
      appendSummaryRow("Doanh thu", btn.dataset.doanh);
      appendSummaryRow("Hoa hồng", btn.dataset.phi);
      appendSummaryRow("Tỷ lệ áp dụng", btn.dataset.tyle);
      warning.textContent = "Sau khi chốt không thể sửa số liệu của kỳ này.";
      ok.textContent = "Xác nhận chốt kỳ";
    } else {
      title.textContent = "Đánh dấu đã thu";
      appendSummaryRow("Chủ sân", btn.dataset.ten);
      appendSummaryRow("Kỳ", `${btn.dataset.tu} – ${btn.dataset.den}`);
      appendSummaryRow("Số chưa thu", btn.dataset.thuSo);
      warning.textContent = "Mọi dòng hoa hồng chưa thu trong kỳ này sẽ được đánh dấu đã thu.";
      ok.textContent = "Xác nhận đã thu";
    }
    ok.disabled = false;
    if (confirmDialog.parentElement !== document.body) document.body.append(confirmDialog);
    confirmDialog.showModal();
    ok.focus();
  }, true);

  confirmDialog.querySelector("[data-ds-huy]").addEventListener("click", () => confirmDialog.close());
  confirmDialog.addEventListener("close", () => {
    const ok = confirmDialog.querySelector("[data-ds-ok]");
    ok.disabled = false;
  });
  confirmDialog.querySelector("[data-ds-ok]").addEventListener("click", () => {
    const ok = confirmDialog.querySelector("[data-ds-ok]");
    ok.disabled = true;
    ok.textContent = "Đang xử lý...";
    if (pendingForm) pendingForm.submit();
  });
})();
