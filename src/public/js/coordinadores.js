/**
 * @fileoverview Vista de Coordinadores: lista independiente de las cuentas; agregar un nombre y activar o desactivar.
 */
(function () {
  const formCoord = document.getElementById('form-coord');
  if (!formCoord) return;
  const H = window.Datos;
  const enviar = H.enviarJSON, avisoYRecargar = H.avisoYRecargar;
  formCoord.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try { await enviar('/api/coordinadores', 'POST', { nombre: formCoord.elements.nombre.value }); avisoYRecargar('Coordinador agregado.'); } catch (err) { UI.aviso(err.message, 'error', 4000); }
  });
  document.querySelector('.lista-coord').addEventListener('click', async (ev) => {
    const li = ev.target.closest('li[data-id]'); if (!li || !ev.target.closest('[data-alternar-coord]')) return;
    try { const activo = li.dataset.activo !== 'true'; await enviar(`/api/coordinadores/${li.dataset.id}`, 'PUT', { activo }); avisoYRecargar(activo ? 'Coordinador activado.' : 'Coordinador desactivado.'); } catch (err) { UI.aviso(err.message, 'error', 4000); }
  });
})();
