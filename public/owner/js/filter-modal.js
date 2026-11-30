(function () {
  const openBtn = document.querySelector("[data-mo-bo-loc]");
  const schemaEl = document.getElementById("bo-loc-schema");
  const chipsContainer = document.querySelector("[data-loc-chips]");
  if (!openBtn || !schemaEl) return;

  const schema = JSON.parse(schemaEl.textContent);
  const fieldByKey = new Map(schema.map((item) => [item.key, item]));
  const logic = window.FilterLogic;
  if (!logic) return;
  const TEXT_OPERATORS = logic.TEXT_OPERATORS;
  const dialog = document.createElement("dialog");
  dialog.id = "hop-bo-loc";
  dialog.className = "ad-loc-drawer";
  dialog.setAttribute("aria-labelledby", "bo-loc-tieu-de");
  document.body.append(dialog);

  let row = { field: schema[0].key, operator: "contains", value: "" };

  function toIsoDate(date) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(date);
  }

  function addDays(offset) {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return toIsoDate(d);
  }

  function readUrlConditions() {
    const p = new URLSearchParams(window.location.search);
    return logic.parseFilterConditions({
      t1: p.get("t1"),
      o1: p.get("o1"),
      v1: p.get("v1"),
      t2: p.get("t2"),
      o2: p.get("o2"),
      v2: p.get("v2"),
      l2: p.get("l2"),
    });
  }

  function formatShortDate(iso) {
    const [year, month, day] = String(iso || "").split("-");
    return day && month && year ? `${day}/${month}/${year}` : iso;
  }

  function formatConditionLabel(item) {
    const fieldDef = fieldByKey.get(item.field);
    const label = fieldDef ? fieldDef.label : item.field;
    if (item.from || item.to) return `${label}: ${formatShortDate(item.from)} → ${formatShortDate(item.to)}`;
    return `${label} ${logic.getOperatorLabel(item.operator)} ${item.value}`;
  }

  function renderChips() {
    if (!chipsContainer) return;
    const p = new URLSearchParams(window.location.search);
    const chipItems = [];
    if (p.get("status") === "active" || p.get("status") === "inactive") {
      chipItems.push({
        text: `Trạng thái: ${p.get("status") === "active" ? "Hoạt động" : "Đã khóa"}`,
        removeKeys: ["status"],
      });
    }
    if (p.get("ky") === "thang") chipItems.push({ text: "Mới tháng này", removeKeys: ["ky"] });
    const parsed = readUrlConditions();
    if (parsed.rows[0]) {
      chipItems.push({
        text: formatConditionLabel(parsed.rows[0]),
        removeKeys: ["t1", "o1", "v1", "t2", "o2", "v2", "l2"],
      });
    }
    chipsContainer.hidden = chipItems.length === 0;
    chipsContainer.replaceChildren();
    chipItems.forEach((item) => {
      const a = document.createElement("a");
      a.className = "ad-chip";
      a.href = buildUrl(item.removeKeys);
      a.textContent = item.text;
      const closeIcon = document.createElement("span");
      closeIcon.setAttribute("aria-hidden", "true");
      closeIcon.textContent = "×";
      a.append(closeIcon);
      chipsContainer.append(a);
    });
    if (chipItems.length) {
      const clearAll = document.createElement("a");
      clearAll.className = "ad-chip is-clear";
      clearAll.href = buildUrl(["status", "ky", "t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"]);
      clearAll.textContent = "Xóa tất cả";
      chipsContainer.append(clearAll);
    }
    const badge = document.querySelector("[data-loc-dem]");
    const count = parsed.rows.length ? 1 : 0;
    if (badge) {
      badge.hidden = count === 0;
      badge.textContent = String(count);
    }
  }

  function buildUrl(removeKeys, assignParams) {
    const url = new URL(window.location.href);
    (removeKeys || []).forEach((key) => url.searchParams.delete(key));
    Object.entries(assignParams || {}).forEach(([key, value]) => {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    });
    url.searchParams.delete("page");
    return url.pathname + url.search;
  }

  function navigateWithParams(assignParams) {
    document.body.classList.add("is-dang-loc");
    window.location.href = buildUrl(["t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"], assignParams);
  }

  function renderDialog() {
    dialog.replaceChildren();

    const head = document.createElement("div");
    head.className = "ad-loc-head";
    head.innerHTML =
      '<div><h2 id="bo-loc-tieu-de">Lọc nâng cao</h2><p>Chọn trường, cách so sánh và giá trị rồi bấm Áp dụng.</p></div>';
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ad-icon-btn";
    closeBtn.setAttribute("aria-label", "Đóng bộ lọc");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(closeBtn);
    dialog.append(head);

    const body = document.createElement("div");
    body.className = "ad-loc-than";
    body.append(renderForm());

    const errorEl = document.createElement("p");
    errorEl.className = "ad-loc-loi";
    errorEl.setAttribute("data-loc-loi", "");
    body.append(errorEl);
    dialog.append(body);

    const foot = document.createElement("footer");
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ad-btn is-ghost";
    resetBtn.textContent = "Đặt lại";
    resetBtn.addEventListener("click", () => {
      row = { field: schema[0].key, operator: "contains", value: "", from: "", to: "" };
      renderDialog();
    });
    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "ad-btn";
    applyBtn.textContent = "Áp dụng";
    applyBtn.addEventListener("click", applyFilters);
    foot.append(resetBtn, applyBtn);
    dialog.append(foot);
  }

  function renderForm() {
    const card = document.createElement("article");
    card.className = "ad-loc-the is-simple";

    const fieldDef = fieldByKey.get(row.field) || schema[0];
    if (!row.field) row.field = fieldDef.key;

    card.append(wrapField("Tìm theo", createFieldSelect()));
    if (fieldDef.type === "date") {
      card.append(wrapField("Từ ngày", createDateInput("from", "Từ ngày")));
      card.append(wrapField("Đến ngày", createDateInput("to", "Đến ngày")));
      const preset = document.createElement("div");
      preset.className = "ad-loc-preset";
      [
        ["Hôm nay", 0],
        ["7 ngày qua", -6],
        ["30 ngày qua", -29],
        ["Tháng này", null],
      ].forEach(([presetName, offset]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = presetName;
        btn.addEventListener("click", () => {
          const today = new Date();
          row.from =
            offset == null
              ? toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1))
              : addDays(offset);
          row.to = addDays(0);
          renderDialog();
        });
        preset.append(btn);
      });
      card.append(preset);
    } else {
      card.append(wrapField("Cách so sánh", createOperatorSelect()));
      const valInput = document.createElement("input");
      valInput.value = row.value || "";
      valInput.placeholder = "Nhập giá trị để lọc";
      valInput.setAttribute("aria-label", "Giá trị");
      valInput.addEventListener("input", () => {
        row.value = valInput.value;
      });
      card.append(wrapField("Giá trị", valInput));
    }
    return card;
  }

  function wrapField(labelText, control) {
    const label = document.createElement("label");
    const span = document.createElement("span");
    span.textContent = labelText;
    label.append(span, control);
    return label;
  }

  function createFieldSelect() {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Tìm theo");
    schema.forEach((fieldDef) => {
      const opt = document.createElement("option");
      opt.value = fieldDef.key;
      opt.textContent = fieldDef.label;
      opt.selected = fieldDef.key === row.field;
      select.append(opt);
    });
    select.addEventListener("change", () => {
      row.field = select.value;
      row.operator = "contains";
      row.value = "";
      row.from = "";
      row.to = "";
      renderDialog();
    });
    return select;
  }

  function createOperatorSelect() {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Cách so sánh");
    TEXT_OPERATORS.forEach(([code, label]) => {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = label;
      opt.selected = (row.operator || "contains") === code;
      select.append(opt);
    });
    select.addEventListener("change", () => {
      row.operator = select.value;
    });
    return select;
  }

  function createDateInput(key, ariaLabel) {
    const input = document.createElement("input");
    input.type = "date";
    input.value = row[key] || "";
    input.setAttribute("aria-label", ariaLabel);
    input.addEventListener("input", () => {
      row[key] = input.value;
    });
    return input;
  }

  function applyFilters() {
    const result = logic.buildFilterQuery([row]);
    const errorEl = dialog.querySelector("[data-loc-loi]");
    if (result.error) {
      if (errorEl) errorEl.textContent = result.error;
      return;
    }
    navigateWithParams(result.params);
  }

  openBtn.addEventListener("click", () => {
    const parsed = readUrlConditions();
    row = parsed.rows[0]
      ? { ...parsed.rows[0] }
      : { field: schema[0].key, operator: "contains", value: "", from: "", to: "" };
    renderDialog();
    if (dialog.parentElement !== document.body) document.body.append(dialog);
    dialog.showModal();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.getAttribute("aria-label") === "Giá trị") {
      event.preventDefault();
      applyFilters();
    }
  });
  dialog.addEventListener("close", () => openBtn.focus());
  renderChips();
})();
