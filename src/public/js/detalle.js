/**
 * @fileoverview Modal de detalle de una novedad: resumen, detalle, aprobaciones, historial y acciones.
 */
(function () {
  const dlg = document.getElementById('modal-detalle');
  if (!dlg) return;
  const H = window.Datos, { escapar: e, icon } = H;
  /** cuerpo = contenido desplazable del modal; pie = botones de acción según permisos y estado. */
  const cuerpo = document.getElementById('det-cuerpo'), pie = document.getElementById('det-acciones');
  /** Novedad abierta en el modal (objeto de Datos.novedades). */
  let actual = null;
  /** Si viene de la vista «Por trabajador»: { grupo, cod } del trabajador cuyo resumen se muestra primero (null = detalle completo). */
  let enfoque = null;

  /**
   * Tarjeta de una etapa de aprobación.
   * @param {object} n Novedad.
   * @param {'Costos'|'Nómina'} area
   * @returns {string} HTML con estado Aprobada, Pendiente, Devuelta o En espera.
   */
  const paso = (n, area) => {
    const est = H.aprobacion(n, area);
    const info = { ok: ['ok', 'Aprobada', 'check'], wait: ['wait', 'Pendiente', 'clock'], back: ['back', 'Devuelta', 'undo'], lock: ['', 'En espera', 'lock'] }[est];
    const hechas = area === 'Costos' ? n.avance.costos : n.avance.nomina;
    const cuenta = n.avance.total && hechas && est !== 'ok' ? ` · ${hechas} de ${n.avance.total}` : '';
    return `<div class="paso-tarjeta ${info[0] ? 'paso-tarjeta--' + info[0] : ''}"><span class="icono">${icon(info[2])}</span><div><strong>${area}</strong><small>${info[1]}${cuenta}</small></div></div>`;
  };

  /** Estado de aprobación de una unidad (trabajador o grupo sin trabajadores): [clase, texto]. */
  const estadoUnidad = (x) => (x.an ? ['ok', 'Aprobada'] : x.ac ? ['info', 'Pend. Nómina'] : ['wait', 'Pend. Costos']);
  const ETAPA = { costos: 'Costos', nomina: 'Nómina' };
  /**
   * Botones de aprobar y devolver para unos datos de alcance. `attrs` = atributos data-* que dicen qué se aprueba (alcance, grupo, trabajador).
   * @param {'costos'|'nomina'} et Etapa en la que el usuario puede actuar.
   * @param {string} attrs
   * @param {string} que Texto para etiquetas, p. ej. «a Ana» o «el grupo 2».
   * @param {boolean} [texto] true = botones con texto (para grupos); false = solo icono (para filas).
   */
  const botonesAprobar = (et, attrs, que, texto) => { const q = e(que), c = `data-ap data-et="${et}" data-que="${q}" ${attrs}`; return `<button type="button" class="ap-b ap-b--ok${texto ? ' ap-b--txt' : ''}" ${c} data-op="aprobar" title="Aprobar ${q} (${ETAPA[et]})" aria-label="Aprobar ${q} (${ETAPA[et]})">${icon('check')}${texto ? `<span>Aprobar ${q} · ${ETAPA[et]}</span>` : ''}</button><button type="button" class="ap-b ap-b--dev${texto ? ' ap-b--txt' : ''}" ${c} data-op="devolver" title="Devolver ${q} (${ETAPA[et]})" aria-label="Devolver ${q} (${ETAPA[et]})">${icon('undo')}${texto ? '<span>Devolver</span>' : ''}</button>`; };
  /** Celda de aprobación de un trabajador: su estado y, si el usuario puede actuar en su etapa, los botones aprobar y devolver. */
  function celdaAprob(n, g, d) {
    const [cl, txt] = estadoUnidad(d), et = H.etapaUnidad(n, d);
    return `<td class="col-ap" data-lbl="Aprobación"><div class="ap-celda"><span class="pill-ap pill-ap--${cl}">${txt}</span>${et ? `<span class="ap-bs">${botonesAprobar(et, `data-alc="filas" data-g="${g.numero}" data-t="${d.t}" data-id="${d.id}"`, `a ${d.trabajador}`, false)}</span>` : ''}</div></td>`;
  }
  /** Avance del grupo («Costos 2/3 · Nómina 0/3») con barra, y botones para aprobar o devolver todo lo pendiente del grupo. */
  function avanceGrupo(n, g) {
    const u = H.unidadesDe(n).filter((x) => x.g === g), total = u.length;
    if (!total) return '';
    const ac = u.filter((x) => x.x.ac).length, an = u.filter((x) => x.x.an).length;
    const botones = H.etapasDe(n, u).map((et) => botonesAprobar(et, `data-alc="grupo" data-g="${g.numero}"`, `grupo ${g.numero}`, true)).join('');
    return `<div class="grupo-avance"><div class="avance-barras"><span class="avance-fila">Costos <b>${ac}/${total}</b><i class="barra"><i style="width:${Math.round(ac * 100 / total)}%"></i></i></span>
      <span class="avance-fila">Nómina <b>${an}/${total}</b><i class="barra barra--nom"><i style="width:${Math.round(an * 100 / total)}%"></i></i></span></div>${botones ? `<div class="avance-acc">${botones}</div>` : ''}</div>`;
  }

  /** Tarjeta de etapa para el movimiento (o movimientos) del resumen individual: aprobado o pendiente según su propia aprobación. */
  const pasoFila = (filas, area) => {
    const ok = filas.every((d) => (area === 'Costos' ? d.ac : d.an)), espera = area === 'Nómina' && !ok && !filas.some((d) => d.ac);
    const info = ok ? ['ok', 'Aprobada', 'check'] : espera ? ['', 'En espera', 'lock'] : ['wait', 'Pendiente', 'clock'];
    return `<div class="paso-tarjeta ${info[0] ? 'paso-tarjeta--' + info[0] : ''}"><span class="icono">${icon(info[2])}</span><div><strong>${area}</strong><small>${info[1]}</small></div></div>`;
  };
  /** 'código · nombre' del servicio; solo el código si el catálogo no lo conoce. */
  const nombreServ = (id) => { const nm = H.nombreServicio(id); return nm ? `${id} · ${nm}` : id; };
  /**
   * Tabla de personal de un grupo. Cambio de personal: movimiento (Sale/Entra), servicio y trabajador.
   * Demás tipos: servicio, trabajador, unidad, cantidad, valor y comentario, con fila de total.
   * @param {object} g Grupo (tipo, detalles).
   * @returns {string} HTML.
   */
  /**
   * Orden de las filas de un cambio de personal: primero quienes entran sin ligar, luego cada grupo de ligados junto (entran y, debajo, sale) y al final quienes salen sin ligar.
   * @param {object[]} detalles Detalles del grupo. @returns {{d:object, bloque:boolean, ultima:boolean}[]} Cada fila con si va en un bloque de ligados y si es la última del bloque.
   */
  function ordenCambio(detalles) {
    const sin = (sentido) => detalles.filter((d) => d.vinculo === undefined && d.sentido === sentido).map((d) => ({ d, bloque: false, ultima: true }));
    const bloques = [...new Set(detalles.filter((d) => d.vinculo !== undefined).map((d) => d.vinculo))]
      .map((vinculo) => detalles.filter((d) => d.vinculo === vinculo).sort((a, b) => (a.sentido === b.sentido ? 0 : a.sentido === 'entra' ? -1 : 1)))
      .flatMap((b) => b.map((d, i) => ({ d, bloque: true, ultima: i === b.length - 1 })));
    return [...sin('entra'), ...bloques, ...sin('sale')];
  }
  function tablaGrupo(g, n) {
    if (g.tipo === 'cambio') {
      // Columna de valor solo si el grupo tiene trabajadores ligados: al que sale se le resta (−) y al que entra se le suma (+).
      const conValor = g.detalles.some((d) => d.vinculo !== undefined);
      const celdaValor = (d) => (conValor ? `<td data-lbl="Valor">${d.vinculo === undefined ? '—' : `${d.sentido === 'sale' ? '−' : '+'}${H.fmtCOP(d.valor)}`}</td>` : '');
      return `<div class="tabla-wrap tabla-wrap--mini"><table class="tabla"><thead><tr><th>Movimiento</th><th>Servicio</th><th>Trabajador</th>${conValor ? '<th>Valor</th>' : ''}<th>Comentario</th><th>Aprobación</th></tr></thead><tbody>${
        ordenCambio(g.detalles).map(({ d, bloque, ultima }) => `<tr><td data-lbl="Movimiento"><span class="pill-mov pill-mov--${d.sentido}">${d.sentido === 'sale' ? 'Sale' : 'Entra'}</span></td><td data-lbl="Servicio">${e(d.servicio)}</td><td data-lbl="Trabajador">${e(d.trabajador)} <small>${e(d.cod)}</small></td>${celdaValor(d)}<td data-lbl="Comentario">${e(d.comentario) || '—'}</td>${celdaAprob(n, g, d)}</tr>`
          // Los trabajadores ligados se ven juntos, como una sola casilla: sin línea entre ellos y con un fondo suave.
          .replace(/<td\b/g, `<td style="${bloque ? 'background:#f8fafc;' : ''}${bloque && !ultima ? 'border-bottom:0;' : ''}"`)).join('')}</tbody></table></div>`;
    }
    const total = g.detalles.reduce((s, d) => s + (Number(d.valor) || 0), 0);
    const sinCant = false, porServ = g.tipo === 'servicios_pagar';
    return `<div class="tabla-wrap tabla-wrap--mini"><table class="tabla"><thead><tr><th>Servicio</th><th>Trabajador</th>${sinCant ? '' : '<th>Unidad de pago</th><th>Cantidad</th>'}<th>${H.ETQ[g.tipo].valor}</th><th>Comentario</th><th>Aprobación</th></tr></thead><tbody>${
      g.detalles.map((d) => `<tr><td data-lbl="Servicio">${porServ ? e(nombreServ(d.servicio)) : e(d.servicio)}</td><td data-lbl="Trabajador">${e(d.trabajador)} <small>${e(d.cod)}</small></td>${sinCant ? '' : `<td data-lbl="Unidad">${d.unidad === 'No aplica' ? '—' : e(d.unidad)}</td><td data-lbl="Cantidad">${H.fmtCant(d.cantidad)}</td>`}<td data-lbl="${H.ETQ[g.tipo].valor}">${H.fmtCOP(d.valor)}</td><td data-lbl="Comentario">${e(d.comentario) || '—'}</td>${celdaAprob(n, g, d)}</tr>`).join('')}
      <tr class="fila-total"><td colspan="${sinCant ? 2 : 4}" class="col-acc"><b>Total</b></td><td><b>${H.fmtCOP(total)}</b></td><td></td><td></td></tr></tbody></table></div>`;
  }
  /** Enlaces a los adjuntos del grupo (vacío si no tiene); abren en otra pestaña. */
  const adjuntosGrupo = (g) => (g.archivos && g.archivos.length
    ? `<span class="grupo-adj-det">${g.archivos.map((a) => `<a class="enlace-adj" href="${RUTA('/adjuntos/')}${a.id}" target="_blank" rel="noopener">${icon('paperclip')} ${e(a.nombre)}</a>`).join('')}</span>` : '');
  /**
   * Cada grupo se muestra con su tipo, sus servicios y su personal.
   * Una sección por grupo con su título (número y tipo), sus servicios, su tabla de personal y sus adjuntos.
   */
  const gruposHTML = (n) => n.grupos.map((g) => `<section class="grupo-det"><div class="grupo-cab"><div class="grupo-cab-txt"><h3 class="seccion-titulo">${icon('users')} Grupo ${g.numero} · ${H.TIPOS[g.tipo]}</h3>
      <p class="grupo-serv">${g.servicios.map((id) => e(nombreServ(id))).join(' · ')}</p></div>${adjuntosGrupo(g)}</div>${avanceGrupo(n, g)}${g.detalles.length ? tablaGrupo(g, n) : `<p class="grupo-sin">Este grupo no tiene trabajadores: se aprueba completo${g.archivos.length ? ' con sus adjuntos' : ''}.</p>`}${g.observacion ? `<p class="grupo-obs-det"><b>Observación:</b> ${e(g.observacion)}</p>` : ''}</section>`).join('');

  /**
   * Historial de la novedad como línea de tiempo (más reciente primero); el punto se colorea según la acción.
   * @param {object} n
   * @returns {string} HTML.
   */
  function lineaTiempo(n) {
    const clase = (a) => (a.startsWith('Aprobada') ? 'ok' : a.startsWith('Devuelta') ? 'back' : a === 'Anulada' ? 'muted' : '');
    return `<ol class="linea">${[...n.historial].reverse().map((h) => `<li><span class="punto ${clase(h.accion) ? 'punto--' + clase(h.accion) : ''}"></span><div><strong>${e(h.accion)}</strong><small>${e(h.usuario)} · ${H.fmtFechaHora(h.fecha)}</small>${h.obs ? `<p>${e(h.obs)}</p>` : ''}</div></li>`).join('')}</ol>`;
  }


  /**
   * Resumen de un solo trabajador dentro de una novedad (vista «Por trabajador»): sus movimientos en ese grupo, comentario,
   * observación y adjuntos del grupo, y el contexto básico de la novedad. Incluye el botón para ver la novedad completa.
   * @param {object} n Novedad.
   * @param {{grupo:number,cod:string}} f Trabajador a mostrar.
   * @returns {string} HTML ('' si no se encuentra).
   */
  function resumenTrabajador(n, f) {
    const g = n.grupos.find((x) => x.numero === f.grupo);
    // Solo el movimiento que se quiere inspeccionar: el del trabajador en ese servicio (si el trabajador tiene varios en el grupo).
    const filas = g ? g.detalles.filter((d) => d.cod === f.cod && (!f.servicio || (d.servicio || '') === f.servicio)) : [];
    if (!filas.length) return '';
    const saldo = g.tipo !== 'cambio';
    const total = saldo ? filas.reduce((a, d) => a + (Number(d.valor) || 0), 0) : 0;
    const linea = (d) => `<li class="trab-res-fila"><span class="trab-res-serv">${e(nombreServ(d.servicio || g.servicios[0]))}</span>
      ${g.tipo === 'cambio' ? `<span class="pill-mov pill-mov--${d.sentido}">${d.sentido === 'sale' ? 'Sale' : 'Entra'}</span>` : `<span>${d.unidad === 'No aplica' ? 'Solo valor' : `${e(d.unidad)} · ${H.fmtCant(d.cantidad)}`}</span><strong>${H.fmtCOP(d.valor)}</strong>`}
      ${d.comentario ? `<em class="trab-res-com">${e(d.comentario)}</em>` : ''}<span class="ap-celda"><span class="pill-ap pill-ap--${estadoUnidad(d)[0]}">${estadoUnidad(d)[1]}</span></span></li>`;
    const adj = (g.archivos || []).length ? g.archivos.map((a) => `<a class="enlace-adj" href="${RUTA('/adjuntos/')}${a.id}" target="_blank" rel="noopener">${icon('paperclip')} ${e(a.nombre)}</a>`).join('') : 'Sin adjuntos';
    return `<section class="trab-res"><div class="trab-res-cab"><span class="avatar">${e(filas[0].trabajador.split(' ').filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase())}</span>
        <div><h3>${e(filas[0].trabajador)}</h3><small>Código ${e(f.cod)} · Grupo ${g.numero} · ${H.TIPOS[g.tipo]}</small></div>
        <button type="button" class="btn btn-light" data-det-completa>${icon('file')} Ver novedad completa</button></div>
      <ul class="trab-res-lista">${filas.map(linea).join('')}</ul>
      ${saldo && filas.length > 1 ? `<p class="trab-res-total">Total del trabajador: <strong>${H.fmtCOP(total)}</strong></p>` : ''}
      ${g.observacion ? `<p class="grupo-obs-det"><b>Observación del grupo:</b> ${e(g.observacion)}</p>` : ''}
      <dl class="det-resumen">
        <div class="dato"><dt>Fecha</dt><dd>${H.fmtFecha(n.fechaNovedad)}</dd></div>
        <div class="dato"><dt>Coordinador</dt><dd>${e(n.coordinador)}</dd></div>
        <div class="dato"><dt>Zona</dt><dd>${e(n.zona)} · ${e(n.subzona)}</dd></div>
        <div class="dato"><dt>Adjuntos del grupo</dt><dd>${adj}</dd></div>
      </dl>
      <section><h3 class="seccion-titulo">${icon('shield')} Aprobaciones de este movimiento</h3><div class="pasos">${pasoFila(filas, 'Costos')}<span class="paso-flecha">${icon('chevron')}</span>${pasoFila(filas, 'Nómina')}</div></section></section>`;
  }

  /**
   * Rellena el modal con la novedad: nota de devolución, resumen, aprobaciones, grupos e historial, y arma los botones
   * de acción que el usuario puede ejecutar (Datos.puede) en este estado.
   * @param {object} n Novedad a mostrar.
   */
  function pintar(n) {
    document.getElementById('det-tipo').textContent = n.tipos.map((t) => H.TIPOS[t]).join(' + ');
    document.getElementById('det-titulo').innerHTML = `Novedad #${n.id} ${H.pill(n.estado)}`;
    const devuelta = n.estado === 'devuelta' ? [...n.historial].reverse().find((h) => h.accion.startsWith('Devuelta')) : null;
    const res = enfoque ? resumenTrabajador(n, enfoque) : '';
    if (enfoque && !res) enfoque = null;
    cuerpo.innerHTML = res ? `${devuelta ? `<div class="nota-caja nota-caja--back"><strong>${e(devuelta.accion)}:</strong> ${e(devuelta.obs || 'Sin observación.')}</div>` : ''}${res}` : `
      ${devuelta ? `<div class="nota-caja nota-caja--back"><strong>${e(devuelta.accion)}:</strong> ${e(devuelta.obs || 'Sin observación.')}</div>` : ''}
      <dl class="det-resumen">
        <div class="dato"><dt>Fecha de la novedad</dt><dd>${H.fmtFecha(n.fechaNovedad)}</dd></div>
        <div class="dato"><dt>Semana</dt><dd>${(() => { const s = H.semanaISO(H.aFecha(n.fechaNovedad)); return `${s.anio}-S${s.semana}`; })()}</dd></div>
        <div class="dato"><dt>Coordinador</dt><dd>${e(n.coordinador)}</dd></div>
        <div class="dato"><dt>Zona</dt><dd>${e(n.zona)} · ${e(n.subzona)}</dd></div>
        <div class="dato"><dt>Registrada</dt><dd>${H.fmtFechaHora(n.fechaRegistro)}</dd></div>
        <div class="dato dato--ancho"><dt>Adjuntos</dt><dd>${n.archivos.length ? `<span class="grupo-adj-det grupo-adj-det--resumen">${n.archivos.map((a) => `<a class="enlace-adj" href="${RUTA('/adjuntos/')}${a.id}" target="_blank" rel="noopener">${icon('paperclip')} ${e(a.nombre)}</a>`).join('')}</span>` : 'Sin adjuntos'}</dd></div>
      </dl>
      <section><h3 class="seccion-titulo">${icon('shield')} Aprobaciones</h3><div class="pasos">${paso(n, 'Costos')}<span class="paso-flecha">${icon('chevron')}</span>${paso(n, 'Nómina')}</div></section>
      ${gruposHTML(n)}
      <section><h3 class="seccion-titulo">${icon('history')} Historial</h3>${lineaTiempo(n)}</section>`;

    const b = [];
    // En el resumen de un movimiento, Aprobar/Devolver actúan solo sobre ese movimiento.
    const gf = enfoque ? n.grupos.find((x) => x.numero === enfoque.grupo) : null;
    const rf = gf ? gf.detalles.filter((d) => d.cod === enfoque.cod && (!enfoque.servicio || (d.servicio || '') === enfoque.servicio)) : [];
    const etF = rf.length ? H.etapaUnidad(n, rf[0]) : null;
    if (H.puede(n, 'aprobarCostos') && (!enfoque || etF === 'costos')) b.push(`<button class="btn btn-ok" data-accion="aprobarCostos">${icon('check', 'btn-icon')} Aprobar (Costos)</button>`);
    if (H.puede(n, 'aprobarNomina') && (!enfoque || etF === 'nomina')) b.push(`<button class="btn btn-ok" data-accion="aprobarNomina">${icon('check', 'btn-icon')} Aprobar (Nómina)</button>`);
    if (H.puede(n, 'devolver') && (!enfoque || etF)) b.unshift(`<button class="btn btn-light" data-accion="devolver">${icon('undo', 'btn-icon')} Devolver</button>`);
    if (H.puede(n, 'reenviar')) b.push(`<button class="btn btn-primary" data-accion="reenviar">${icon('upload', 'btn-icon')} Corregir y reenviar</button>`);
    if (H.puede(n, 'editar')) b.unshift(`<button class="btn btn-light" data-accion="editar">${icon('edit', 'btn-icon')} Editar</button>`);
    if (H.puede(n, 'reabrir')) b.push(`<button class="btn btn-light" data-accion="reabrir">${icon('undo', 'btn-icon')} Reabrir</button>`);
    if (H.puede(n, 'anular')) b.unshift(`<button class="btn btn-light btn-acc--peligro" data-accion="anular">${icon('ban', 'btn-icon')} Anular</button>`);
    pie.innerHTML = b.join('');
  }

  /**
   * Abre el modal de detalle de una novedad cargada en Datos.novedades (no hace nada si el id no existe).
   * @param {number} id
   */
  function abrir(id, foco) {
    actual = H.novedades.find((n) => n.id === id);
    if (!actual) return;
    enfoque = foco || null;
    pintar(actual);
    UI.abrirModal(dlg);
  }

  // ── Confirmaciones (con observación obligatoria donde aplica) ──
  // ── Confirmaciones (con observación obligatoria donde aplica): elementos del modal de confirmación ──
  const conf = document.getElementById('modal-confirmar');
  const confForm = document.getElementById('conf-form'), confObs = document.getElementById('conf-obs'), confWrap = document.getElementById('conf-obs-wrap');
  /** Acción esperando confirmación (clave de CONF). */
  let pendiente = null;
  /** Qué aprobar o devolver cuando la confirmación es por trabajador o por grupo: { accion, etapa, alcance, grupo, filas }. */
  let selAp = null;
  /** Textos y estilo del modal de confirmación por acción; `obs` = etiqueta del campo de observación (si existe, es obligatorio) y `msg` = aviso al terminar. */
  const CONF = {
    aprobarCostos: { t: 'Aprobar por Costos', x: 'Se aprobará todo lo que falta por Costos; lo ya aprobado se conserva.', ic: 'check', cl: 'ok', ok: 'Aprobar', btn: 'btn-ok', msg: 'Aprobada por Costos' },
    aprobarNomina: { t: 'Aprobar por Nómina', x: 'Se aprobará todo lo que Costos ya aprobó y falta por Nómina.', ic: 'check', cl: 'ok', ok: 'Aprobar', btn: 'btn-ok', msg: 'Novedad aprobada' },
    devolver: { t: 'Devolver novedad', x: 'Se devuelve lo pendiente de tu etapa para corregirlo y reenviarlo; lo ya aprobado se conserva.', ic: 'undo', cl: 'wait', ok: 'Devolver', btn: 'btn-primary', obs: 'Motivo de la devolución', msg: 'Novedad devuelta' },
    reenviar: { t: 'Reenviar a Costos', x: 'Se borran las aprobaciones previas y reinicia el trámite.', ic: 'upload', cl: 'ok', ok: 'Reenviar', btn: 'btn-primary', msg: 'Reenviada a Costos' },
    anular: { t: 'Anular novedad', x: 'Dejará de contar en los indicadores. El historial se conserva.', ic: 'ban', cl: 'back', ok: 'Anular', btn: 'btn-danger', obs: 'Motivo de la anulación', msg: 'Novedad anulada' },
    reabrir: { t: 'Reabrir novedad', x: 'Volverá a Pendiente Costos.', ic: 'undo', cl: 'wait', ok: 'Reabrir', btn: 'btn-primary', obs: 'Motivo de la reapertura', msg: 'Novedad reabierta' },
  };
  /**
   * Prepara y abre el modal de confirmación de una acción.
   * @param {'aprobarCostos'|'aprobarNomina'|'devolver'|'reenviar'|'anular'|'reabrir'} accion
   */
  function pedir(accion) {
    const c = CONF[accion];
    pendiente = accion;
    document.getElementById('conf-titulo').textContent = c.t;
    document.getElementById('conf-texto').textContent = c.x;
    document.getElementById('conf-icono').className = `conf-icono conf-icono--${c.cl}`;
    document.getElementById('conf-icono').innerHTML = icon(c.ic);
    confWrap.hidden = !c.obs; confWrap.classList.remove('has-error'); confObs.value = '';
    if (c.obs) document.getElementById('conf-obs-label').textContent = c.obs;
    const ok = document.getElementById('conf-ok'); ok.textContent = c.ok; ok.className = `btn ${c.btn}`;
    UI.abrirModal(conf);
    if (c.obs) setTimeout(() => confObs.focus(), 60);
  }
  /** Confirmar: exige la observación si aplica, ejecuta la acción en el servidor (Datos.acciones) y repinta con la novedad actualizada; al anular cierra el detalle. */
  confForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const c = CONF[pendiente], ok = document.getElementById('conf-ok');
    if (c.obs && !confObs.value.trim()) return confWrap.classList.add('has-error');
    ok.disabled = true;
    try {
      const nueva = pendiente === 'sel' ? await H.acciones.aprobar(actual, { ...selAp, observacion: confObs.value.trim() }) : await H.acciones[pendiente](actual, confObs.value.trim());
      UI.cerrarModal(conf);
      UI.aviso(c.msg, 'ok');
      if (pendiente === 'anular') UI.cerrarModal(dlg); else { actual = nueva; pintar(actual); }
    } catch (err) {
      UI.aviso(err.message, 'error', 4500);
    } finally { ok.disabled = false; }
  });

  /** Clic en un botón de acción del pie: todas piden confirmación («editar», antes de abrir el formulario). */
  pie.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-accion]');
    if (!b) return;
    const a = b.dataset.accion;
    if (a === 'editar') { const id = actual.id; UI.confirmar({ titulo: 'Editar novedad', texto: `¿Quieres abrir la edición de la novedad ${id}?`, ok: 'Editar', tipo: 'info' }).then((ok) => { if (ok) location.href = RUTA(`/novedades/${id}/editar`); }); return; }
    if (enfoque && ['aprobarCostos', 'aprobarNomina', 'devolver'].includes(a)) {
      const g = actual.grupos.find((x) => x.numero === enfoque.grupo);
      const fs = g ? g.detalles.filter((d) => d.cod === enfoque.cod && (!enfoque.servicio || (d.servicio || '') === enfoque.servicio)) : [];
      const et = fs.length ? H.etapaUnidad(actual, fs[0]) : null;
      if (et) { pedirSel(a === 'devolver' ? 'devolver' : 'aprobar', et, 'filas', `a ${fs[0].trabajador}`, g.numero, fs.map((d) => ({ t: d.t, id: d.id }))); return; }
    }
    pedir(a);
  });

  /** API pública: Detalle.abrir(id) y Detalle.pedir(accion, novedad) (usado desde el menú de la tabla). */
  /** Aprobar o devolver un trabajador o un grupo: arma la confirmación según el botón pulsado. */
  function pedirSel(op, et, alc, que, grupo, filas) {
    selAp = { accion: op, etapa: et, alcance: alc, grupo };
    if (alc === 'filas') selAp.filas = filas;
    CONF.sel = op === 'aprobar'
      ? { t: `Aprobar ${que} (${ETAPA[et]})`, x: alc === 'grupo' ? 'Se aprobará todo lo pendiente de este grupo en esta etapa.' : 'Se aprobará solo lo seleccionado. Cuando todo esté aprobado, la novedad pasa a la siguiente etapa.', ic: 'check', cl: 'ok', ok: 'Aprobar', btn: 'btn-ok', msg: 'Aprobado' }
      : { t: `Devolver ${que}`, x: 'La novedad queda devuelta para corregir esto. Lo ya aprobado de los demás se conserva.', ic: 'undo', cl: 'wait', ok: 'Devolver', btn: 'btn-primary', obs: 'Motivo de la devolución', msg: 'Devuelto' };
    pedir('sel');
  }
  cuerpo.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-ap]');
    if (!b || !actual) return;
    pedirSel(b.dataset.op, b.dataset.et, b.dataset.alc, b.dataset.que, Number(b.dataset.g), b.dataset.filas ? JSON.parse(b.dataset.filas) : [{ t: b.dataset.t, id: Number(b.dataset.id) }]);
  });
  cuerpo.addEventListener('click', (ev) => { if (ev.target.closest('[data-det-completa]') && actual) { enfoque = null; pintar(actual); cuerpo.scrollTop = 0; } });
  window.Detalle = { abrir, pedir: (accion, n) => { actual = n; pedir(accion); }, pedirSel: (n, ...a) => { actual = n; pedirSel(...a); } };
})();
