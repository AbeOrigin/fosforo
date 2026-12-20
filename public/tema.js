// Night theme (default) or day. Loaded without defer in <head> to set the theme before first paint.
// Separate file: the CSP does not allow inline scripts.
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem("tema"); } catch (e) {}
  if (saved === "dia") root.dataset.theme = "dia";

  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("tema");
    if (!btn) return;
    var paint = function () {
      var dia = root.dataset.theme === "dia";
      btn.textContent = dia ? btn.dataset.toNoche : btn.dataset.toDia;
      btn.setAttribute("aria-pressed", String(dia));
    };
    btn.hidden = false;
    paint();
    btn.addEventListener("click", function () {
      var dia = root.dataset.theme !== "dia";
      if (dia) root.dataset.theme = "dia"; else delete root.dataset.theme;
      try { localStorage.setItem("tema", dia ? "dia" : "noche"); } catch (e) {}
      paint();
    });
  });
})();
