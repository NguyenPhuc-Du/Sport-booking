(function () {
  const openBtn = document.querySelector("[data-venue-or-open]");
  const dataEl = document.getElementById("venue-or-data");
  const chipsContainer = document.querySelector("[data-venue-or-chips]");
  if (!openBtn || !dataEl) return;

  const venues = JSON.parse(dataEl.textContent || "[]");
  const byId = new Map(venues.map((venue) => [venue.id, venue.name]));
  const hidden = openBtn.parentElement.querySelector('input[name="cs"]');
  const dialog = document.createElement("dialog");
  dialog.className = "ad-loc-drawer";
  dialog.setAttribute("aria-labelledby", "bo-loc-co-so-tieu-de");
  document.body.append(dialog);

  let rows = [""];

  function readSelected() {
    const raw = hidden ? hidden.value : "";
    const seen = new Set();
    return String(raw || "")
      .split(",")
      .map((id) => id.trim())
      .filter((id) => {
        if (!byId.has(id) || seen.has(id)) return false;
        seen.add(id);
        return true;
      });
  }

  function chipUrl(nextIds) {
    const url = new URL(window.location.href);
    url.searchParams.delete("page");
    if (nextIds.length) url.searchParams.set("cs", nextIds.join(","));
    else url.searchParams.delete("cs");
    return url.pathname + url.search;
  }

  function renderChips() {
    if (!chipsContainer) return;
    const ids = readSelected();
    const badge = document.querySelector("[data-venue-or-count]");
    chipsContainer.hidden = ids.length === 0;
    chipsContainer.replaceChildren();
    if (badge) {
      badge.hidden = ids.length === 0;
      badge.textContent = String(ids.length);
    }
    if (!ids.length) return;

    const label = document.createElement("span");
    label.className = "cs-chip-label";
    label.innerHTML = '<i class="bi bi-buildings" aria-hidden="true"></i>';
    label.append(document.createTextNode("Cơ sở"));
    chipsContainer.append(label);

    ids.forEach((id, index) => {
      if (index > 0) {
        const join = document.createElement("span");
        join.className = "cs-or";
        join.textContent = "hoặc";
        chipsContainer.append(join);
      }
      const name = byId.get(id) || id;
      const chip = document.createElement("span");
      chip.className = "cs-chip";
      const text = document.createElement("span");
      text.className = "cs-chip-name";
      text.textContent = name;
      const remove = document.createElement("a");
      remove.className = "cs-chip-x";
      remove.href = chipUrl(ids.filter((item) => item !== id));
      remove.setAttribute("aria-label", "Bỏ " + name);
      remove.textContent = "×";
      chip.append(text, remove);
      chipsContainer.append(chip);
    });
  }

  function optionsFor(index) {
    const taken = new Set(rows.filter((id, rowIndex) => rowIndex !== index && id));
    return venues.filter((venue) => !taken.has(venue.id));
  }

  function canAdd() {
    const used = new Set(rows.filter(Boolean));
    return rows.every(Boolean) && venues.some((venue) => !used.has(venue.id));
  }

  function renderDialog() {
    dialog.replaceChildren();

    const head = document.createElement("div");
    head.className = "ad-loc-head";
    const titles = document.createElement("div");
    const heading = document.createElement("h2");
    heading.id = "bo-loc-co-so-tieu-de";
    heading.textContent = "Lọc nâng cao";
    const note = document.createElement("p");
    note.textContent = "Chọn một cơ sở, rồi thêm cơ sở khác nếu cần. Phiếu thuộc bất kỳ cơ sở nào đã chọn sẽ được hiện.";
    titles.append(heading, note);
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ad-icon-btn";
    closeBtn.setAttribute("aria-label", "Đóng bộ lọc");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("click", () => dialog.close());
    head.append(titles, closeBtn);
    dialog.append(head);

    const body = document.createElement("div");
    body.className = "ad-loc-than";
    const card = document.createElement("article");
    card.className = "ad-loc-the is-simple";

    rows.forEach((value, index) => {
      const row = document.createElement("div");
      row.className = "ad-loc-venue-row";
      const label = document.createElement("label");
      const span = document.createElement("span");
      span.textContent = "Cơ sở " + (index + 1);
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Cơ sở " + (index + 1));
      const blank = document.createElement("option");
      blank.value = "";
      blank.textContent = "Chọn cơ sở";
      select.append(blank);
      optionsFor(index).forEach((venue) => {
        const option = document.createElement("option");
        option.value = venue.id;
        option.textContent = venue.name;
        option.selected = venue.id === value;
        select.append(option);
      });
      select.addEventListener("change", () => {
        rows[index] = select.value;
        renderDialog();
        const selects = dialog.querySelectorAll("select");
        if (selects[index]) selects[index].focus();
      });
      label.append(span, select);
      row.append(label);

      if (rows.length > 1) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "ad-loc-x";
        remove.setAttribute("aria-label", "Bỏ cơ sở này");
        remove.textContent = "×";
        remove.addEventListener("click", () => {
          rows.splice(index, 1);
          if (!rows.length) rows = [""];
          renderDialog();
        });
        row.append(remove);
      }
      card.append(row);
    });

    const add = document.createElement("button");
    add.type = "button";
    add.className = "ad-loc-add";
    add.textContent = "Thêm cơ sở";
    add.disabled = !canAdd();
    add.addEventListener("click", () => {
      if (!canAdd()) return;
      rows.push("");
      renderDialog();
      const selects = dialog.querySelectorAll("select");
      if (selects.length) selects[selects.length - 1].focus();
    });
    card.append(add);

    const errorEl = document.createElement("p");
    errorEl.className = "ad-loc-loi";
    errorEl.setAttribute("data-loc-loi", "");
    body.append(card, errorEl);
    dialog.append(body);

    const foot = document.createElement("footer");
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ad-btn is-ghost";
    resetBtn.textContent = "Đặt lại";
    resetBtn.addEventListener("click", () => {
      rows = [""];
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

  function chosenIds() {
    const ids = [];
    rows.forEach((id) => {
      if (!id || ids.includes(id) || !byId.has(id)) return;
      ids.push(id);
    });
    return ids;
  }

  function applyFilters() {
    const errorEl = dialog.querySelector("[data-loc-loi]");
    if (rows.some((id) => id) && rows.some((id) => !id)) {
      if (errorEl) errorEl.textContent = "Chọn cơ sở cho dòng còn trống, hoặc bỏ dòng đó.";
      return;
    }
    const ids = chosenIds();
    if (hidden) hidden.value = ids.join(",");

    const form = openBtn.closest("form");
    const params = new URLSearchParams();
    if (form) {
      const data = new FormData(form);
      for (const [key, value] of data.entries()) {
        if (key === "cs") continue;
        const text = String(value || "").trim();
        if (text) params.append(key, text);
      }
    }
    if (ids.length) params.set("cs", ids.join(","));
    const action = (form && form.getAttribute("action")) || window.location.pathname;
    document.body.classList.add("is-dang-loc");
    const query = params.toString();
    window.location.href = query ? action + "?" + query : action;
  }

  openBtn.addEventListener("click", () => {
    const saved = readSelected();
    rows = saved.length ? saved.slice() : [""];
    renderDialog();
    dialog.showModal();
  });
  dialog.addEventListener("close", () => openBtn.focus());
  renderChips();
})();
