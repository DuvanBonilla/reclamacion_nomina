/**
 * @fileoverview Pantalla de Inicio: indicadores, gráficos y tabla de pendientes según los filtros.
 */
(function () {
  if (!window.Datos || !document.getElementById('tabla-pendientes')) return;
  const H = window.Datos, { escapar: e, icon } = H;

  const fmtDias = H.fmtDias;

  /**
   * Rellena las seis tarjetas de indicadores [data-kpi]: total, pendientes de Costos, pendientes de Nómina, completadas,
   * tiempo promedio de aprobación y antigüedad de la pendiente más vieja ('Sin datos' si no aplica).
   * @param {object[]} lista Novedades ya filtradas.
   */
  function pintarKpis(lista) {
    const k = H.kpis(lista);
    /** Escribe valor y nota de una tarjeta; marca la clase 'sin-datos' cuando el valor es 'Sin datos'. */
    const set = (clave, valor, nota = '') => {
      const el = document.querySelector(`[data-kpi="${clave}"]`);
      const v = el.querySelector('[data-valor]');
      v.textContent = valor; v.classList.toggle('sin-datos', valor === 'Sin datos');
      el.querySelector('[data-nota]').textContent = nota;
    };
    set('total', k.total, 'Una por identificador');
    set('pend-costos', k.pendCostos, 'Esperan la primera aprobación');
    set('pend-nomina', k.pendNomina, 'Ya aprobadas por Costos');
    set('completadas', k.completadas, 'Con ambas aprobaciones');
    set('tiempo', k.promedio === null ? 'Sin datos' : fmtDias(k.promedio), k.promedio === null ? 'Aún no hay aprobadas' : 'Registro a aprobación final');
    set('antiguo', k.masAntiguo === null ? 'Sin datos' : fmtDias(k.masAntiguo), k.masAntiguo === null ? 'No hay pendientes' : 'Desde el registro');
  }

  /**
   * Dibuja la tabla de novedades pendientes (etapa de Costos o Nómina), la más antigua primero, con su antigüedad
   * (resaltada si son 7 días o más) y el botón «Ver detalle».
   * @param {object[]} lista Novedades ya filtradas.
   */
  /** Cuántas pendientes se muestran (0 = todas); se recuerda en este navegador. */
  let tam = 10;
  try { const g = Number(localStorage.getItem('nomina_pend_tam')); if ([0, 5, 10, 25, 50].includes(g) && localStorage.getItem('nomina_pend_tam') !== null) tam = g; } catch (_) { /* ignorado */ }
  const selTam = document.getElementById('pend-tam');
  selTam.value = String(tam);
  /** Página actual de la tabla de pendientes (solo hay más de una si hay más pendientes que las elegidas en «Mostrar»). */
  let pagP = 1;
  selTam.addEventListener('change', () => { tam = Number(selTam.value); pagP = 1; try { localStorage.setItem('nomina_pend_tam', String(tam)); } catch (_) { /* ignorado */ } pintar(); });
  /**
   * Dibuja la tabla paginada de pendientes de la persona, de la más antigua a la más reciente.
   * @param {Array<object>} lista Novedades ya filtradas.
   */
  function pintarTabla(lista) {
    const pend = lista.filter((n) => H.etapa(n)).sort((a, b) => a.fechaRegistro.localeCompare(b.fechaRegistro));
    const paginas = tam ? Math.max(1, Math.ceil(pend.length / tam)) : 1;
    pagP = Math.min(pagP, paginas);
    const vista = tam ? pend.slice((pagP - 1) * tam, pagP * tam) : pend;
    document.getElementById('pend-meta').textContent = `${vista.length < pend.length ? `Mostrando ${(pagP - 1) * tam + 1} - ${(pagP - 1) * tam + vista.length} de ${pend.length} pendientes` : `${pend.length} pendiente${pend.length === 1 ? '' : 's'}`}, la más antigua primero`;
    document.getElementById('tabla-pendientes').innerHTML = pend.length
      ? vista.map((n) => {
          const d = H.dias(n.fechaRegistro);
          return `<tr class="fila"><td>${H.fmtFecha(n.fechaNovedad)}<small>#${n.id} · ${n.tipos.map((t) => H.TIPOS[t]).join(' + ')}</small></td><td>${e(n.coordinador)}<small>${e(n.zona)}</small></td><td>${n.servicios.map(e).join(', ')}</td><td>${H.pill(n.estado)}</td><td class="antig ${d >= 7 ? 'antig--alta' : ''}">${fmtDias(d)}</td><td class="col-acc"><button class="btn-acc" type="button" data-ver="${n.id}">${icon('eye')}<span>Ver detalle</span></button></td></tr>`;
        }).join('')
      : '<tr class="fila-vacia"><td colspan="6">No hay novedades pendientes registradas.</td></tr>';
    // Paginador (mismo estilo que el de Novedades): solo se muestra si hay más de una página.
    const pag = document.getElementById('pend-pag');
    pag.hidden = paginas < 2;
    if (paginas > 1) {
      const nums = []; for (let q = 1; q <= paginas; q++) if (q <= 3 || q === paginas || Math.abs(q - pagP) <= 1) nums.push(q);
      let html = `<button type="button" data-pp="${pagP - 1}" ${pagP === 1 ? 'disabled' : ''} aria-label="Anterior">${icon('chevron', 'rev')}</button>`, prev = 0;
      nums.forEach((q) => { if (q - prev > 1) html += '<span class="pager-gap">…</span>'; html += `<button type="button" data-pp="${q}" class="${q === pagP ? 'activa' : ''}" ${q === pagP ? 'aria-current="page"' : ''}>${q}</button>`; prev = q; });
      html += `<button type="button" data-pp="${pagP + 1}" ${pagP === paginas ? 'disabled' : ''} aria-label="Siguiente">${icon('chevron')}</button>`;
      document.getElementById('pend-pager').innerHTML = html;
    }
  }

  /** Repinta tarjetas, gráficos y tabla con las novedades que cumplen los filtros actuales de Inicio. */
  function pintar() {
    const lista = H.filtrar({});
    pintarKpis(lista); Graficos.pintar(lista); pintarTabla(lista);
  }

  document.getElementById('pend-pager').addEventListener('click', (ev) => { const b = ev.target.closest('[data-pp]'); if (b && !b.disabled) { pagP = Number(b.dataset.pp); pintar(); } });
  document.getElementById('tabla-pendientes').addEventListener('click', (ev) => { const b = ev.target.closest('[data-ver]'); if (b) Detalle.abrir(Number(b.dataset.ver)); });
  H.alCambiar(pintar);
  pintar();
})();
