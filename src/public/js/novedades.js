/**
 * @fileoverview Novedades: filtros dinámicos, tabla ordenable y paginada, acciones por fila y notificaciones.
 */
(function () {
  if (!window.Datos || !document.getElementById('tabla-novedades')) return;
  const H = window.Datos, { D, escapar: e, icon } = H;
  const cuerpo = document.getElementById('tabla-novedades');
  const form = document.getElementById('filtros-nov');
  /** Filas por página que ofrece el selector; la elección se recuerda en localStorage ('nomina_pag'). */
  const TAMANOS = [5, 10, 25, 50];
  let PAG = 5;
  const selTam = document.getElementById('pag-tam');
  try { const g = Number(localStorage.getItem('nomina_pag')); if (TAMANOS.includes(g)) PAG = g; } catch (_) { /* ignorado */ }
  selTam.value = String(PAG);
  selTam.addEventListener('change', () => {
    PAG = Number(selTam.value); pagina = 1; pintar();
    try { localStorage.setItem('nomina_pag', String(PAG)); } catch (_) { /* ignorado */ }
  });
  /** Estado de la pantalla: filtros aplicados, orden de la tabla (col, dir 1 asc / -1 desc) y página actual. */
  let filtros = {}, orden = { col: 'fecha', dir: -1 }, pagina = 1;

  /** Minúsculas y sin tildes para comparar texto. */
  const sinTilde = (x) => String(x).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // ── Filtros ──
  // Semana ISO actual; se usa para rellenar el selector de semanas (1–53) con su rango de fechas.
  const sem = H.semanaISO(H.ahora());
  /** Año ISO de la semana elegida (cambia al elegir una semana de otro año o al elegir fechas de otro año). */
  let anioSel = sem.anio;
  /** Semanas que tiene un año ISO (52 o 53). */
  const semanasDe = (anio) => H.semanaISO(H.aFecha(`${anio}-12-28`)).semana;
  const opsSemana = ['<option value="">Todas</option>'];
  for (let s = 1; s <= 53; s++) {
    const [i, f] = H.rangoSemana(anioSel, s), d = (x) => `${x.slice(8)}/${x.slice(5, 7)}`;
    opsSemana.push(`<option value="${s}">Semana ${s} (${d(i)} - ${d(f)})</option>`);
  }
  form.semana.innerHTML = opsSemana.join('');
  const zonas = Object.keys(D.zonas).filter((z) => D.usuario.rol !== 'Coordinador' || z === D.usuario.zona);
  form.subzona.innerHTML = '<option value="">Todas</option>' + zonas.flatMap((z) => D.zonas[z]).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' })).map((s) => `<option>${e(s)}</option>`).join(''); // lista plana en orden alfabético: la sede activa ya dice dónde se está, sin títulos de zona

  form.tipo.innerHTML = '<option value="">Todos</option>' + Object.keys(H.TIPOS).map((t) => `<option value="${t}">${e(H.TIPOS[t])}</option>`).join('');
  // Coordinadores de la lista (incluye inactivos, porque pueden figurar en novedades antiguas); el filtro compara por nombre.
  form.coordinador.innerHTML = '<option value="">Todos</option>' + D.coordinadores.map((c) => `<option value="${e(c.nombre)}">${e(c.nombre)}</option>`).join('');

  // ── Selector de semana en cuadrícula (matriz de las 53 semanas, por trimestre). El <select name="semana"> oculto sigue siendo la fuente de verdad. ──
  const semWrap = document.getElementById('sem'), semBtn = semWrap.querySelector('.rango-btn'), semPop = semWrap.querySelector('.sem-pop');
  /** Si está activo, la cuadrícula atenúa las semanas sin novedades. */
  let semSolo = false;
  /**
   * Convierte AAAA-MM-DD en DD/MM para los rangos de semana.
   * @param {string} x
   * @returns {string}
   */
  const dm = (x) => `${x.slice(8)}/${x.slice(5, 7)}`;
  /** Texto del botón según la semana elegida. */
  const textoSemana = () => {
    const s = Number(form.semana.value);
    semBtn.querySelector('[data-txt]').textContent = s ? `Semana ${s} (${H.rangoSemana(anioSel, s).map(dm).join(' - ')})` : 'Todas';
  };
  /** Dibuja la cuadrícula: una celda por semana con su rango en el título, la semana actual marcada y un punto en las que tienen novedades. */
  let anioVista = sem.anio;
  /** Dibuja el calendario de semanas del año elegido, con cuántas novedades hay en cada una. */
  const pintarMatriz = () => {
    const cuenta = {};
    let minAnio = sem.anio - 1; // siempre se puede mirar al menos el año anterior (p. ej. para cargar históricos)
    H.novedades.forEach((n) => { const w = H.semanaISO(H.aFecha(n.fechaNovedad)); if (w.anio < minAnio) minAnio = w.anio; if (w.anio === anioVista) cuenta[w.semana] = (cuenta[w.semana] || 0) + 1; });
    const actual = Number(form.semana.value) && anioSel === anioVista ? Number(form.semana.value) : 0, total = semanasDe(anioVista);
    let html = `<div class="sem-cab"><div class="sem-anio"><button type="button" class="sem-nav" data-sem-anio="-1" aria-label="Año anterior" title="Año anterior" ${anioVista <= minAnio ? 'disabled' : ''}>‹</button><strong>${anioVista}</strong><button type="button" class="sem-nav" data-sem-anio="1" aria-label="Año siguiente" title="Año siguiente" ${anioVista >= sem.anio + 1 ? 'disabled' : ''}>›</button></div><button type="button" class="enlace-mini" data-sem="">Todas</button></div><div class="sem-grid">`;
    for (let s = 1; s <= total; s++) {
      const [i, f] = H.rangoSemana(anioVista, s), c = cuenta[s] || 0, hoy = anioVista === sem.anio && s === sem.semana;
      html += `<button type="button" class="sem-c${s === actual ? ' sem-c--sel' : ''}${hoy ? ' sem-c--hoy' : ''}${c ? ' sem-c--con' : ''}" data-sem="${s}" title="Semana ${s}: ${dm(i)} - ${dm(f)}${c ? ` · ${c} novedades` : ''}" aria-pressed="${s === actual}"><b>${s}</b><small>${dm(i)}</small>${c ? `<i>${c}</i>` : ''}</button>`;
    }
    semPop.innerHTML = `${html}</div><div class="sem-pie"><button type="button" class="sem-leyenda" data-sem="${sem.semana}" data-sem-hoy><span class="sem-c sem-c--hoy"></span> Semana actual</button><button type="button" class="sem-leyenda${semSolo ? ' sem-leyenda--on' : ''}" data-sem-solo aria-pressed="${semSolo}"><span class="sem-c sem-c--con"></span> ${semSolo ? 'Mostrar todas' : 'Solo con novedades'}</button></div>`;
    semPop.querySelector('.sem-grid').classList.toggle('sem-grid--solo', semSolo);
  };
  /** Cierra el panel de selección de semana. */
  const cerrarSemana = () => { semPop.hidden = true; semBtn.setAttribute('aria-expanded', 'false'); };
  semBtn.addEventListener('click', () => { const abrir = semPop.hidden; if (abrir) { anioVista = anioSel; pintarMatriz(); } semPop.hidden = !abrir; semBtn.setAttribute('aria-expanded', String(abrir)); });
  semPop.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-sem-solo]')) { semSolo = !semSolo; pintarMatriz(); return; }
    const nav = ev.target.closest('[data-sem-anio]');
    if (nav) { anioVista += Number(nav.dataset.semAnio); pintarMatriz(); return; }
    const c = ev.target.closest('[data-sem]'); if (!c) return;
    if (c.hasAttribute('data-sem-hoy')) anioVista = sem.anio;
    anioSel = c.dataset.sem ? anioVista : sem.anio; if (!c.dataset.sem) anioVista = sem.anio;
    form.semana.value = c.dataset.sem; form.semana.dispatchEvent(new Event('change', { bubbles: true })); cerrarSemana(); semBtn.focus();
  });
  document.addEventListener('click', (ev) => { if (!semPop.hidden && !ev.composedPath().includes(semWrap)) cerrarSemana(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !semPop.hidden) { cerrarSemana(); semBtn.focus(); } });

  /** Elegir una semana rellena el rango de fechas con sus lunes–domingo; «Todas» lo borra. */
  form.semana.addEventListener('change', () => {
    const s = Number(form.semana.value);
    if (!s) { form.desde.value = ''; form.hasta.value = ''; }
    else [form.desde.value, form.hasta.value] = H.rangoSemana(anioSel, s);
    form.dispatchEvent(new Event('rango:sync'));
    textoSemana();
  });
  /**
   * Fecha → semana: cuando las fechas elegidas (una sola, o un rango) caen dentro de una misma semana ISO del año actual,
   * el selector de semana se pone en esa semana; si abarcan varias semanas, otro año o no hay fechas, vuelve a «Todas».
   * No toca el rango: filtra exactamente por los días elegidos.
   */
  const soltarSemana = () => {
    const ini = form.desde.value || form.hasta.value, fin = form.hasta.value || form.desde.value;
    if (!ini) { form.semana.value = ''; textoSemana(); return; }
    const a = H.semanaISO(H.aFecha(ini)), b = H.semanaISO(H.aFecha(fin));
    const una = a.anio === b.anio && a.semana === b.semana;
    if (una) anioSel = a.anio;
    form.semana.value = una ? String(a.semana) : '';
    textoSemana();
  };
  textoSemana();
  form.desde.addEventListener('change', soltarSemana); form.hasta.addEventListener('change', soltarSemana);
  /** Botón de limpiar: restablece todos los filtros y vuelve a la primera página. */
  document.getElementById('limpiar-filtros').addEventListener('click', () => {
    form.reset(); form.desde.value = ''; form.hasta.value = ''; form.dispatchEvent(new Event('rango:sync')); anioSel = sem.anio; textoSemana();
    form.estado.value = ''; soloAdj = false; filtros = {}; pagina = 1; pintar();
  });
  /**
   * Los indicadores sirven de filtro rápido: Pendientes de Costos / de Nómina / Completadas ponen ese estado (mismo selector «Estado»),
   * «Con adjunto» activa el filtro de adjuntos y «Total» los quita. Pulsar de nuevo el activo lo desactiva.
   */
  document.getElementById('kpis').addEventListener('click', (ev) => {
    const card = ev.target.closest('[data-kpi]'); if (!card) return;
    const k = card.dataset.kpi, estados = { 'pend-costos': 'pendiente_costos', 'pend-nomina': 'pendiente_nomina', completada: 'completada' };
    if (k === 'total') { form.estado.value = ''; soloAdj = false; }
    else if (k === 'adjunto') soloAdj = !soloAdj;
    else form.estado.value = form.estado.value === estados[k] ? '' : estados[k];
    aplicar();
  });
  /**
   * Los filtros se aplican solos: al elegir un parámetro, o mientras se escribe en la búsqueda.
   * Lee los controles del formulario, los guarda en `filtros` y repinta desde la página 1.
   */
  /** Filtro rápido «Con adjunto» (se activa desde el indicador; no tiene selector propio). */
  let soloAdj = false;
  /** Lee los filtros del formulario, vuelve a la primera página y repinta; si piden fechas o texto fuera del periodo cargado, trae lo que falta. */
  const aplicar = () => {
    filtros = { desde: form.desde.value, hasta: form.hasta.value, estado: form.estado.value, subzona: form.subzona.value, tipo: form.tipo.value, coordinador: form.coordinador.value, q: form.q.value, adjunto: soloAdj };
    pagina = 1; pintar();
    H.asegurarPeriodo({ desde: filtros.desde, buscar: filtros.q }); // fechas anteriores al periodo o texto buscado: trae lo que falte
  };
  /** Los filtros se aplican solos: al cambiar un selector enseguida, y al escribir en la búsqueda con 200 ms de espera (debounce). */
  let espera;
  form.addEventListener('submit', (ev) => { ev.preventDefault(); clearTimeout(espera); aplicar(); });
  form.addEventListener('change', () => { clearTimeout(espera); aplicar(); });
  form.q.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(aplicar, 200); });

  // ── Celdas ──
  // Etiqueta de color del tipo de novedad.
  const pillTipo = (t) => `<span class="pill-tipo pill-tipo--${t}">${H.TIPOS[t]}</span>`;
  /**
   * Lista vertical de líneas HTML: muestra 2 y, si hay más, un botón «+N más» que expande el resto.
   * @param {string[]} lineas Contenido HTML de cada línea.
   * @param {string} [clase] Clase extra del contenedor (p. ej. 'trab--tipos').
   * @returns {string} HTML.
   */
  function listaExp(lineas, clase = '') {
    if (lineas.length <= 2) return `<div class="trab ${clase}">${lineas.map((l) => `<span>${l}</span>`).join('')}</div>`;
    return `<div class="trab trab--exp ${clase}"><span>${lineas[0]}</span><span>${lineas[1]}</span>
      <div class="trab-extra"><div>${lineas.slice(2).map((l) => `<span>${l}</span>`).join('')}</div></div>
      <button type="button" class="trab-mas" data-mas aria-expanded="false">${icon('chevdown')}<span>+${lineas.length - 2} más</span></button></div>`;
  }
  /**
   * Celda de trabajadores: lista los de todos los grupos (en cambio de personal marca saliente/entrante).
   * Muestra 2 y, si hay más, un botón «+N más» que expande el resto.
   * @param {object} n Novedad.
   * @returns {string} HTML.
   */
  function celdaTrab(n) {
    const lineas = n.grupos.flatMap((g) => (g.tipo === 'cambio'
      ? g.detalles.map((d) => `${e(d.trabajador)} <em>(${d.sentido === 'sale' ? 'saliente' : 'entrante'})</em>`)
      : [...new Set(g.detalles.map((d) => d.trabajador))].map(e)));
    return listaExp(lineas);
  }
  /** Celda de servicios: 'código · nombre' por cada servicio distinto de la novedad. */
  const celdaServ = (n) => listaExp(n.servicios.map((id) => `${e(id)} · ${e(H.nombreServicio(id))}`));
  /** Celda de adjuntos: «Sin adjunto», enlace directo si hay uno, o botón «N archivos» que abre el detalle. */
  const celdaAdj = (n) => {
    if (!n.adjuntos) return `<span class="pill-adj pill-adj--no">${icon('paperclip')} Sin adjunto</span>`;
    if (n.archivos.length === 1) return `<a class="pill-adj" href="${RUTA('/adjuntos/')}${n.archivos[0].id}" target="_blank" rel="noopener">${icon('paperclip')} Ver archivo</a>`;
    return `<button class="pill-adj" type="button" data-verarch="${n.id}">${icon('paperclip')} ${n.archivos.length} archivos</button>`;
  };
  /**
   * Celda de estado como dos etiquetas (Costos y Nómina: aprobado, pendiente o devuelto); «Anulada» si está anulada.
   * @param {object} n
   * @returns {string} HTML.
   */
  function celdaEstado(n) {
    if (n.estado === 'anulada') return '<span class="pill-ap pill-ap--muted">Anulada</span>';
    const f = (area) => {
      const est = H.aprobacion(n, area);
      const m = { ok: ['ok', 'aprobado'], wait: ['wait', 'pendiente'], back: ['back', 'devuelto'], lock: ['wait', 'pendiente'] }[est];
      const hechas = area === 'Costos' ? n.avance.costos : n.avance.nomina;
      return `<span class="pill-ap pill-ap--${m[0]}">${area} ${est !== 'ok' && hechas ? `${hechas}/${n.avance.total}` : m[1]}</span>`;
    };
    return `<div class="aprobs">${f('Costos')}${f('Nómina')}</div>`;
  }
  /** Estado de aprobación de una fila de la vista Individual (el trabajador, o el grupo si no tiene trabajadores): Costos y Nómina. */
  function celdaEstadoFila(r) {
    const n = r.n, u = r.d || r.g;
    if (n.estado === 'anulada') return '<span class="pill-ap pill-ap--muted">Anulada</span>';
    const f = (area, ok) => `<span class="pill-ap pill-ap--${ok ? 'ok' : 'wait'}">${area} ${ok ? 'aprobado' : 'pendiente'}</span>`;
    return `<div class="aprobs">${f('Costos', u.ac)}${f('Nómina', u.an)}</div>`;
  }
  /**
   * Botones de la fila (solo icono, con etiqueta al pasar el mouse): Ver, Editar (si puede), y Reabrir o Anular según permisos y estado. Si por alguna razón aplican las dos a la vez, van juntas en un menú «⋮».
   * @param {object} n
   * @returns {string} HTML.
   */
  function acciones(n, r) {
    // Solo icono: el texto sale como etiqueta al pasar el mouse o enfocar con teclado (data-tip), y se conserva en aria-label para lectores de pantalla.
    const ctx = r && r.d ? ` data-grupo="${r.g.numero}" data-cod="${e(r.d.cod)}" data-servicio="${e(r.d.servicio || '')}"` : '';
    const b = (clase, a, ic, txt) => `<button class="acc-b ${clase}" type="button" data-${a}="${n.id}"${a === 'ver' ? ctx : ''} data-tip="${txt}" aria-label="${txt} novedad ${n.id}">${icon(ic)}</button>`;
    const extra = [], directo = [];
    if (H.puede(n, 'reabrir')) directo.push(b('acc-b--reabrir', 'reabrir', 'undo', 'Reabrir'));
    if (H.puede(n, 'anular')) directo.push(b('acc-b--anular', 'anular', 'ban', 'Anular'));
    if (H.puede(n, 'reabrir')) extra.push(`<button type="button" data-reabrir="${n.id}">${icon('undo')} Reabrir</button>`);
    if (H.puede(n, 'anular')) extra.push(`<button type="button" class="peligro" data-anular="${n.id}">${icon('ban')} Anular</button>`);
    const u = r ? (r.d || r.g) : null, et = u ? H.etapaUnidad(n, u) : null;
    const ap = et ? ['aprobar', 'devolver'].map((op) => `<button class="acc-b acc-b--${op === 'aprobar' ? 'aprobar' : 'devolver'}" type="button" data-apfila="${op}" data-et="${et}" data-n="${n.id}" data-g="${r.g.numero}" ${r.d ? `data-t="${r.d.t}" data-fid="${r.d.id}"` : ''} data-que="${e(r.d ? `a ${r.d.trabajador}` : `grupo ${r.g.numero}`)}" data-tip="${op === 'aprobar' ? 'Aprobar' : 'Devolver'} (${et === 'costos' ? 'Costos' : 'Nómina'})" aria-label="${op === 'aprobar' ? 'Aprobar' : 'Devolver'} ${e(r.d ? r.d.trabajador : `grupo ${r.g.numero}`)} (${et === 'costos' ? 'Costos' : 'Nómina'})">${icon(op === 'aprobar' ? 'check' : 'undo')}</button>`).join('') : '';
    return `<div class="acc-fila">${ap}${b('acc-b--ver', 'ver', 'eye', 'Ver')}${H.puede(n, 'editar') ? b('acc-b--editar', 'editar', 'edit', 'Editar') : ''}
      ${extra.length === 1 ? directo[0] : extra.length ? `<div class="menu-wrap menu-wrap--fila"><button class="acc-dots" type="button" data-menu data-tip="Más acciones" aria-label="Más acciones de la novedad ${n.id}" aria-haspopup="true" aria-expanded="false">${icon('dots')}</button><div class="menu menu--fila">${extra.join('')}</div></div>` : ''}</div>`;
  }

  // ── Vista de la tabla: «Por novedad» (una fila por novedad) o «Por trabajador» (una fila por cada trabajador/movimiento) ──
  // Solo el rol Costos tiene esta vista (por trabajador por defecto); se recuerda en localStorage ('nomina_vista').
  const verIndividual = ['Costos', 'Nómina'].includes(D.usuario.rol); // Costos y Nómina tienen las mismas vistas
  let vistaTrab = verIndividual;
  if (verIndividual) { try { const g = localStorage.getItem('nomina_vista'); if (g === 'trab' || g === 'nov') vistaTrab = g === 'trab'; } catch (_) { /* ignorado */ } }
  const botonesVista = document.querySelectorAll('[data-vista]');
  /** Marca el botón activo de la vista (Grupo o Individual). */
  const marcarVista = () => { botonesVista.forEach((b) => { const on = (b.dataset.vista === 'trab') === vistaTrab; b.classList.toggle('activa', on); b.setAttribute('aria-pressed', String(on)); }); };
  botonesVista.forEach((b) => b.addEventListener('click', () => {
    if ((b.dataset.vista === 'trab') === vistaTrab) return;
    vistaTrab = b.dataset.vista === 'trab'; marcarVista(); aplicar();
    // Desvanecido suave solo de los indicadores y la tabla al cambiar de vista.
    document.querySelectorAll('#kpis, .tabla-wrap').forEach((el) => { el.classList.remove('vista-cambia'); void el.offsetWidth; el.classList.add('vista-cambia'); });
    try { localStorage.setItem('nomina_vista', vistaTrab ? 'trab' : 'nov'); } catch (_) { /* ignorado */ }
  }));
  marcarVista();

  /**
   * Convierte las novedades en filas por trabajador: una por cada movimiento de cada grupo.
   * Un grupo sin trabajadores (solo adjunto) genera una fila con el trabajador vacío.
   * @param {object[]} lista Novedades ya filtradas y ordenadas.
   * @returns {Array<{n:object, g:object, d:?object, ini:boolean}>} `ini` marca la primera fila de cada novedad.
   */
  /** Estado de aprobación de una fila (trabajador o grupo vacío): pendiente_costos, pendiente_nomina, completada, devuelta o anulada. */
  const estadoFila = (r) => { const u = r.d || r.g; if (r.n.estado === 'anulada') return 'anulada'; if (r.n.estado === 'devuelta') return 'devuelta'; return !u.ac ? 'pendiente_costos' : !u.an ? 'pendiente_nomina' : 'completada'; };
  /** @param {boolean} [conRapidos=true] false para los indicadores (no aplican estado ni adjunto, que son los filtros rápidos). */
  function expandir(lista, conRapidos = true) {
    const filas = [];
    lista.forEach((n) => {
      let ini = true;
      n.grupos.forEach((g) => {
        if (filtros.tipo && g.tipo !== filtros.tipo) return; // con el filtro de tipo solo salen los trabajadores de grupos de ese tipo
        (g.detalles.length ? g.detalles : [null]).forEach((d) => {
          if (!coincideFila(n, g, d)) return;
          // Filtros propios de la vista Individual: se evalúan fila por fila.
          if (conRapidos && filtros.estado && estadoFila({ n, g, d }) !== filtros.estado) return;
          if (conRapidos && filtros.adjunto && !(g.archivos || []).length) return;
          filas.push({ n, g, d, ini }); ini = false;
        });
      });
    });
    return filas;
  }
  /**
   * Búsqueda de texto aplicada a CADA FILA de la vista por trabajador (no a la novedad completa): coincide por ID de la novedad,
   * por nombre, código o cédula del trabajador de esa fila y por código o nombre del servicio de esa fila (o del grupo si la fila no tiene uno propio).
   * @param {object} n Novedad. @param {object} g Grupo. @param {?object} d Detalle (trabajador) o null si el grupo solo tiene adjunto.
   * @returns {boolean}
   */
  function coincideFila(n, g, d) {
    const q = sinTilde(filtros.q || '').trim();
    if (!q) return true;
    const id = q.replace(/^#/, '');
    if (String(n.id).startsWith(id)) return true;
    if (!d) return false;
    const trab = H.D.trabajadores.find((t) => t.nombre === d.trabajador);
    const servs = d.servicio ? [d.servicio] : g.servicios;
    return sinTilde(d.trabajador).includes(q) || (d.cod || '').toLowerCase().includes(q) || (trab && trab.cod.toLowerCase().includes(q))
      || H.D.trabajadores.some((t) => t.cod === d.cod && (t.cedula || '').includes(q)) || (d.cedula || '').includes(q)
      || servs.some((sv) => String(sv).toLowerCase().includes(q) || sinTilde(H.nombreServicio(sv)).includes(q));
  }
  /** Celda de trabajador de una fila: nombre y código, más «Sale/Entra» (cambio de personal) o unidad, cantidad y valor (demás tipos). */
  const celdaTrabajador = (r) => {
    if (!r.d) return '<span class="trab-vacio">— Solo adjunto —</span>';
    const d = r.d;
    const extra = r.g.tipo === 'cambio'
      ? `<span class="pill-mov pill-mov--${d.sentido}">${d.sentido === 'sale' ? 'Sale' : 'Entra'}</span>`
      : `<small>${d.unidad === 'No aplica' ? '' : `${e(d.unidad)} · ${H.fmtCant(d.cantidad)} · `}${H.fmtCOP(d.valor)}</small>`;
    return `<div class="trab-fila"><strong>${e(d.trabajador)}</strong><small>${e(d.cod)}</small>${extra}</div>`;
  };
  /** Celda de servicio de una fila: el del trabajador (o todos los del grupo si el grupo no tiene trabajadores). */
  const celdaServFila = (r) => {
    const ids = r.d && r.d.servicio ? [r.d.servicio] : r.g.servicios;
    return listaExp(ids.map((id) => `${e(id)} · ${e(H.nombreServicio(id))}`));
  };
  /** Celda de adjunto de una fila: los archivos del grupo al que pertenece el trabajador. */
  const celdaAdjFila = (r) => {
    const a = r.g.archivos || [];
    if (!a.length) return `<span class="pill-adj pill-adj--no">${icon('paperclip')} Sin adjunto</span>`;
    if (a.length === 1) return `<a class="pill-adj" href="${RUTA('/adjuntos/')}${a[0].id}" target="_blank" rel="noopener">${icon('paperclip')} Ver archivo</a>`;
    return `<button class="pill-adj" type="button" data-verarch="${r.n.id}">${icon('paperclip')} ${a.length} archivos</button>`;
  };
  /** Valor de orden de cada columna en la vista por trabajador (las demás usan los datos de la novedad). */
  const claveFila = {
    tipo: (r) => H.TIPOS[r.g.tipo], trabajadores: (r) => (r.d ? r.d.trabajador : ''), servicio: (r) => (r.d ? r.d.servicio : r.g.servicios[0]),
    adjunto: (r) => (r.g.archivos || []).length,
  };

  /** Valor por el que se ordena cada columna de la tabla (llave = data-orden del encabezado). */
  const clave = {
    id: (n) => n.id, fecha: (n) => n.fechaNovedad, semana: (n) => { const s = H.semanaISO(H.aFecha(n.fechaNovedad)); return s.anio * 100 + s.semana; },
    coordinador: (n) => n.coordinador, tipo: (n) => H.TIPOS[n.tipos[0]], trabajadores: (n) => H.distintos(n)[0] || '',
    servicio: (n) => n.servicios[0], adjunto: (n) => n.adjuntos, estado: (n) => n.estado,
  };

  /**
   * Aplica filtros y orden, actualiza los indicadores (total, pendientes, con adjunto), dibuja la página actual de la tabla
   * (resaltando la novedad recién creada) y el paginador con «Mostrando X - Y de Z».
   */
  function pintar() {
    // Vista por trabajador: los filtros de novedad (fecha, estado, zona, coordinador, tipo) se aplican con H.filtrar y la búsqueda de texto
    // se evalúa luego fila por fila, así los indicadores cuentan solo las novedades que tienen al menos una fila coincidente.
    const base = H.filtrar(vistaTrab ? { ...filtros, q: '', estado: filtros.estado === 'anulada' ? 'anulada' : '', adjunto: false } : filtros);
    const f = clave[orden.col];
    base.sort((a, b) => (f(a) > f(b) ? 1 : f(a) < f(b) ? -1 : 0) * orden.dir || b.id - a.id);
    const filasTrab = vistaTrab ? expandir(base) : null;
    const lista = vistaTrab ? base.filter((n) => filasTrab.some((r) => r.n === n)) : base;
    // Los indicadores no aplican el filtro de estado ni el de adjunto (son esos filtros rápidos): así siguen mostrando cuántas hay de cada clase y se pueden pulsar.
    const fk = { ...filtros, adjunto: false, estado: filtros.estado === 'anulada' ? 'anulada' : '' };
    const bk = H.filtrar(vistaTrab ? { ...fk, q: '' } : fk), flk = vistaTrab ? expandir(bk, false) : null, kl = vistaTrab ? bk.filter((n) => flk.some((r) => r.n === n)) : bk;
    const k = vistaTrab ? { total: flk.length, pendCostos: flk.filter((r) => estadoFila(r) === 'pendiente_costos').length, pendNomina: flk.filter((r) => estadoFila(r) === 'pendiente_nomina').length } : H.kpis(kl);
    [['total', k.total], ['pend-costos', k.pendCostos], ['pend-nomina', k.pendNomina], ['completada', vistaTrab ? flk.filter((r) => estadoFila(r) === 'completada').length : kl.filter((n) => n.estado === 'completada').length], ['adjunto', vistaTrab ? flk.filter((r) => (r.g.archivos || []).length).length : kl.filter((n) => n.adjuntos).length]]
      .forEach(([c, v]) => { document.querySelector(`[data-kpi="${c}"] [data-valor]`).textContent = v; });
    // En la vista Individual cada elemento es un movimiento (novedad + grupo + trabajador), no una novedad: la tarjeta de total cambia de nombre.
    const tarjetaTotal = document.querySelector('[data-kpi="total"]');
    tarjetaTotal.querySelector('.kpi-mini-label').textContent = vistaTrab ? 'Total de movimientos' : 'Total novedades';
    tarjetaTotal.title = vistaTrab ? 'Mostrar todos' : 'Mostrar todas';
    const activo = { total: !filtros.estado && !soloAdj, 'pend-costos': filtros.estado === 'pendiente_costos', 'pend-nomina': filtros.estado === 'pendiente_nomina', completada: filtros.estado === 'completada', adjunto: soloAdj };
    document.querySelectorAll('[data-kpi]').forEach((c) => { const on = !!activo[c.dataset.kpi]; c.classList.toggle('activo', on); c.setAttribute('aria-pressed', String(on)); });
    // En la vista por trabajador cada elemento es una fila (novedad + grupo + trabajador); la paginación cuenta filas.
    const filas = vistaTrab ? filasTrab : lista;
    if (vistaTrab && claveFila[orden.col]) {
      const g = claveFila[orden.col];
      filas.sort((a, b) => (g(a) > g(b) ? 1 : g(a) < g(b) ? -1 : 0) * orden.dir || b.n.id - a.n.id);
    }
    const paginas = Math.max(1, Math.ceil(filas.length / PAG));
    pagina = Math.min(pagina, paginas);
    const vista = filas.slice((pagina - 1) * PAG, pagina * PAG);

    cuerpo.classList.toggle('por-trabajador', vistaTrab);
    cuerpo.innerHTML = vista.length && vistaTrab ? vista.map((r) => {
      const n = r.n, s = H.semanaISO(H.aFecha(n.fechaNovedad));
      const nueva = window.__nuevaId === n.id ? ' fila-nueva' : '';
      return `<tr class="fila${nueva}${r.ini ? ' fila-ini' : ''}" data-id="${n.id}"><td class="nw id-celda">#${n.id}<small>Grupo ${r.g.numero}</small></td><td class="nw">${H.fmtFecha(n.fechaNovedad)}</td><td>${s.semana}</td>
        <td>${e(n.coordinador)}</td><td><div class="tipos-celda">${pillTipo(r.g.tipo)}</div></td><td>${celdaTrabajador(r)}</td><td>${celdaServFila(r)}</td><td>${celdaAdjFila(r)}</td><td>${celdaEstadoFila(r)}</td><td class="col-acc">${acciones(n, r)}</td></tr>`;
    }).join('') : vista.length ? vista.map((n) => {
      const s = H.semanaISO(H.aFecha(n.fechaNovedad));
      const nueva = window.__nuevaId === n.id ? ' fila-nueva' : '';
      return `<tr class="fila${nueva}" data-id="${n.id}"><td class="nw id-celda">#${n.id}</td><td class="nw">${H.fmtFecha(n.fechaNovedad)}</td><td>${s.semana}</td>
        <td>${e(n.coordinador)}</td><td>${listaExp(n.tipos.map(pillTipo), 'trab--tipos')}</td><td>${celdaTrab(n)}</td><td>${celdaServ(n)}</td><td>${celdaAdj(n)}</td><td>${celdaEstado(n)}</td><td class="col-acc">${acciones(n)}</td></tr>`;
    }).join('') : '<tr class="fila-vacia"><td colspan="10">No hay novedades con estos filtros.</td></tr>';

    const unidad = vistaTrab ? 'filas (trabajadores)' : 'novedades';
    document.getElementById('pag-info').textContent = filas.length ? `Mostrando ${(pagina - 1) * PAG + 1} - ${(pagina - 1) * PAG + vista.length} de ${filas.length} ${unidad}${vistaTrab ? ` · ${lista.length} novedades` : ''}` : `Mostrando 0 ${unidad}`;
    const nums = []; for (let p = 1; p <= paginas; p++) if (p <= 3 || p === paginas || Math.abs(p - pagina) <= 1) nums.push(p);
    let html = `<button type="button" data-p="${pagina - 1}" ${pagina === 1 ? 'disabled' : ''} aria-label="Anterior">${icon('chevron', 'rev')}</button>`, prev = 0;
    nums.forEach((p) => { if (p - prev > 1) html += '<span class="pager-gap">…</span>'; html += `<button type="button" data-p="${p}" class="${p === pagina ? 'activa' : ''}" ${p === pagina ? 'aria-current="page"' : ''}>${p}</button>`; prev = p; });
    html += `<button type="button" data-p="${pagina + 1}" ${pagina === paginas ? 'disabled' : ''} aria-label="Siguiente">${icon('chevron')}</button>`;
    document.getElementById('pager').innerHTML = html;
    document.querySelectorAll('#tabla-nov th[data-orden]').forEach((th) => th.setAttribute('aria-sort', th.dataset.orden === orden.col ? (orden.dir === 1 ? 'ascending' : 'descending') : 'none'));
    window.__nuevaId = null;
  }

  /** Paginador: clic en un número o en anterior/siguiente. */
  document.getElementById('pager').addEventListener('click', (ev) => { const b = ev.target.closest('[data-p]'); if (b && !b.disabled) { pagina = Number(b.dataset.p); pintar(); } });
  /** Ordenar: clic en un encabezado ordenable; repetir el clic invierte el sentido. */
  document.getElementById('tabla-nov').querySelector('thead').addEventListener('click', (ev) => {
    const th = ev.target.closest('th[data-orden]'); if (!th) return;
    orden = { col: th.dataset.orden, dir: orden.col === th.dataset.orden ? -orden.dir : 1 }; pintar();
  });

  cuerpo.addEventListener('click', (ev) => {
    /** Acciones de la fila por delegación (las filas se repintan): expandir «+N más», ver, editar, anular, reabrir o abrir adjuntos. q(atributo) devuelve el id de la novedad del botón pulsado. */
    const q = (a) => { const b = ev.target.closest(`[${a}]`); return b ? Number(b.getAttribute(a)) : null; };
    const get = (id) => H.novedades.find((n) => n.id === id);
    let id;
    const apf = ev.target.closest('[data-apfila]');
    if (apf) { const d = apf.dataset; Detalle.pedirSel(get(Number(d.n)), d.apfila, d.et, d.t ? 'filas' : 'grupo', d.que, Number(d.g), d.t ? [{ t: d.t, id: Number(d.fid) }] : undefined); return; }
    const mas = ev.target.closest('[data-mas]');
    if (mas) { const c = mas.closest('.trab'), ab = !c.classList.contains('abierto'); c.classList.toggle('abierto', ab); mas.setAttribute('aria-expanded', String(ab)); return; }
    if ((id = q('data-ver')) !== null) { const bv = ev.target.closest('[data-ver]'); Detalle.abrir(id, bv.dataset.cod ? { grupo: Number(bv.dataset.grupo), cod: bv.dataset.cod, servicio: bv.dataset.servicio || '' } : null); }
    else if ((id = q('data-editar')) !== null) { const nid = id; UI.confirmar({ titulo: 'Editar novedad', texto: `¿Quieres abrir la edición de la novedad ${nid}?`, ok: 'Editar', tipo: 'info' }).then((ok) => { if (ok) location.href = RUTA(`/novedades/${nid}/editar`); }); }
    else if ((id = q('data-anular')) !== null) Detalle.pedir('anular', get(id));
    else if ((id = q('data-reabrir')) !== null) Detalle.pedir('reabrir', get(id));
    else if ((id = q('data-verarch')) !== null) Detalle.abrir(id);
  });

  /** Los menús de fila se inicializan por delegación (las filas se vuelven a pintar). */
  cuerpo.addEventListener('click', (ev) => {
    const b = ev.target.closest('.menu-wrap--fila [data-menu]');
    if (b) { ev.stopPropagation(); const w = b.closest('.menu-wrap'), ab = !w.classList.contains('abierto'); document.querySelectorAll('.menu-wrap.abierto').forEach((x) => x.classList.remove('abierto')); w.classList.toggle('abierto', ab); b.setAttribute('aria-expanded', String(ab)); return; }
    if (ev.target.closest('.menu--fila button')) document.querySelectorAll('.menu-wrap.abierto').forEach((x) => x.classList.remove('abierto'));
  });

  /**
   * Exporta a Excel TODO lo que coincide con los filtros activos (no solo la página visible) enviando los ids por POST a /exportar,
   * en el mismo orden de la tabla. El tipo filtra los grupos en ambos botones; el individual también envía búsqueda, estado, adjunto
   * y la columna por la que está ordenada la tabla, para que el Excel tenga las mismas filas y en el mismo orden.
   */
  /** Máximo de novedades por archivo de Excel (igual que MAX_IDS en exportar.routes.js). */
  const MAX_EXPORTAR = 100000;
  document.querySelectorAll('[data-exportar]').forEach((b) => b.addEventListener('click', () => {
    const porTrab = b.dataset.exportar === 'trabajadores';
    // Por trabajador el estado y «con adjunto» se evalúan fila por fila (igual que la tabla Individual), no por novedad.
    const base = H.filtrar(porTrab ? { ...filtros, q: '', estado: filtros.estado === 'anulada' ? 'anulada' : '', adjunto: false } : filtros);
    const fo = clave[orden.col] || clave.fecha;
    base.sort((x, y) => (fo(x) > fo(y) ? 1 : fo(x) < fo(y) ? -1 : 0) * orden.dir || y.id - x.id);
    const filasTrab = porTrab ? expandir(base) : null;
    const lista = porTrab ? base.filter((n) => filasTrab.some((r) => r.n === n)) : base;
    if (!lista.length) return UI.aviso('No hay novedades para exportar con estos filtros.', 'info');
    // Tope por archivo (igual que MAX_IDS del servidor): si lo filtrado lo pasa, se avisa en vez de recortar en silencio.
    if (lista.length > MAX_EXPORTAR) return UI.aviso(`Hay ${lista.length} novedades con estos filtros y el máximo por archivo es ${MAX_EXPORTAR.toLocaleString('es-CO')}. Acota el periodo o los filtros y exporta por partes.`, 'error', 8000);
    const f = document.createElement('form');
    f.method = 'post'; f.action = RUTA('/exportar'); f.hidden = true;
    const campos = [['ids', lista.map((n) => n.id).join(',')], ['tipo', filtros.tipo]];
    if (porTrab) campos.push(['modo', 'trabajadores'], ['q', filtros.q], ['estado', filtros.estado], ['adjunto', filtros.adjunto ? '1' : ''], ['ordenCol', orden.col], ['ordenDir', String(orden.dir)]);
    campos.forEach(([nom, val]) => { if (val) { const t = document.createElement('input'); t.name = nom; t.value = val; f.appendChild(t); } });
    document.body.appendChild(f); f.submit(); f.remove();
    // El aviso dice cuántas filas trae el archivo: trabajadores en el individual; novedades y grupos en el grupal.
    const nGrupos = lista.reduce((s, n) => s + n.grupos.filter((g) => !filtros.tipo || g.tipo === filtros.tipo).length, 0);
    UI.aviso(porTrab
      ? `Exportando ${filasTrab.length} fila${filasTrab.length === 1 ? '' : 's'} (trabajadores) de ${lista.length} novedad${lista.length === 1 ? '' : 'es'}…`
      : `Exportando ${lista.length} novedad${lista.length === 1 ? '' : 'es'} (${nGrupos} grupo${nGrupos === 1 ? '' : 's'})…`, 'ok', 3000);
  }));
  // Resalta la fila de la novedad recién registrada (id dejado en sessionStorage por el formulario).
  try { window.__nuevaId = Number(sessionStorage.getItem('nomina_nueva')) || null; sessionStorage.removeItem('nomina_nueva'); } catch (_) { /* ignorado */ }
  H.alCambiar(pintar);
  pintar();

  /**
   * Abrir una novedad desde la campana (?ver=ID).
   * Abrir una novedad desde la campana de notificaciones (?ver=ID).
   */
  const ver = Number(new URLSearchParams(location.search).get('ver'));
  if (ver) setTimeout(() => Detalle.abrir(ver), 250);
})();
