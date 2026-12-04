/**
 * @fileoverview Gráficos del Inicio: barras CSS y SVG sin librerías. Todo se calcula con la lista ya filtrada.
 */
(function () {
  const H = window.Datos;
  if (!H) return;
  const e = H.escapar;
  /** Paleta de los gráficos: un color por tipo de novedad y por estado (ok=completada, wait=pendiente Costos, info=pendiente Nómina, back=rojo/alerta, muted=neutro). */
  const COL = { cambio: '#7c3aed', faltante: '#2563eb', sobrante: '#059669', cambio_valor: '#db2777', pagar_valor: '#0891b2', servicios_pagar: '#ea580c', ok: '#15803d', wait: '#d97706', info: '#0369a1', back: '#dc2626', muted: '#94a3b8' };
  const fmtDias = H.fmtDias;
  /** Número -> texto abreviado para ejes: 1.200.000 -> '1,2 M', 45.000 -> '45 mil'. */
  const corto = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(Math.round(n)));
  /** HTML del mensaje que se muestra cuando un gráfico no tiene datos. */
  const vacio = (t = 'Sin datos con estos filtros.') => `<p class="vacio-bloque">${t}</p>`;
  /** Inserta HTML en el contenedor con ese id (si existe en la página). */
  /** Tipos ocultos en la gráfica de valores y última lista pintada (para repintarla al pulsar la leyenda). */
  const ocultosValores = new Set();
  const ocultosSemanas = new Set();
  let ultimaLista = [];
  /**
   * Reemplaza el contenido de un elemento por HTML (no hace nada si el elemento no existe).
   * @param {string} id
   * @param {string} html
   */
  const poner = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };

  /**
   * Barras horizontales con etiqueta, valor y porcentaje.
   * @param {Array<{label:string, valor:number, color:string}>} items
   * @param {number} total Base del porcentaje (0 = no mostrar porcentaje).
   * @param {string} [sufijo=''] Texto tras el valor.
   * @returns {string} HTML.
   */
  function barrasH(items, total, sufijo = '') {
    const max = Math.max(1, ...items.map((i) => i.valor));
    return `<div class="barras">${items.map((i) => `<div class="barra-fila"><div class="barra-info"><span>${e(i.label)}</span><span>${i.valor}${sufijo}${total ? ` · ${Math.round((i.valor / total) * 100)}%` : ''}</span></div><div class="barra-pista"><div class="barra-relleno" style="background:${i.color};--p:${i.valor / max}"></div></div></div>`).join('')}</div>`;
  }

  /**
   * Las últimas 8 semanas ISO (la actual al final), de la más antigua a la más reciente.
   * @returns {Array<{k:string, s:number}>} k = 'año-semana' (clave), s = número de semana.
   */
  function semanas() {
    const out = [];
    for (let i = 7; i >= 0; i--) { const s = H.semanaISO(new Date(H.ahora().getTime() - i * 7 * 864e5)); out.push({ k: `${s.anio}-${s.semana}`, s: s.semana }); }
    return out;
  }
  /** Fecha ISO -> clave 'año-semana' ISO, la misma que usa semanas(). */
  const claveSemana = (fecha) => { const s = H.semanaISO(H.aFecha(fecha)); return `${s.anio}-${s.semana}`; };

  /**
   * Dona de estados: Aprobadas, Pendiente Costos (incluye devueltas, que vuelven a esperar a Costos) y Pendiente Nómina.
   * Las anuladas no se cuentan.
   * @param {object[]} lista
   * @returns {string} HTML/SVG.
   */
  function donut(lista) {
    /** Una novedad devuelta vuelve a esperar la aprobación de Costos, así que cuenta como «Pendiente Costos». */
    const items = [[['completada'], 'Aprobadas', COL.ok], [['pendiente_costos', 'devuelta'], 'Pendiente Costos', COL.wait], [['pendiente_nomina'], 'Pendiente Nómina', COL.info]]
      .map(([ks, l, c]) => ({ l, c, v: lista.filter((n) => ks.includes(n.estado)).length }));
    const total = items.reduce((s, i) => s + i.v, 0);
    if (!total) return vacio();
    const R = 38, C = 2 * Math.PI * R; let acum = 0;
    const arcos = items.filter((i) => i.v).map((i) => { const largo = (i.v / total) * C, a = `<circle class="arco" cx="50" cy="50" r="${R}" fill="none" stroke="${i.c}" stroke-width="14" stroke-dasharray="${largo} ${C - largo}" stroke-dashoffset="${-acum}" transform="rotate(-90 50 50)"><title>${i.l}: ${i.v}</title></circle>`; acum += largo; return a; }).join('');
    return `<div class="donut-caja"><svg viewBox="0 0 100 100" class="donut" role="img" aria-label="Distribución por estado"><circle cx="50" cy="50" r="${R}" fill="none" stroke="#f1f5f9" stroke-width="14"/>${arcos}<text x="50" y="49" text-anchor="middle" class="donut-n">${total}</text><text x="50" y="61" text-anchor="middle" class="donut-t">novedades</text></svg>
      <ul class="donut-leyenda">${items.map((i) => `<li><i style="background:${i.c}"></i><span>${i.l}</span><b>${i.v}</b><em class="donut-pct">${total ? Math.round((i.v / total) * 100) : 0}%</em></li>`).join('')}</ul></div>`;
  }

  /**
   * Líneas de valor total por semana (últimas 8) de los tipos que manejan dinero: saldo faltante, saldo sobrante, pagar valor y servicios a pagar,
   * con ejes en pesos abreviados. «Cambiar valor» no se suma porque guarda tarifas, no montos a pagar.
   * @param {object[]} lista
   * @returns {string} HTML/SVG, o aviso si no hay valores.
   */
  function lineaValores(lista) {
    ultimaLista = lista;
    const ws = semanas(), tiposVal = ['faltante', 'sobrante', 'pagar_valor', 'servicios_pagar'], val = Object.fromEntries(tiposVal.map((t) => [t, {}]));
    ws.forEach((w) => tiposVal.forEach((t) => { val[t][w.k] = 0; }));
    lista.forEach((n) => { const k = claveSemana(n.fechaNovedad); n.grupos.forEach((g) => { if (val[g.tipo] && k in val[g.tipo]) val[g.tipo][k] += g.detalles.reduce((s, d) => s + (Number(d.valor) || 0), 0); }); });
    // La leyenda sirve de filtro: cada tipo se puede ocultar o mostrar, y el eje se ajusta a los que quedan visibles.
    const visibles = tiposVal.filter((t) => !ocultosValores.has(t));
    const leyenda = `<div class="leyenda leyenda--filtro" role="group" aria-label="Tipos de novedad en la gráfica">${tiposVal.map((t) => `<button type="button" class="ley-btn" data-serie="${t}" aria-pressed="${!ocultosValores.has(t)}" title="${ocultosValores.has(t) ? 'Mostrar' : 'Ocultar'} ${H.TIPOS[t]}"><i style="background:${COL[t]}"></i>${H.TIPOS[t]}</button>`).join('')}</div>`;
    const max = Math.max(1, ...ws.flatMap((w) => visibles.map((t) => val[t][w.k])));
    if (max <= 1) return `${leyenda}${vacio(visibles.length ? 'No hay valores de estos tipos en estas semanas.' : 'Activa al menos un tipo en la leyenda.')}`;
    const W = 640, Hh = 210, L = 46, Rr = 14, T = 14, B = 26, x = (i) => L + (i * (W - L - Rr)) / (ws.length - 1), y = (v) => T + (1 - v / max) * (Hh - T - B);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - Rr}" y1="${y(max * f)}" y2="${y(max * f)}" class="grid"/><text x="${L - 8}" y="${y(max * f) + 4}" text-anchor="end" class="eje">${corto(max * f)}</text>`).join('');
    const serie = (t, c) => { const pts = ws.map((w, i) => `${x(i).toFixed(1)},${y(val[t][w.k]).toFixed(1)}`); return `<polyline class="linea-g" pathLength="1" points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${ws.map((w, i) => `<circle class="punto-g" cx="${x(i).toFixed(1)}" cy="${y(val[t][w.k]).toFixed(1)}" r="3.5" fill="#fff" stroke="${c}" stroke-width="2"><title>${H.TIPOS[t]} · S${w.s}: ${H.fmtCOP(val[t][w.k])}</title></circle>`).join('')}`; };
    return `${leyenda}
      <svg viewBox="0 0 ${W} ${Hh}" class="linea-svg" role="img" aria-label="Valor de saldos por semana">${grid}${ws.map((w, i) => `<text x="${x(i)}" y="${Hh - 6}" text-anchor="middle" class="eje">S${w.s}</text>`).join('')}${visibles.map((t) => serie(t, COL[t])).join('')}</svg>`;
  }

  /**
   * Líneas: grupos registrados por semana (fecha de la novedad), una línea por tipo. Igual que la de valores: la leyenda oculta o muestra
   * cada tipo y el eje se ajusta a los visibles. Cuenta grupos, no novedades.
   * @param {object[]} lista Novedades filtradas.
   * @returns {string} HTML/SVG.
   */
  function lineaSemanas(lista) {
    ultimaLista = lista;
    const ws = semanas(), tipos = Object.keys(H.TIPOS), cuenta = Object.fromEntries(tipos.map((t) => [t, Object.fromEntries(ws.map((w) => [w.k, 0]))]));
    lista.forEach((n) => { const k = claveSemana(n.fechaNovedad); n.grupos.forEach((g) => { if (cuenta[g.tipo] && k in cuenta[g.tipo]) cuenta[g.tipo][k]++; }); });
    const visibles = tipos.filter((t) => !ocultosSemanas.has(t));
    const leyenda = `<div class="leyenda leyenda--filtro" role="group" aria-label="Tipos de novedad en la gráfica">${tipos.map((t) => `<button type="button" class="ley-btn" data-serie="${t}" aria-pressed="${!ocultosSemanas.has(t)}" title="${ocultosSemanas.has(t) ? 'Mostrar' : 'Ocultar'} ${H.TIPOS[t]}"><i style="background:${COL[t]}"></i>${H.TIPOS[t]}</button>`).join('')}</div>`;
    const real = Math.max(0, ...ws.flatMap((w) => visibles.map((t) => cuenta[t][w.k])));
    if (!real) return `${leyenda}${vacio(visibles.length ? 'No hay grupos de estos tipos en estas semanas.' : 'Activa al menos un tipo en la leyenda.')}`;
    const max = Math.ceil(real / 4) * 4; // el eje sube de 4 en 4 para que las marcas sean números enteros
    const W = 640, Hh = 210, L = 46, Rr = 14, T = 14, B = 26, x = (i) => L + (i * (W - L - Rr)) / (ws.length - 1), y = (v) => T + (1 - v / max) * (Hh - T - B);
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${L}" x2="${W - Rr}" y1="${y(max * f)}" y2="${y(max * f)}" class="grid"/><text x="${L - 8}" y="${y(max * f) + 4}" text-anchor="end" class="eje">${max * f}</text>`).join('');
    const serie = (t, c) => { const pts = ws.map((w, i) => `${x(i).toFixed(1)},${y(cuenta[t][w.k]).toFixed(1)}`); return `<polyline class="linea-g" pathLength="1" points="${pts.join(' ')}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${ws.map((w, i) => `<circle class="punto-g" cx="${x(i).toFixed(1)}" cy="${y(cuenta[t][w.k]).toFixed(1)}" r="3.5" fill="#fff" stroke="${c}" stroke-width="2"><title>${H.TIPOS[t]} · S${w.s}: ${cuenta[t][w.k]} ${cuenta[t][w.k] === 1 ? 'grupo' : 'grupos'}</title></circle>`).join('')}`; };
    return `${leyenda}
      <svg viewBox="0 0 ${W} ${Hh}" class="linea-svg" role="img" aria-label="Evolución semanal por tipo">${grid}${ws.map((w, i) => `<text x="${x(i)}" y="${Hh - 6}" text-anchor="middle" class="eje">S${w.s}</text>`).join('')}${visibles.map((t) => serie(t, COL[t])).join('')}</svg>`;
  }

  /**
   * Columnas con el tiempo promedio de aprobación (registro -> aprobación de Nómina) de las novedades completadas, por semana de cierre.
   * @param {object[]} lista
   * @returns {string} HTML.
   */
  function tiempos(lista) {
    const ws = semanas(), g = Object.fromEntries(ws.map((w) => [w.k, []]));
    lista.filter((n) => n.estado === 'completada' && n.fechaCompletada).forEach((n) => { const k = claveSemana(n.fechaCompletada); if (g[k]) g[k].push(H.dias(n.fechaRegistro, new Date(n.fechaCompletada))); });
    const prom = ws.map((w) => (g[w.k].length ? g[w.k].reduce((a, b) => a + b, 0) / g[w.k].length : null));
    if (prom.every((p) => p === null)) return vacio('Aún no hay novedades aprobadas.');
    const vals = prom.filter((p) => p !== null), max = Math.max(...vals), todos = ws.flatMap((w) => g[w.k]);
    const media = todos.reduce((a, b) => a + b, 0) / todos.length;
    const cols = ws.map((w, i) => `<div class="col"><div class="col-pista"><span class="col-valor${prom[i] === null ? ' col-valor--vacio' : ''}">${prom[i] === null ? '—' : fmtDias(prom[i])}</span><div class="col-barra ${prom[i] === null ? 'vacia' : ''}" style="--p:${prom[i] === null ? 0 : prom[i] / max};${prom[i] === null ? '' : 'background:linear-gradient(180deg,#a78bfa,#7c3aed)'}" title="Semana ${w.s}: ${prom[i] === null ? 'sin completadas' : fmtDias(prom[i])}"></div></div><span class="col-etq">S${w.s}</span></div>`).join('');
    return `<div class="tiempos"><div class="tiempos-resumen"><div><small>Promedio general</small><strong>${fmtDias(media)}</strong></div><div><small>Aprobadas</small><strong>${todos.length}</strong></div><div><small>Más lenta</small><strong>${fmtDias(max)}</strong></div></div><div class="columnas columnas--llena">${cols}</div></div>`;
  }

  /**
   * Cuenta ocurrencias y las ordena de mayor a menor.
   * @param {object[]} lista Novedades.
   * @param {Function} f Devuelve las claves a contar de cada novedad.
   * @returns {Array<Array>}
   */
  const contar = (lista, f) => { const m = new Map(); lista.forEach((n) => f(n).forEach((k) => m.set(k, (m.get(k) || 0) + 1))); return [...m].sort((a, b) => b[1] - a[1]); };

  /**
   * Dibuja todos los gráficos del Inicio (tipos, semanas, estado, zona, antigüedad de pendientes, valores, tiempos,
   * top 5 de coordinadores y servicios) en sus contenedores #g-*.
   * @param {object[]} lista Novedades ya filtradas.
   */
  function pintar(lista) {
    const total = lista.length;
    poner('g-tipos', total ? barrasH(Object.keys(H.TIPOS).map((t) => ({ label: H.TIPOS[t], valor: lista.filter((n) => n.tipos.includes(t)).length, color: COL[t] })), total) : vacio());
    poner('g-semanas', lineaSemanas(lista));
    poner('g-estado', donut(lista));
    poner('g-zona', total ? barrasH(contar(lista, (n) => [n.subzona]).map(([l, v]) => ({ label: l, valor: v, color: '#2563eb' })), total) : vacio());
    const pend = lista.filter((n) => H.etapa(n)), b = [['0 a 2 días', 0, 2.99], ['3 a 5 días', 3, 5.99], ['6 días o más', 6, Infinity]];
    poner('g-antig', pend.length ? barrasH(b.map(([l, a, z], i) => ({ label: l, valor: pend.filter((n) => { const d = H.dias(n.fechaRegistro); return d >= a && d <= z; }).length, color: [COL.ok, COL.wait, COL.back][i] })), pend.length) : vacio('No hay pendientes.'));
    poner('g-valores', lineaValores(lista));
    poner('g-tiempos', tiempos(lista));
    poner('g-coord', total ? barrasH(contar(lista, (n) => [n.coordinador]).slice(0, 5).map(([l, v]) => ({ label: l, valor: v, color: '#7c3aed' })), total) : vacio());
    poner('g-servicios', total ? barrasH(contar(lista, (n) => n.servicios).slice(0, 5).map(([l, v]) => ({ label: `${l} · ${H.nombreServicio(l)}`, valor: v, color: '#0891b2' })), 0) : vacio());
  }
  // Leyenda de la gráfica de valores: pulsar un tipo lo oculta o lo muestra (siempre queda al menos uno visible).
  document.addEventListener('click', (ev) => {
    const bs = ev.target.closest('#g-semanas .ley-btn');
    if (bs) { const t = bs.dataset.serie; if (ocultosSemanas.has(t)) ocultosSemanas.delete(t); else if (ocultosSemanas.size < Object.keys(H.TIPOS).length - 1) ocultosSemanas.add(t); poner('g-semanas', lineaSemanas(ultimaLista)); return; }
    const b = ev.target.closest('#g-valores .ley-btn'); if (!b) return;
    const t = b.dataset.serie;
    if (ocultosValores.has(t)) ocultosValores.delete(t); else if (ocultosValores.size < 3) ocultosValores.add(t);
    poner('g-valores', lineaValores(ultimaLista));
  });
  /** API pública: Graficos.pintar(lista). */
  window.Graficos = { pintar };
})();
