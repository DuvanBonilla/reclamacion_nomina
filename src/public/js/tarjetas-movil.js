/**
 * @fileoverview Novedades en el celular: cada tarjeta muestra lo esencial y un botón «Ver más» con el resto de datos, y un selector
 * «Ordenar por» reemplaza a los encabezados de la tabla (que no se ven). Usa el mismo orden de la tabla: simula el clic en el encabezado.
 * En pantallas grandes ambos elementos están ocultos (ver `.card-mas` y `.orden-movil` en input.css).
 */
(function () {
  const tabla = document.getElementById('tabla-nov');
  if (!tabla || !tabla.tBodies[0]) return;
  const tbody = tabla.tBodies[0];
  const ths = [...tabla.querySelectorAll('th[data-orden]')];

  /** Agrega el botón «Ver más» a las tarjetas que todavía no lo tienen (la tabla se vuelve a dibujar al filtrar u ordenar). */
  const poner = () => tbody.querySelectorAll('tr.fila').forEach((tr) => {
    const acc = tr.querySelector('td.col-acc');
    if (!acc || acc.querySelector('.card-mas')) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'card-mas'; b.setAttribute('aria-expanded', 'false'); b.textContent = 'Ver más';
    acc.appendChild(b);
  });
  tbody.addEventListener('click', (ev) => {
    const b = ev.target.closest('.card-mas'); if (!b) return;
    const abierta = b.closest('tr').classList.toggle('abierta');
    b.setAttribute('aria-expanded', String(abierta)); b.textContent = abierta ? 'Ver menos' : 'Ver más';
  });
  new MutationObserver(poner).observe(tbody, { childList: true });
  poner();

  const envoltorio = tabla.closest('.tabla-wrap') || tabla;
  const barra = document.createElement('div');
  barra.className = 'orden-movil';
  barra.innerHTML = '<label for="orden-movil-sel">Ordenar por</label><select id="orden-movil-sel"></select><button type="button" class="orden-dir"></button>';
  const sel = barra.querySelector('select'), dir = barra.querySelector('.orden-dir');
  sel.innerHTML = ths.map((th) => `<option value="${th.dataset.orden}">${th.textContent.trim()}</option>`).join('');
  envoltorio.parentNode.insertBefore(barra, envoltorio);
  /** Refleja en el selector la columna y el sentido con los que la tabla está ordenada. */
  const sincronizar = () => {
    const th = ths.find((t) => ['ascending', 'descending'].includes(t.getAttribute('aria-sort')));
    if (!th) return;
    const asc = th.getAttribute('aria-sort') === 'ascending';
    sel.value = th.dataset.orden; dir.textContent = asc ? '↑ Ascendente' : '↓ Descendente';
    dir.setAttribute('aria-label', asc ? 'Orden ascendente, tocar para invertir' : 'Orden descendente, tocar para invertir');
  };
  sel.addEventListener('change', () => { const th = ths.find((t) => t.dataset.orden === sel.value); if (th) th.click(); });
  dir.addEventListener('click', () => { const th = ths.find((t) => t.dataset.orden === sel.value); if (th) th.click(); });
  new MutationObserver(sincronizar).observe(tabla.tHead, { attributes: true, attributeFilter: ['aria-sort'], subtree: true });
  sincronizar();
})();
