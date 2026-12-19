// Tema Noche (por defecto) o Día. Se carga sin defer en <head> para fijar el tema antes de pintar.
// Archivo propio: la CSP no permite scripts inline.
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
