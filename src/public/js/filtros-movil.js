/**
 * @fileoverview Novedades en el celular: el botón «Filtros» despliega o pliega el panel de filtros y muestra cuántos hay aplicados.
 * En pantallas grandes el botón no se ve y el panel siempre está abierto (ver las reglas de `.filtros-toggle` en input.css).
 */
(function () {
  const form = document.getElementById('filtros-nov');
  const btn = form && form.querySelector('.filtros-toggle');
  if (!btn) return;
  const n = btn.querySelector('.filtros-n');
  /** Cuenta los filtros con valor (el buscador y el estado no cuentan: el buscador siempre se ve y el estado se elige en los indicadores). */
  const contar = () => {
    const v = (c) => (form.elements[c] && form.elements[c].value ? 1 : 0);
    const total = (form.desde && (form.desde.value || form.hasta.value) ? 1 : 0) + v('semana') + v('subzona') + v('tipo') + v('coordinador');
    n.textContent = String(total); n.hidden = !total;
  };
  btn.addEventListener('click', () => {
    const abierto = form.classList.toggle('abierto');
    btn.setAttribute('aria-expanded', String(abierto));
  });
  form.addEventListener('change', contar);
  const limpiar = document.getElementById('limpiar-filtros');
  if (limpiar) limpiar.addEventListener('click', () => setTimeout(contar, 50));
  // Los selectores se llenan después de cargar la página: se recuenta un poco más tarde.
  contar(); setTimeout(contar, 400); setTimeout(contar, 1500);
})();
