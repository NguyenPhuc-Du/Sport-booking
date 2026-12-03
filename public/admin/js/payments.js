/**
 * Payment filters: dd/mm/yyyy date inputs and formatted VND amounts.
 */
(function () {
  const form = document.querySelector("[data-gd-loc]");
  if (!form) return;
  const errorEl = form.querySelector("[data-gd-error]");
  const fromDisplay = form.querySelector("[data-display=from]");
  const toDisplay = form.querySelector("[data-display=to]");
  const fromInput = form.querySelector("[name=from]");
  const toInput = form.querySelector("[name=to]");

  function parseIsoDate(text) {
    const match = String(text || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return text.trim() ? "invalid" : "";
    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
      return "invalid";
    }
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function parseNumeric(text) {
    const digits = String(text || "").replace(/\D/g, "");
    return digits ? Number(digits) : null;
  }

  function formatMoneyInput(input) {
    const raw = input.value.replace(/\D/g, "");
    input.value = raw ? new Intl.NumberFormat("vi-VN").format(Number(raw)) : "";
  }

  form.querySelectorAll("[name=minAmount], [name=maxAmount]").forEach((input) => {
    input.addEventListener("input", () => formatMoneyInput(input));
  });

  function formatDisplayDate(isoText) {
    const [year, month, day] = String(isoText || "").split("-");
    return day ? `${day}/${month}/${year}` : "";
  }

  function formatMoneyValue(value) {
    return value ? new Intl.NumberFormat("vi-VN").format(Number(value)) : "";
  }

  form.querySelectorAll("[data-set-date]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [start, end] = btn.getAttribute("data-set-date").split("|");
      fromDisplay.value = formatDisplayDate(start);
      toDisplay.value = formatDisplayDate(end);
      form.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  form.querySelectorAll("[data-set-amount]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [minVal, maxVal] = btn.getAttribute("data-set-amount").split("|");
      form.minAmount.value = formatMoneyValue(minVal);
      form.maxAmount.value = formatMoneyValue(maxVal);
      form.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });

  form.addEventListener("submit", (event) => {
    const startIso = parseIsoDate(fromDisplay.value);
    const endIso = parseIsoDate(toDisplay.value);
    const minVal = parseNumeric(form.minAmount.value);
    const maxVal = parseNumeric(form.maxAmount.value);
    if (startIso === "invalid" || endIso === "invalid" || (startIso && endIso && startIso > endIso)) {
      event.preventDefault();
      errorEl.textContent = "Nhập từ ngày và đến ngày dạng dd/mm/yyyy. Từ ngày phải trước hoặc trùng đến ngày.";
      return;
    }
    if (minVal != null && maxVal != null && minVal > maxVal) {
      event.preventDefault();
      errorEl.textContent = "Số tiền từ phải nhỏ hơn hoặc bằng số tiền đến.";
      return;
    }
    fromInput.value = startIso;
    toInput.value = endIso;
    errorEl.textContent = "";
    form.querySelectorAll("input[name], select[name]").forEach((field) => {
      if (!String(field.value || "").trim()) field.disabled = true;
    });
  });

  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      const code = btn.getAttribute("data-copy") || "";
      if (navigator.clipboard) navigator.clipboard.writeText(code);
      btn.setAttribute("aria-label", "Đã sao chép");
    });
  });
})();
