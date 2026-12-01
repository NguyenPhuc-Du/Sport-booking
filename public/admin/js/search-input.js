(function () {
  function isConfirmEnter(event) {
    if (event.key !== "Enter") return false;
    if (event.isComposing || event.keyCode === 229) return false;
    return true;
  }

  document.querySelectorAll("form[data-tim-nhap]").forEach((form) => {
    const input = form.querySelector("[data-tim-o]");
    const submitBtn = form.querySelector("[data-tim-nut]");
    const clearBtn = form.querySelector("[data-tim-xoa]");
    const enterHint = form.querySelector(".gd-enter");
    if (!input || !submitBtn) return;

    const initialValues = new Map();
    form.querySelectorAll("input[name], select[name], [data-hien]").forEach((field) => {
      if (field.type === "hidden") return;
      initialValues.set(field, field.value);
    });
    input.addEventListener("compositionstart", () => {
      input.dataset.composing = "1";
    });
    input.addEventListener("compositionend", () => {
      input.dataset.composing = "";
    });
    let lastSubmit = 0;
    form.addEventListener("submit", (event) => {
      if (input.dataset.composing === "1") {
        event.preventDefault();
        return;
      }
      const now = Date.now();
      if (!hasChanges() || now - lastSubmit < 500) {
        event.preventDefault();
        return;
      }
      lastSubmit = now;
    }, true);

    function hasChanges() {
      for (const [field, oldVal] of initialValues) {
        if (field.value !== oldVal) return true;
      }
      return false;
    }

    function updateUi() {
      const hasText = input.value.trim().length > 0;
      const isUnsubmitted = input.value !== (initialValues.get(input) || "");
      if (enterHint) enterHint.hidden = !(hasText && isUnsubmitted);
      if (clearBtn) clearBtn.hidden = !hasText;
      submitBtn.classList.toggle("is-chua", hasChanges());
    }

    form.addEventListener("input", updateUi);
    form.addEventListener("change", updateUi);

    form.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      if (event.target !== input) {
        event.preventDefault();
        return;
      }
      if (!isConfirmEnter(event)) return;
      event.preventDefault();
      form.requestSubmit();
    });

    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        const url = new URL(window.location.href);
        url.searchParams.delete("q");
        url.searchParams.delete("page");
        window.location.href = url.pathname + url.search;
      });
    }

    updateUi();
  });
})();
