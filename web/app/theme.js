// Runs before the first paint, so a chosen theme never flashes the other one.
(function () {
  function apply(value) {
    document.querySelector('meta[name="color-scheme"]').content =
      value === "light" || value === "dark" ? value : "light dark";
  }
  try {
    apply(localStorage.getItem("color-scheme"));
  } catch {
    apply(null);
  }
  addEventListener("storage", (e) => {
    if (e.key === "color-scheme") apply(e.newValue);
  });
})();
