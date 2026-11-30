(function () {
  const drawer = document.getElementById("hh-drawer");
  const floor = document.getElementById("hh-floor");
  const confirmBox = document.getElementById("hh-confirm");
  const ownerForm = document.querySelector("[data-owner-form]");
  const resetForm = document.querySelector("[data-reset-form]");
  const slot = document.querySelector("[data-san-slot]");
  let pending = null;
  let home = null;
  let previewAbort = null;

  function openDialog(dialog) {
    if (!dialog || dialog.open) return;
    if (dialog.parentElement !== document.body) document.body.appendChild(dialog);
    dialog.showModal();
  }

  function closeDialog(dialog) {
    if (dialog && dialog.open) dialog.close();
  }

  function setError(form, name, message) {
    const node = form.querySelector(`[data-err="${name}"]`);
    const input = form.querySelector(`[name="${name}"]`);
    if (node) node.textContent = message;
    if (input) input.setAttribute("aria-invalid", message ? "true" : "false");
    return !message;
  }

  function validateForm(form) {
    const rate = Number(form.rate.value);
    const note = form.note.value.trim();
    const date = form.effectiveFrom.value;
    const a = setError(form, "rate", Number.isFinite(rate) && rate >= 0 && rate <= 100 ? "" : "Nhập tỷ lệ từ 0 đến 100");
    const b = setError(form, "date", date ? "" : "Chọn ngày hiệu lực");
    const c = setError(form, "note", note ? "" : "Nhập lý do thay đổi");
    const save = form.querySelector("[data-save]");
    if (save) save.disabled = !(a && b && c);
    return a && b && c;
  }

  function formatVnDate(iso) {
    const [y, m, d] = iso.split("-");
    return d && m && y ? `${d}/${m}/${y}` : iso;
  }

  function parseMoney(text) {
    const n = Number(String(text || "").replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }

  function formatMoney(n) {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND", maximumFractionDigits: 0 }).format(n);
  }

  async function loadPreview() {
    const box = document.querySelector("[data-preview]");
    const id = ownerForm.querySelector("[data-owner-id]").value;
    const rate = ownerForm.rate.value;
    if (!box || !id || rate === "") return;
    if (previewAbort) previewAbort.abort();
    previewAbort = new AbortController();
    box.innerHTML = "<p class=\"hh-quiet\">Đang tính tác động...</p>";
    try {
      const url = `/admin/commissions?tab=cau-hinh&xemJson=1&sua=${encodeURIComponent(id)}&tyLe=${encodeURIComponent(rate)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" }, signal: previewAbort.signal });
      if (!res.ok) throw new Error("error");
      const data = await res.json();
      const preview = data.xem;
      if (!preview) throw new Error("empty");
      const diff = parseMoney(preview.moi) - parseMoney(preview.cu);
      box.innerHTML = `<p>Doanh thu 30 ngày <strong>${preview.doanhThu}</strong></p><p>Hoa hồng hiện tại <strong>${preview.cu}</strong></p><p>Hoa hồng sau thay đổi <strong>${preview.moi}</strong></p><p>Chênh lệch <strong>${diff >= 0 ? "+" : "−"}${formatMoney(Math.abs(diff))}</strong></p>`;
    } catch (error) {
      if (error && error.name === "AbortError") return;
      box.innerHTML = "<p>Không tính được bản xem trước.</p>";
      const again = document.createElement("button");
      again.type = "button";
      again.className = "hh-btn is-secondary";
      again.textContent = "Thử lại";
      again.addEventListener("click", loadPreview);
      box.append(again);
    }
  }

  document.querySelectorAll("[data-hh-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll("[data-hh-tab]").forEach((item) => {
        const on = item === button;
        item.classList.toggle("is-on", on);
        item.setAttribute("aria-selected", on ? "true" : "false");
      });
      document.querySelectorAll("[data-hh-panel]").forEach((panel) => {
        panel.hidden = panel.getAttribute("data-hh-panel") !== button.getAttribute("data-hh-tab");
      });
    });
  });

  const searchParams = new URLSearchParams(window.location.search);
  if (searchParams.get("logQ") || searchParams.get("logTu") || searchParams.get("logDen") || searchParams.get("logPage") || searchParams.get("mo") === "log") {
    const logTab = document.querySelector("[data-hh-tab=log]");
    if (logTab) logTab.click();
  }

  const openFloor = document.querySelector("[data-open-floor]");
  if (openFloor && floor) openFloor.addEventListener("click", () => openDialog(floor));

  document.querySelectorAll("[data-edit]").forEach((button) => {
    button.addEventListener("click", () => {
      const row = button.closest(".hh-row");
      const box = row.querySelector(".hh-sans");
      if (home && home.box) home.row.append(home.box);
      home = { row, box };
      if (box) slot.append(box);
      if (box) box.hidden = false;
      const id = row.dataset.id;
      ownerForm.querySelector("[data-owner-id]").value = id;
      resetForm.querySelector("[data-reset-id]").value = id;
      drawer.querySelector("[data-owner-name]").textContent = row.dataset.ten;
      drawer.querySelector("[data-owner-email]").textContent = row.dataset.email;
      drawer.querySelector("[data-owner-now]").textContent = ` · đang ${row.querySelector(".hh-badge.is-rate").textContent}`;
      ownerForm.rate.value = "";
      ownerForm.note.value = "";
      ownerForm.querySelectorAll("[data-err]").forEach((node) => { node.textContent = ""; });
      ownerForm.querySelector("[data-save]").disabled = true;
      document.querySelector("[data-preview]").textContent = "Nhập tỷ lệ để xem hoa hồng trước và sau.";
      openDialog(drawer);
      ownerForm.rate.focus();
    });
  });

  if (ownerForm) {
    ownerForm.addEventListener("input", () => validateForm(ownerForm));
    ownerForm.rate.addEventListener("change", loadPreview);
    ownerForm.addEventListener("submit", (event) => {
      if (!validateForm(ownerForm)) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      pending = ownerForm;
      confirmBox.querySelector("[data-confirm-text]").textContent = `Áp dụng cho giao dịch từ ${formatVnDate(ownerForm.effectiveFrom.value)}. Giao dịch đã chốt giữ nguyên tỷ lệ.`;
      openDialog(confirmBox);
    });
  }

  const floorForm = document.querySelector("[data-floor-form]");
  if (floorForm) {
    floorForm.addEventListener("input", () => validateForm(floorForm));
    floorForm.addEventListener("submit", (event) => {
      if (!validateForm(floorForm)) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      pending = floorForm;
      confirmBox.querySelector("[data-confirm-text]").textContent = `Mức sàn mới áp dụng từ ${formatVnDate(floorForm.effectiveFrom.value)} cho chủ sân đang dùng mức mặc định.`;
      openDialog(confirmBox);
    });
  }

  const resetButton = document.querySelector("[data-reset]");
  if (resetButton) {
    resetButton.addEventListener("click", () => {
      pending = resetForm;
      confirmBox.querySelector("[data-confirm-text]").textContent = `Chủ sân này về mức sàn từ ${formatVnDate(resetForm.effectiveFrom.value)}.`;
      openDialog(confirmBox);
    });
  }

  const ok = document.querySelector("[data-confirm-ok]");
  if (ok) {
    ok.addEventListener("click", () => {
      const form = pending;
      pending = null;
      ok.disabled = true;
      ok.textContent = "Đang lưu...";
      if (form) form.submit();
    });
  }

  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!form.classList || !form.classList.contains("hh-san")) return;
    event.preventDefault();
    if (!form.rate.value || !form.effectiveFrom.value) return;
    pending = form;
    confirmBox.querySelector("[data-confirm-text]").textContent = `Tỷ lệ sân áp dụng cho giao dịch từ ${formatVnDate(form.effectiveFrom.value)}.`;
    openDialog(confirmBox);
  });
  document.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => closeDialog(button.closest("dialog")));
  });

  if (drawer) {
    drawer.addEventListener("close", () => {
      if (home && home.box) {
        home.box.hidden = true;
        home.row.append(home.box);
        home = null;
      }
    });
  }
})();
