/**
 * @fileoverview Vista Actividad: aplica los filtros solos (al escribir, o al elegir el tipo de evento o el rango de fechas con el calendario de Novedades, rango.js).
 * El botón de la derecha los limpia todos.
 */
(function () {
  const form = document.querySelector('form[action="' + RUTA('/actividad') + '"]');
  if (!form) return;
  let espera;
  form.addEventListener('change', () => { clearTimeout(espera); form.requestSubmit(); });
  form.usuario.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(() => form.requestSubmit(), 450); });
  document.getElementById('limpiar-filtros').addEventListener('click', () => { location.href = RUTA('/actividad'); });
})();
