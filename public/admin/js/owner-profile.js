(() => {
  const input = document.getElementById("ownerAvatarInput");
  const img = document.getElementById("ownerAvatarPreview");
  if (input && img) {
    input.addEventListener("change", () => {
      const file = input.files && input.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      img.src = url;

      const headerAvatar = document.querySelector(".sz-header .sz-user img");
      if (headerAvatar) headerAvatar.src = url;
    });
  }

  function sizeProfileVenues() {
    const wrap = document.querySelector(".sz-profile-venues-wrap");
    const list = wrap ? wrap.querySelector(".sz-profile-venues") : null;
    if (!wrap || !list) return;
    const maxItems = Math.max(1, Number(wrap.dataset.maxItems) || 4);
    const items = list.querySelectorAll(".sz-profile-venue-item");
    if (items.length > maxItems) {
      const top = list.getBoundingClientRect().top;
      const lastVisibleBottom = items[maxItems - 1].getBoundingClientRect().bottom;
      wrap.style.maxHeight = Math.ceil(lastVisibleBottom - top + 4) + "px";
      wrap.classList.add("is-scrollable");
    } else {
      wrap.style.maxHeight = "";
      wrap.classList.remove("is-scrollable");
    }
  }

  sizeProfileVenues();
  window.addEventListener("resize", sizeProfileVenues);
  window.addEventListener("load", sizeProfileVenues);
})();
