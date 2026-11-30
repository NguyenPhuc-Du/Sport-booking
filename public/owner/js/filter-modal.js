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

  let rows = [];
  let joinMode = "and";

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

  function formatConditionLabel(row) {
    const fieldDef = fieldByKey.get(row.field);
    const label = fieldDef ? fieldDef.label : row.field;
    if (row.from || row.to) return `${label}: ${formatShortDate(row.from)} → ${formatShortDate(row.to)}`;
    return `${label} ${logic.getOperatorLabel(row.operator)} ${row.value}`;
  }

  function renderChips() {
    if (!chipsContainer) return;
    const p = new URLSearchParams(window.location.search);
    const chipItems = [];
    if (p.get("status") === "active" || p.get("status") === "inactive") {
      chipItems.push({ text: `Trạng thái: ${p.get("status") === "active" ? "Hoạt động" : "Đã khóa"}`, removeKeys: ["status"] });
    }
    if (p.get("ky") === "thang") chipItems.push({ text: "Mới tháng này", removeKeys: ["ky"] });
    const parsed = readUrlConditions();
    parsed.rows.forEach((item, index) => {
      const removeKeys = item.from ? ["t1", "o1", "v1", "t2", "o2", "v2", "l2"] : index === 0 ? ["t1", "o1", "v1"] : ["t2", "o2", "v2"];
      chipItems.push({ text: formatConditionLabel(item), removeKeys });
    });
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
    const count = parsed.rows.length;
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
    head.innerHTML = "<div><h2 id=\"bo-loc-tieu-de\">Bộ lọc</h2><p>Chọn tìm theo gì, rồi nhập giá trị. Bấm Áp dụng để xem danh sách.</p></div>";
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

    const modeGroup = document.createElement("div");
    modeGroup.className = "ad-loc-che";
    modeGroup.setAttribute("role", "group");
    modeGroup.setAttribute("aria-label", "Cách ghép điều kiện");
    [["and", "Khớp tất cả"], ["or", "Khớp bất kỳ"]].forEach(([code, label]) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.className = joinMode === code ? "is-on" : "";
      btn.addEventListener("click", () => { joinMode = code; renderDialog(); });
      modeGroup.append(btn);
    });
    body.append(modeGroup);
    const hint = document.createElement("p");
    hint.className = "ad-loc-goi";
    hint.textContent = joinMode === "not"
      ? "Link này đang loại điều kiện thứ hai. Bấm Khớp tất cả hoặc Khớp bất kỳ nếu muốn đổi."
      : "Khớp tất cả: phải đúng mọi điều kiện. Khớp bất kỳ: chỉ cần một điều kiện đúng.";
    body.append(hint);

    rows.forEach((item, index) => body.append(renderRow(item, index)));

    const hasDate = rows.some((item) => {
      const def = fieldByKey.get(item.field);
      return def && def.type === "date";
    });
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "ad-btn is-ghost ad-loc-them";
    addBtn.textContent = "+ Thêm điều kiện";
    addBtn.disabled = rows.length >= 2 || hasDate;
    addBtn.addEventListener("click", () => {
      rows.push({ field: schema[0].key, operator: "contains", value: "" });
      renderDialog();
    });
    body.append(addBtn);
    if (hasDate) {
      const dateNote = document.createElement("p");
      dateNote.className = "ad-loc-goi";
      dateNote.textContent = "Khoảng ngày đã dùng hết 2 điều kiện. Bỏ khoảng này nếu muốn thêm điều kiện khác.";
      body.append(dateNote);
    }

    const errorEl = document.createElement("p");
    errorEl.className = "ad-loc-loi";
    errorEl.setAttribute("data-loc-loi", "");
    body.append(errorEl);

    const saveBox = document.createElement("div");
    saveBox.className = "ad-loc-luu";
    const nameInput = document.createElement("input");
    nameInput.placeholder = "Đặt tên để dùng lại";
    nameInput.setAttribute("aria-label", "Tên bộ lọc cần lưu");
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "ad-btn is-ghost";
    saveBtn.textContent = "Lưu";
    saveBtn.addEventListener("click", () => savePreset(nameInput.value));
    saveBox.append(nameInput, saveBtn);
    loadSavedPresets().forEach((item) => {
      const presetBtn = document.createElement("button");
      presetBtn.type = "button";
      presetBtn.className = "ad-chip";
      presetBtn.textContent = item.name;
      presetBtn.addEventListener("click", () => { window.location.href = item.href; });
      saveBox.append(presetBtn);
    });
    body.append(saveBox);
    dialog.append(body);

    const foot = document.createElement("footer");
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ad-btn is-ghost";
    resetBtn.textContent = "Đặt lại";
    resetBtn.addEventListener("click", () => { rows = []; joinMode = "and"; renderDialog(); });
    const applyBtn = document.createElement("button");
    applyBtn.type = "button";
    applyBtn.className = "ad-btn";
    applyBtn.textContent = "Áp dụng";
    applyBtn.addEventListener("click", applyFilters);
    foot.append(resetBtn, applyBtn);
    dialog.append(foot);
  }

  function renderRow(item, index) {
    const card = document.createElement("article");
    card.className = "ad-loc-the";
    const head = document.createElement("div");
    head.className = "ad-loc-the-dau";
    const title = document.createElement("strong");
    title.textContent = `Điều kiện ${index + 1}`;
    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "ad-loc-xoa";
    removeBtn.textContent = "Xóa";
    removeBtn.addEventListener("click", () => { rows.splice(index, 1); renderDialog(); });
    head.append(title, removeBtn);
    card.append(head);

    const fieldDef = fieldByKey.get(item.field) || schema[0];
    if (!item.field) item.field = fieldDef.key;
    card.append(wrapField("Tìm theo", createFieldSelect(item)));
    if (fieldDef.type === "date") {
      card.append(wrapField("Từ ngày", createDateInput(item, "from", "Từ ngày")));
      card.append(wrapField("Đến ngày", createDateInput(item, "to", "Đến ngày")));
      const preset = document.createElement("div");
      preset.className = "ad-loc-preset";
      [["Hôm nay", 0], ["7 ngày qua", -6], ["30 ngày qua", -29], ["Tháng này", null]].forEach(([presetName, offset]) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = presetName;
        btn.addEventListener("click", () => {
          const today = new Date();
          item.from = offset == null ? toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1)) : addDays(offset);
          item.to = addDays(0);
          renderDialog();
        });
        preset.append(btn);
      });
      card.append(preset);
    } else {
      card.append(wrapField("Cách so sánh", createOperatorSelect(item)));
      const valInput = document.createElement("input");
      valInput.value = item.value || "";
      valInput.placeholder = fieldDef.key === "phone" ? "0901..." : "Nhập để lọc";
      valInput.setAttribute("aria-label", "Giá trị");
      valInput.addEventListener("input", () => { item.value = valInput.value; });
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

  function createFieldSelect(item) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Tìm theo");
    schema.forEach((fieldDef) => {
      const opt = document.createElement("option");
      opt.value = fieldDef.key;
      opt.textContent = fieldDef.label;
      opt.selected = fieldDef.key === item.field;
      select.append(opt);
    });
    select.addEventListener("change", () => {
      item.field = select.value;
      item.operator = "contains";
      item.value = "";
      item.from = "";
      item.to = "";
      renderDialog();
    });
    return select;
  }

  function createOperatorSelect(item) {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Cách so sánh");
    TEXT_OPERATORS.forEach(([code, label]) => {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = label;
      opt.selected = (item.operator || "contains") === code;
      select.append(opt);
    });
    select.addEventListener("change", () => { item.operator = select.value; });
    return select;
  }

  function createDateInput(item, key, ariaLabel) {
    const input = document.createElement("input");
    input.type = "date";
    input.value = item[key] || "";
    input.setAttribute("aria-label", ariaLabel);
    input.addEventListener("input", () => { item[key] = input.value; });
    return input;
  }

  function applyFilters() {
    const result = logic.buildFilterQuery(rows, joinMode);
    const errorEl = dialog.querySelector("[data-loc-loi]");
    if (result.error) {
      if (errorEl) errorEl.textContent = result.error;
      return;
    }
    navigateWithParams(result.params);
  }

  function storageKey() {
    return `sz-loc:${openBtn.getAttribute("data-admin") || "chung"}:${window.location.pathname}`;
  }

  function loadSavedPresets() {
    try {
      return JSON.parse(localStorage.getItem(storageKey()) || "[]").map((item) => ({
        name: item.name || item.ten,
        href: item.href,
      }));
    } catch (_) {
      return [];
    }
  }

  function savePreset(name) {
    const cleanName = String(name || "").trim();
    const errorEl = dialog.querySelector("[data-loc-loi]");
    if (!cleanName) {
      if (errorEl) errorEl.textContent = "Nhập tên trước khi lưu.";
      return;
    }
    const result = logic.buildFilterQuery(rows, joinMode);
    if (result.error) {
      if (errorEl) errorEl.textContent = result.error;
      return;
    }
    const list = loadSavedPresets().filter((item) => item.name !== cleanName);
    list.unshift({ name: cleanName, href: buildUrl(["t1", "o1", "v1", "t2", "o2", "v2", "l2", "page"], result.params) });
    localStorage.setItem(storageKey(), JSON.stringify(list.slice(0, 8)));
    renderDialog();
  }

  openBtn.addEventListener("click", () => {
    const parsed = readUrlConditions();
    rows = parsed.rows.length ? parsed.rows : [{ field: schema[0].key, operator: "contains", value: "" }];
    joinMode = parsed.joinMode;
    renderDialog();
    if (dialog.parentElement !== document.body) document.body.append(dialog);
    dialog.showModal();
  });
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName === "INPUT" && event.target.type !== "text") {
      event.preventDefault();
      applyFilters();
    }
    if (event.key === "Enter" && event.target.getAttribute("aria-label") === "Giá trị") {
      event.preventDefault();
      applyFilters();
    }
  });
  dialog.addEventListener("close", () => openBtn.focus());
  renderChips();
})();
