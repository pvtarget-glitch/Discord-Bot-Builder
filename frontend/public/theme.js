(() => {
  try {
    document.documentElement.lang =
      localStorage.getItem("builder.ui.language") === "en" ? "en" : "ru";
    const mode = localStorage.getItem("builder.theme") || "system";
    document.documentElement.dataset.theme =
      mode === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : mode;
  } catch {}
})();
