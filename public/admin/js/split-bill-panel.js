(function () {
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function createMetaAdder(rowClass) {
    return function meta(parent, label, value) {
      const row = el("div", rowClass);
      row.append(el("span", null, label), el("strong", null, value || "—"));
      parent.appendChild(row);
    };
  }

  function initSplitBillPanel(opts) {
    const table = document.getElementById(opts.tableId);
    const dataNode = document.getElementById(opts.dataId);
    if (!table || !dataNode) return;

    const items = JSON.parse(dataNode.textContent || "[]");
    const rows = Array.from(table.querySelectorAll(opts.rowSelector));
    const billRows = opts.billRows || 8;
    const meta = createMetaAdder(opts.metaRowClass || "sl-meta-row");
    let openKey = null;

    function clearBills() {
      table.querySelectorAll(opts.slotSelector).forEach((slot) => slot.replaceChildren());
    }

    function sizeBill() {
      const row = table.querySelector(opts.rowSelector);
      const slot = table.querySelector(opts.slotSelector);
      const wrap = table.closest(opts.wrapSelector);
      if (!row || !slot || !wrap) return;
      const rowH = row.getBoundingClientRect().height;
      const bodyH = table.tBodies[0].getBoundingClientRect().height;
      const billH = rowH * billRows;
      slot.style.height = billH + "px";
      const extra = Math.max(0, billH - bodyH);
      wrap.style.paddingBottom = extra ? extra + "px" : "";
    }

    function resetBillSize() {
      const slot = table.querySelector(opts.slotSelector);
      const wrap = table.closest(opts.wrapSelector);
      if (slot) slot.style.height = "";
      if (wrap) wrap.style.paddingBottom = "";
    }

    function closePanel() {
      openKey = null;
      table.classList.remove("is-open");
      clearBills();
      resetBillSize();
    }

    function openPanel(key) {
      const item = items.find((entry) => opts.matchItem(entry, key));
      const slot = table.querySelector(opts.slotSelector);
      if (!item || !slot) return;
      openKey = key;
      table.classList.add("is-open");
      clearBills();
      slot.appendChild(opts.renderItem(item, { el, meta, closePanel, table }));
      sizeBill();
    }

    function toggle(key) {
      if (openKey === key) closePanel();
      else openPanel(key);
    }

    rows.forEach((row) => {
      const key = row.dataset[opts.datasetKey];
      row.addEventListener("click", () => toggle(key));
      row.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        toggle(key);
      });
    });

    const detailCell = table.querySelector(opts.detailCellSelector);
    if (detailCell) {
      detailCell.addEventListener("click", (event) => event.stopPropagation());
    }

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closePanel();
    });
  }

  window.initSplitBillPanel = initSplitBillPanel;
})();
