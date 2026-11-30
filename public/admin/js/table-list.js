(function () {
  const token = document.querySelector('meta[name="csrf-token"]');
  const searchInput = document.getElementById("tim-khach");
  const clearSearchBtn = document.querySelector("[data-xoa-tim]");
  function updateClearVisibility() {
    if (!searchInput || !clearSearchBtn) return;
    const hasValue = searchInput.value.trim().length > 0;
    clearSearchBtn.hidden = !hasValue;
    const kbd = searchInput.parentElement.querySelector("kbd");
    if (kbd) kbd.hidden = hasValue;
  }
  if (searchInput && clearSearchBtn) {
    searchInput.addEventListener("input", updateClearVisibility);
    clearSearchBtn.addEventListener("click", () => {
      clearTimeout(searchTimer);
      const url = new URL(window.location.href);
      url.searchParams.delete("q");
      url.searchParams.delete("page");
      window.location.href = url.pathname + url.search;
    });
  }
  let searchTimer = 0;
  const toolbarForm = document.querySelector(".ad-toolbar");
  if (searchInput && document.querySelector("[data-mo-bo-loc]")) {
    searchInput.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        const url = new URL(window.location.href);
        const q = searchInput.value.trim();
        const current = url.searchParams.get("q") || "";
        if (q === current) return;
        if (q) url.searchParams.set("q", q);
        else url.searchParams.delete("q");
        url.searchParams.delete("page");
        window.location.href = url.pathname + url.search;
      }, 400);
    });
    if (toolbarForm) {
      toolbarForm.addEventListener("submit", (event) => {
        event.preventDefault();
        clearTimeout(searchTimer);
        const url = new URL(window.location.href);
        const q = searchInput.value.trim();
        if (q) url.searchParams.set("q", q);
        else url.searchParams.delete("q");
        const status = toolbarForm.querySelector("[name=status]");
        if (status && status.value) url.searchParams.set("status", status.value);
        else url.searchParams.delete("status");
        url.searchParams.delete("page");
        window.location.href = url.pathname + url.search;
      });
    }
  }
  document.addEventListener("keydown", (event) => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (!searchInput) return;
    event.preventDefault();
    searchInput.focus();
  });

  document.addEventListener("click", (event) => {
    const pop = document.querySelector("details.ad-filter-pop[open]");
    if (pop && !pop.contains(event.target)) pop.open = false;
    const exp = document.querySelector("details.ad-export[open]");
    if (exp && !exp.contains(event.target)) exp.open = false;
  });

  document.querySelectorAll("[data-page-size]").forEach((size) => {
    size.addEventListener("change", () => {
      const url = new URL(window.location.href);
      url.searchParams.set("pageSize", size.value);
      url.searchParams.delete("page");
      url.searchParams.delete("logPage");
      window.location.href = url.toString();
    });
  });

  const boxes = () => [...document.querySelectorAll(".ad-list tbody .ad-check")];
  const bulk = document.getElementById("hang-loat");
  const countEl = document.querySelector("[data-so-chon]");
  const exportLink = document.querySelector("[data-bulk-export]");
  function syncBulkSelection() {
    if (!bulk) return;
    const selected = boxes().filter((box) => box.checked);
    bulk.classList.toggle("is-on", selected.length > 0);
    if (countEl) countEl.textContent = String(selected.length);
    bulk.querySelectorAll("input[name=ids]").forEach((input) => input.remove());
    selected.forEach((box) => {
      const input = document.createElement("input");
      input.type = "hidden";
      input.name = "ids";
      input.value = box.value;
      bulk.append(input);
    });
    if (exportLink) {
      const url = new URL(exportLink.getAttribute("href"), window.location.origin);
      if (selected.length) url.searchParams.set("ids", selected.map((box) => box.value).join(","));
      else url.searchParams.delete("ids");
      exportLink.href = url.pathname + url.search;
    }
  }
  document.addEventListener("change", (event) => {
    if (event.target.matches("[data-check-all]")) {
      boxes().forEach((box) => { box.checked = event.target.checked; });
    }
    if (event.target.classList.contains("ad-check")) syncBulkSelection();
  });

  const openImportBtn = document.querySelector("[data-open-import]");
  const dialog = document.getElementById("modal-nhap");
  if (openImportBtn && dialog) openImportBtn.addEventListener("click", () => dialog.showModal());
  const drop = document.querySelector("[data-drop]");
  if (drop && dialog) {
    const input = drop.querySelector("input[type=file]");
    const nameEl = drop.querySelector("[data-file-name]");
    const previewEl = dialog.querySelector("[data-preview]");
    const form = dialog.querySelector("form");
    const handleFile = (file) => {
      if (!file) return;
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      nameEl.textContent = file.name;
      const body = new FormData();
      body.append("tep", file);
      if (token) body.append("_csrf", token.content);
      fetch(`${form.action}${form.action.includes("?") ? "&" : "?"}xem=1`, {
        method: "POST",
        body,
        headers: token ? { "x-csrf-token": token.content } : {},
      })
        .then((res) => res.json())
        .then((data) => {
          const escapeHtml = (value) => String(value || "").replace(/[&<>"']/g, (ch) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
          }[ch]));
          const rows = data.dong || [];
          previewEl.hidden = false;
          previewEl.innerHTML = rows.length
            ? `<table><tbody>${rows.map((item) => `<tr><td>${escapeHtml(item.so)}</td><td>${escapeHtml(item.fullName)}</td><td>${escapeHtml(item.email)}</td><td>${escapeHtml(item.loi || "Sẵn sàng")}</td></tr>`).join("")}</tbody></table>`
            : "<p>File không có dòng dữ liệu.</p>";
        })
        .catch(() => {
          previewEl.hidden = false;
          previewEl.textContent = "Không xem trước được file.";
        });
    };
    ["dragenter", "dragover"].forEach((name) => drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add("is-over");
    }));
    ["dragleave", "drop"].forEach((name) => drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.remove("is-over");
    }));
    drop.addEventListener("drop", (event) => handleFile(event.dataTransfer.files[0]));
    input.addEventListener("change", () => handleFile(input.files[0]));
  }
})();
