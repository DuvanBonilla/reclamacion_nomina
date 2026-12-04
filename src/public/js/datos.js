/**
 * @fileoverview Datos y reglas de presentación compartidas (expuestas como window.Datos).
 * Los datos los incrusta el servidor en `<script id="datos-app" type="application/json">` (usuario, permisos, catálogos y novedades visibles);
 * las acciones y los guardados se envían a la API y la respuesta reemplaza la novedad local (guardarLocal).
 */
(function () {
  const nodo = document.getElementById('datos-app');
  if (!nodo) return;
  /** D = datos incrustados por el servidor: usuario, hoy, ahoraBogota, zonas, servicios, trabajadores, coordinadores y novedades. */
  const D = JSON.parse(nodo.textContent);

  /**
   * Orden alfabético por nombre: es el que ven el selector del formulario, las leyendas y los gráficos.
   * Nombre visible de cada tipo de novedad (código -> texto).
   */
  const TIPOS = { cambio_valor: 'Cambiar valor', cambio: 'Cambio de personal', pagar_valor: 'Pagar valor', faltante: 'Saldo faltante', sobrante: 'Saldo sobrante', servicios_pagar: 'Servicios a pagar' };
  /** Icono del sprite por tipo. */
  const ICONO_TIPO = { cambio: 'swap', faltante: 'down', sobrante: 'up', cambio_valor: 'swap', pagar_valor: 'down', servicios_pagar: 'down' };
  /** Textos del personal y del valor según el tipo (todos menos «cambio» comparten la misma estructura). */
  const ETQ = {
    faltante: { personal: 'Personal a pagar', valor: 'Valor a pagar' },
    sobrante: { personal: 'Personal a descontar', valor: 'Valor a descontar' },
    cambio_valor: { personal: 'Personal con nuevo valor', valor: 'Nuevo valor' },
    pagar_valor: { personal: 'Personal pendiente por pagar', valor: 'Valor a pagar' },
    servicios_pagar: { personal: 'Personal con servicios por pagar', valor: 'Valor a pagar' },
  };
  /** Texto y color (cls) de cada estado de la novedad. */
  const ESTADOS = {
    pendiente_costos: { txt: 'Pendiente Costos', cls: 'wait' },
    pendiente_nomina: { txt: 'Pendiente Nómina', cls: 'info' },
    completada: { txt: 'Aprobada', cls: 'ok' },
    devuelta: { txt: 'Devuelta', cls: 'back' },
    anulada: { txt: 'Anulada', cls: 'muted' },
  };
  /** Meses abreviados para mostrar fechas («3 nov 2026»). */
  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  /** Formateador de moneda COP con dos decimales. */
  const dinero = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 2 });

  /**
   * Escapa HTML (& < > " ') para insertar texto de usuario con seguridad en innerHTML.
   * @param {*} s Valor (null/undefined -> '').
   * @returns {string}
   */
  const escapar = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** Rellena con cero a la izquierda a 2 dígitos. */
  const p2 = (n) => String(n).padStart(2, '0');
  /** Date -> 'YYYY-MM-DD' en hora local. */
  const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  /** 'YYYY-MM-DD…' -> Date a medianoche local. */
  const aFecha = (s) => new Date(`${s.slice(0, 10)}T00:00:00`);
  /** Fecha ISO -> '3 nov 2026' ('—' si está vacía). */
  const fmtFecha = (s) => { if (!s) return '—'; const d = aFecha(s); return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}`; };
  /** Fecha-hora ISO ('YYYY-MM-DDTHH:MM') -> '3 nov 2026 · 14:30'. */
  const fmtFechaHora = (s) => `${fmtFecha(s)} · ${s.slice(11, 16)}`;
  /** Número -> moneda COP ('—' si no hay valor). */
  /** Cantidad de unidades de pago con coma decimal y sin ceros sobrantes (2.50 -> '2,5'); '—' si no hay. */
  const fmtCant = (c) => (c === null || c === undefined || c === '' ? '—' : Number(c).toLocaleString('es-CO', { maximumFractionDigits: 4 }));
  /**
   * Formatea un valor como pesos colombianos; vacío o nulo se muestra como «—».
   * @param {number|string|null} n
   * @returns {string}
   */
  const fmtCOP = (n) => (n === null || n === undefined || n === '' ? '—' : dinero.format(n));
  /** «Hoy» según el servidor (mediodía, para evitar saltos de zona horaria); base de los calendarios y de las semanas. */
  const ahora = () => new Date(`${D.hoy}T12:00:00`);
  /**
   * Hora real de Bogotá: la que mandó el servidor al cargar la página, avanzando con el reloj del navegador.
   * Reloj real de Bogotá: la hora que mandó el servidor al cargar, avanzando con el reloj del navegador.
   */
  const t0 = Date.now(), base = new Date(D.ahoraBogota).getTime();
  /**
   * Instante actual de Bogotá según la hora que mandó el servidor.
   * @returns {Date}
   */
  const ahoraReal = () => new Date(base + Date.now() - t0);
  /**
   * Días transcurridos entre dos instantes.
   * @param {string|Date} desde
   * @param {Date} [hasta=ahora real]
   * @returns {number} Días con decimales.
   */
  const dias = (desde, hasta = ahoraReal()) => (hasta - new Date(desde)) / 864e5;

  /**
   * Semana ISO 8601 (lunes primero; la semana 1 contiene el 4 de enero) de una fecha.
   * @param {Date} fecha
   * @returns {{anio:number, semana:number}} El año ISO puede diferir del calendario en los bordes del año.
   */
  function semanaISO(fecha) {
    const t = new Date(Date.UTC(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    const ini = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return { anio: t.getUTCFullYear(), semana: Math.ceil(((t - ini) / 864e5 + 1) / 7) };
  }
  /**
   * Lunes y domingo de una semana ISO.
   * @param {number} anio
   * @param {number} semana
   * @returns {string[]} ['YYYY-MM-DD' lunes, 'YYYY-MM-DD' domingo]
   */
  function rangoSemana(anio, semana) {
    const c = new Date(Date.UTC(anio, 0, 4));
    c.setUTCDate(c.getUTCDate() - (c.getUTCDay() || 7) + 1 + (semana - 1) * 7);
    const fin = new Date(c); fin.setUTCDate(fin.getUTCDate() + 6);
    const f = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
    return [f(c), f(fin)];
  }

  /**
   * El nombre sale del catálogo de Cargoplanner o, si ya no está allí, del que quedó guardado en la novedad.
   * Nombre de un servicio por código: del catálogo de Cargoplanner o, si ya no está, del guardado en la novedad ('' si no se conoce).
   */
  const nombreServicio = (id) => { const s = D.servicios.find((x) => x.id === id); if (s) return s.nombre; const n = D.novedades.find((x) => x.nombresServicio && x.nombresServicio[id]); return n ? n.nombresServicio[id] : ''; };
  /** Zona a la que pertenece una zona específica (subzona). */
  const zonaDe = (sub) => Object.keys(D.zonas).find((z) => D.zonas[z].includes(sub)) || '';
  /** Código del trabajador a partir de su nombre ('' si no se encuentra). */
  const cedula = (nombre) => { const t = D.trabajadores.find((x) => x.nombre === nombre); return t ? t.cod : ''; };
  /** Lista viva de novedades; se modifica en sitio al guardar o ejecutar acciones. */
  const novedades = D.novedades;
  /** Funciones suscritas con Datos.alCambiar; se llaman en emitir() cuando cambian las novedades. */
  const oyentes = [];
  /** Avisa a todas las pantallas suscritas que los datos cambiaron. */
  const emitir = () => oyentes.forEach((f) => f());

  /**
   * El coordinador solo consulta su zona; los demás roles consultan todas (el servidor ya envía solo lo permitido).
   * ¿El usuario puede ver la novedad? El coordinador solo la de su zona (el servidor ya filtra; esto es refuerzo visual).
   */
  const visible = (n) => (D.usuario.rol === 'Coordinador' ? n.zona === D.usuario.zona : true);
  /** Nombres de todos los trabajadores de la novedad (con repetidos). */
  const trabajadoresDe = (n) => n.grupos.flatMap((g) => g.detalles.map((d) => d.trabajador)).filter(Boolean);
  /** Cantidad de movimientos de la novedad = filas de personal de todos sus grupos («cantidad de hombres»). */
  const movimientos = (n) => n.grupos.reduce((s, g) => s + g.detalles.length, 0);
  /** Nombres de trabajador sin repetir. */
  const distintos = (n) => [...new Set(trabajadoresDe(n))];

  /**
   * ¿La novedad coincide con el estado filtrado? «Pendiente Nómina» incluye las novedades que aún esperan a Costos pero ya tienen
   * trabajadores aprobados por Costos que Nómina no ha aprobado (se aprueba trabajador por trabajador).
   */
  const coincideEstado = (n, estado) => (estado === 'pendiente_nomina'
    ? (n.estado === 'pendiente_costos' || n.estado === 'pendiente_nomina') && n.avance.costos > n.avance.nomina
    : n.estado === estado);
  /**
   * Filtra las novedades visibles. Sin filtro de estado se excluyen las anuladas.
   * @param {object} f Filtros opcionales: desde/hasta (ISO), estado, tipo, zona, subzona, servicio, coordinador y q.
   *   `q` busca (sin tildes ni mayúsculas) por id (con o sin #), nombre o código de trabajador y código o nombre de servicio.
   *   El tipo y el coordinador se filtran con sus propios selectores.
   * @returns {object[]} Novedades que cumplen todos los filtros (misma referencia que Datos.novedades).
   */
  function filtrar(f) {
    const q = (f.q || '').trim().toLowerCase();
    const docs = Object.fromEntries(D.trabajadores.map((t) => [t.nombre, t.cod]));
    return novedades.filter((n) => {
      if (!visible(n)) return false;
      if (f.estado ? !coincideEstado(n, f.estado) : n.estado === 'anulada') return false;
      if (f.desde && n.fechaNovedad < f.desde) return false;
      if (f.hasta && n.fechaNovedad > f.hasta) return false;
      if (f.adjunto && !n.adjuntos) return false;
      if (f.tipo && !n.tipos.includes(f.tipo)) return false;
      if (f.zona && n.zona !== f.zona) return false;
      if (f.subzona && n.subzona !== f.subzona) return false;
      if (f.servicio && !n.servicios.includes(f.servicio)) return false;
      if (f.coordinador && n.coordinador !== f.coordinador) return false;
      if (q && !(String(n.id) === q.replace(/^#/, '') || String(n.id).startsWith(q.replace(/^#/, '')) || distintos(n).some((t) => t.toLowerCase().includes(q) || (docs[t] || '').includes(q)) || n.servicios.some((id) => id.includes(q) || nombreServicio(id).toLowerCase().includes(q)))) return false;
      return true;
    });
  }

  /**
   * Cada novedad cuenta una sola vez, sin importar cuántos servicios o trabajadores tenga.
   *
   * Indicadores de una lista (cada novedad cuenta una vez).
   * @param {object[]} lista
   * @returns {{total:number, pendCostos:number, pendNomina:number, completadas:number, promedio:?number, masAntiguo:?number}}
   *   promedio = días promedio de registro a aprobación de Nómina; masAntiguo = días de la pendiente más antigua (null si no hay).
   */
  function kpis(lista) {
    const pend = lista.filter((n) => n.estado === 'pendiente_costos' || n.estado === 'pendiente_nomina');
    const comp = lista.filter((n) => n.estado === 'completada' && n.fechaCompletada);
    const prom = comp.length ? comp.reduce((s, n) => s + dias(n.fechaRegistro, new Date(n.fechaCompletada)), 0) / comp.length : null;
    const viejo = pend.length ? Math.max(...pend.map((n) => dias(n.fechaRegistro))) : null;
    return {
      total: lista.length,
      pendCostos: lista.filter((n) => n.estado === 'pendiente_costos').length,
      pendNomina: lista.filter((n) => coincideEstado(n, 'pendiente_nomina')).length,
      completadas: comp.length,
      promedio: prom, masAntiguo: viejo,
    };
  }

  /** Etapa pendiente de una novedad: 'Costos', 'Nómina' o '' si no está esperando aprobación. */
  const etapa = (n) => (n.estado === 'pendiente_costos' ? 'Costos' : n.estado === 'pendiente_nomina' ? 'Nómina' : '');
  /**
   * Estado de la aprobación de un área, según estado e historial.
   * @param {object} n
   * @param {'Costos'|'Nómina'} area
   * @returns {'ok'|'wait'|'back'|'lock'} aprobada, pendiente, devuelta o en espera/anulada.
   */
  const aprobacion = (n, area) => {
    const h = n.historial, av = n.avance;
    const ultima = [...h].reverse().find((x) => x.accion.includes(area));
    if (n.estado === 'anulada') return 'lock';
    const hechas = area === 'Costos' ? av.costos : av.nomina;
    if (av.total && hechas === av.total) return 'ok';
    if (n.estado === 'devuelta' && ultima && ultima.accion.startsWith('Devuelta')) return 'back';
    if (area === 'Costos') return 'wait';
    return unidadesDe(n).some((x) => x.ac && !x.an) ? 'wait' : 'lock';
  };
  /** Unidades aprobables de la novedad: cada trabajador y, en un grupo sin trabajadores, el grupo. Cada una: { g, d (trabajador o undefined), x (la que lleva ac/an) }. */
  const unidadesDe = (n) => n.grupos.flatMap((g) => (g.detalles.length ? g.detalles.map((d) => ({ g, d, x: d })) : [{ g, d: undefined, x: g }]));
  /**
   * Etapa en la que el usuario puede aprobar o devolver esta unidad: 'costos' si aún no la aprobó Costos, 'nomina' si Costos ya la aprobó y Nómina no.
   * @returns {?('costos'|'nomina')} null si no puede o ya no está pendiente.
   */
  const etapaUnidad = (n, x) => {
    if (n.estado !== 'pendiente_costos' && n.estado !== 'pendiente_nomina') return null;
    if (!x.ac) return tiene('aprobar_costos') ? 'costos' : null;
    return !x.an && tiene('aprobar_nomina') ? 'nomina' : null;
  };
  /** Etapas en las que el usuario puede aprobar o devolver algo de la lista de unidades (para los botones de grupo o de novedad). */
  const etapasDe = (n, unidades) => ['costos', 'nomina'].filter((et) => unidades.some((u) => etapaUnidad(n, u.x) === et));

  /**
   * Permisos por usuario (el rol solo es la plantilla inicial). El servidor vuelve a validar cada acción.
   * ¿El usuario en sesión tiene el permiso? (La plantilla del rol solo sugiere; manda la lista de permisos.)
   */
  const tiene = (p) => D.usuario.permisos.includes(p);
  /** Tipos de novedad que el usuario puede registrar (permiso registrar_<tipo>), sin los que ya no se ofrecen (D.tiposSinOfrecer). */
  const tiposRegistrables = () => Object.keys(TIPOS).filter((t) => tiene(`registrar_${t}`) && !(D.tiposSinOfrecer || []).includes(t));
  /**
   * ¿Puede el usuario ejecutar la acción sobre la novedad en su estado actual? Solo oculta/muestra botones;
   * el servidor vuelve a validar.
   * @param {object} n
   * @param {'aprobarCostos'|'aprobarNomina'|'devolver'|'editar'|'reenviar'|'anular'|'reabrir'} accion
   * @returns {boolean}
   */
  function puede(n, accion) {
    const abierta = n.estado === 'pendiente_costos' || n.estado === 'devuelta';
    switch (accion) {
      case 'aprobarCostos': return etapasDe(n, unidadesDe(n)).includes('costos');
      case 'aprobarNomina': return etapasDe(n, unidadesDe(n)).includes('nomina');
      case 'devolver': return etapasDe(n, unidadesDe(n)).length > 0;
      case 'editar': return tiene('editar') && abierta;
      case 'reenviar': return tiene('editar') && n.estado === 'devuelta';
      case 'anular': return tiene('eliminar') && abierta && !unidadesDe(n).some((u) => u.x.an); // con algo aprobado por Nómina no se puede anular (el servidor también lo rechaza)
      case 'reabrir': return tiene('reabrir') && n.estado === 'completada';
      default: return false;
    }
  }

  /**
   * Llamada al servidor: devuelve el JSON o lanza un Error con el mensaje para mostrar.
   *
   * fetch con manejo de errores: devuelve el JSON o lanza Error con un mensaje legible.
   * Si la sesión expiró (401) redirige a /login.
   * @param {string} url
   * @param {RequestInit} [opciones]
   * @returns {Promise<object>}
   */
  async function api(url, opciones = {}) {
    let res;
    try { res = await fetch(RUTA(url), opciones); } catch (_) { throw new Error('No hay conexión con el servidor.'); }
    const cuerpo = await res.json().catch(() => ({}));
    if (res.status === 401) { location.href = RUTA('/login'); throw new Error('Tu sesión expiró.'); }
    if (!res.ok) throw new Error(cuerpo.error || 'No se pudo completar la acción.');
    return cuerpo;
  }
  /**
   * Reemplaza la novedad por la versión que devolvió el servidor y avisa a las pantallas.
   *
   * Reemplaza (o agrega al inicio) la novedad devuelta por el servidor y avisa a las pantallas suscritas.
   * @param {object} n Novedad actualizada.
   * @returns {object} La misma novedad.
   */
  function guardarLocal(n) {
    const i = novedades.findIndex((x) => x.id === n.id);
    if (i >= 0) novedades[i] = n; else novedades.unshift(n);
    emitir();
    return n;
  }
  /** Crea la función de una acción de estado: POST /api/novedades/:id/accion con la observación; devuelve la novedad actualizada. */
  const accion = (nombre) => async (n, obs) => guardarLocal(await api(`/api/novedades/${n.id}/accion`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion: nombre, observacion: obs || '', version: n.version }),
  }));
  /** Acciones disponibles: Datos.acciones.aprobarCostos(n), .aprobarNomina, .devolver(n, obs), .reenviar, .anular(n, obs), .reabrir(n, obs). */
  /**
   * Aprobar o devolver por trabajador, por grupo o por novedad: POST /api/novedades/:id/aprobacion.
   * @param {object} n Novedad.
   * @param {object} p {accion: 'aprobar'|'devolver', etapa: 'costos'|'nomina'|'auto', alcance: 'novedad'|'grupo'|'filas', grupo (opcional), filas (opcional, lista de {t, id}), observacion (opcional)}.
   * @returns {Promise<object>} La novedad actualizada.
   */
  const aprobar = async (n, p) => guardarLocal(await api(`/api/novedades/${n.id}/aprobacion`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...p, version: n.version }),
  }));
  const acciones = {
    aprobar,
    aprobarCostos: (n) => aprobar(n, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' }),
    aprobarNomina: (n) => aprobar(n, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad' }),
    devolver: (n, obs) => { const et = etapasDe(n, unidadesDe(n)); return aprobar(n, { accion: 'devolver', etapa: et.length === 1 ? et[0] : 'auto', alcance: 'novedad', observacion: obs }); },
    reenviar: accion('reenviar'), anular: accion('anular'), reabrir: accion('reabrir'),
  };
  /**
   * Crea (id nulo) o edita una novedad. "datos" es el objeto de la novedad; "archivos", una lista de File por grupo.
   *
   * Crea (id nulo) o edita una novedad enviando multipart: «datos» (JSON) y los archivos de cada grupo como archivos_<índice>.
   * @param {?number} id
   * @param {object} datos Novedad (fecha, zona, subzona, coordinadorId, descripcion, grupos[]).
   * @param {File[][]} archivos Lista de archivos nuevos por grupo (mismo orden que datos.grupos).
   * @returns {Promise<object>} Novedad guardada.
   */
  async function guardar(id, datos, archivos) {
    const fd = new FormData();
    // Versión que el usuario vio al abrir la novedad: el servidor rechaza el guardado si otra persona la cambió antes.
    const previa = id ? novedades.find((x) => x.id === id) : null;
    fd.append('datos', JSON.stringify(previa ? { ...datos, version: previa.version } : datos));
    // Los archivos van por grupo: archivos_0 para el grupo 1, archivos_1 para el grupo 2…
    archivos.forEach((lista, i) => lista.forEach((f) => fd.append(`archivos_${i}`, f)));
    return guardarLocal(await api(id ? `/api/novedades/${id}` : '/api/novedades', { method: id ? 'PUT' : 'POST', body: fd }));
  }

  /** Días -> texto corto ('45 min', '5 h', '2,5 d'). */
  const fmtDias = (d) => (d * 24 < 1 ? `${Math.max(1, Math.round(d * 1440))} min` : d < 1 ? `${Math.round(d * 24)} h` : `${d.toLocaleString('es-CO', { maximumFractionDigits: 1 })} d`);
  /** Llamada JSON al servidor (la usan Configuración y Coordinadores). */
  const enviarJSON = (url, metodo, cuerpo) => api(url, { method: metodo, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo || {}) });
  /** Deja el mensaje en sessionStorage (lo muestra shell.js tras recargar) y recarga la página para ver los cambios. */
  const avisoYRecargar = (msg) => { try { sessionStorage.setItem('nomina_aviso', msg); } catch (_) { /* ignorado */ } location.reload(); };

  // ── Periodo cargado ──
  // El servidor entrega el semestre actual más todo lo pendiente (D.periodo). Estas funciones piden más novedades a GET /api/novedades
  // y reemplazan la lista en sitio; las pantallas se repintan con alCambiar. `desde` null = todo el historial.
  const periodo = D.periodo || { clave: 'todo', desde: null };
  let cargaN = 0;
  /** Primer día del periodo: semestre y año en curso (según «hoy» del servidor); null para «todo». */
  const desdeDe = (clave) => (clave === 'semestre' ? `${D.hoy.slice(0, 4)}-${Number(D.hoy.slice(5, 7)) <= 6 ? '01' : '07'}-01` : clave === 'anio' ? `${D.hoy.slice(0, 4)}-01-01` : null);
  /**
   * Carga un periodo y reemplaza la lista de novedades.
   * @param {'semestre'|'anio'|'todo'|'personalizado'} clave
   * @param {string} [desde] Solo para 'personalizado' (AAAA-MM-DD).
   */
  async function cargarPeriodo(clave, desde) {
    const d = clave === 'personalizado' ? desde : desdeDe(clave);
    const n = ++cargaN;
    const r = await api(`/api/novedades${d ? `?desde=${d}` : ''}`);
    if (n !== cargaN) return; // llegó otra petición después: esta ya no vale
    novedades.splice(0, novedades.length, ...r.novedades);
    periodo.clave = clave; periodo.desde = d;
    emitir();
  }
  /**
   * Garantiza que lo que se busca o filtra esté cargado: buscar texto trae todo el historial, y una fecha anterior al periodo trae desde esa fecha.
   * @param {object} f Filtros activos {desde, buscar}, ambos opcionales.
   */
  function asegurarPeriodo({ desde, buscar } = {}) {
    if (!periodo.desde) return; // ya está todo cargado
    const falla = (err) => { if (window.UI && window.UI.aviso) window.UI.aviso(err.message, 'error'); };
    if (buscar && String(buscar).trim()) { cargarPeriodo('todo').catch(falla); return; }
    if (desde && desde < periodo.desde) cargarPeriodo('personalizado', desde).catch(falla);
  }
  const barraPeriodo = document.getElementById('periodo-barra');
  if (barraPeriodo) {
    const botones = barraPeriodo.querySelectorAll('[data-periodo]'), nota = barraPeriodo.querySelector('[data-periodo-nota]');
    const marcar = () => {
      botones.forEach((b) => { const on = b.dataset.periodo === periodo.clave; b.classList.toggle('activa', on); b.setAttribute('aria-pressed', String(on)); });
      nota.textContent = periodo.desde ? `Desde el ${fmtFecha(periodo.desde)} y todo lo pendiente. Al buscar texto se consulta todo el historial.` : 'Mostrando todo el historial.';
      barraPeriodo.title = nota.textContent; // en la versión compacta la nota se oculta y queda como ayuda al pasar el cursor
    };
    botones.forEach((b) => b.addEventListener('click', async () => {
      if (b.dataset.periodo === periodo.clave) return;
      barraPeriodo.classList.add('cargando');
      try { await cargarPeriodo(b.dataset.periodo); } catch (err) { if (window.UI && window.UI.aviso) window.UI.aviso(err.message, 'error'); } finally { barraPeriodo.classList.remove('cargando'); marcar(); }
    }));
    oyentes.push(marcar);
    marcar();
  }

  /** API pública del módulo (Datos.*) usada por todas las pantallas. */
  window.Datos = {
    D, TIPOS, ICONO_TIPO, ETQ, ESTADOS, novedades, escapar, iso, aFecha, fmtFecha, fmtFechaHora, fmtCOP, fmtCant, dias, ahora,
    semanaISO, rangoSemana, filtrar, kpis, movimientos, distintos, trabajadoresDe, etapa, aprobacion, unidadesDe, etapaUnidad, etapasDe, puede, tiene, tiposRegistrables, visible, acciones,
    nombreServicio, zonaDe, cedula, api, periodo, cargarPeriodo, asegurarPeriodo, enviarJSON, avisoYRecargar, fmtDias, guardar, alCambiar: (f) => oyentes.push(f),
    pill: (estado) => `<span class="pill pill--${ESTADOS[estado].cls}">${ESTADOS[estado].txt}</span>`,
    pillTipo: (t) => `<span class="pill pill--tipo tipo--${t}">${TIPOS[t]}</span>`,
    icon: (n, c = '') => `<svg class="icon ${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`,
  };
})();
