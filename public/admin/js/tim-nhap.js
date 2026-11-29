/**
 * Ô tìm và bộ lọc chỉ gửi khi người dùng chốt.
 * Gõ tiếng Việt (Telex/VNI) dùng Enter để chốt dấu, nên Enter lúc đang gõ dở không được tìm.
 */
(function () {
  function enterLaChot(event) {
    if (event.key !== "Enter") return false;
    if (event.isComposing || event.keyCode === 229) return false;
    return true;
  }

  document.querySelectorAll("form[data-tim-nhap]").forEach((form) => {
    const o = form.querySelector("[data-tim-o]");
    const nut = form.querySelector("[data-tim-nut]");
    const xoa = form.querySelector("[data-tim-xoa]");
    const goi = form.querySelector(".gd-enter");
    if (!o || !nut) return;

    const goc = new Map();
    form.querySelectorAll("input[name], select[name], [data-hien]").forEach((field) => {
      if (field.type === "hidden") return;
      goc.set(field, field.value);
    });
    o.addEventListener("compositionstart", () => {
      o.dataset.composing = "1";
    });
    o.addEventListener("compositionend", () => {
      o.dataset.composing = "";
    });
    form.addEventListener("submit", (event) => {
      if (o.dataset.composing === "1") event.preventDefault();
    }, true);

    function khac() {
      for (const [field, cu] of goc) {
        if (field.value !== cu) return true;
      }
      return false;
    }

    function ve() {
      const coChu = o.value.trim().length > 0;
      const chuaGui = o.value !== (goc.get(o) || "");
      if (goi) goi.hidden = !(coChu && chuaGui);
      if (xoa) xoa.hidden = !coChu;
      nut.classList.toggle("is-chua", khac());
    }

    form.addEventListener("input", ve);
    form.addEventListener("change", ve);

    form.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      if (event.target !== o) {
        event.preventDefault();
        return;
      }
      // Enter trong lúc bộ gõ còn mở chỉ chọn dấu, không gửi form.
      if (!enterLaChot(event)) return;
      event.preventDefault();
      form.requestSubmit();
    });

    if (xoa) {
      xoa.addEventListener("click", () => {
        const url = new URL(window.location.href);
        url.searchParams.delete("q");
        url.searchParams.delete("page");
        window.location.href = url.pathname + url.search;
      });
    }

    ve();
  });
})();
