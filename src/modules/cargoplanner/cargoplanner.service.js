/**
 * @fileoverview Cliente de solo lectura de la API de Cargoplanner: servicios (código, nombre) y trabajadores (código Overlord, nombre).
 * Acceso: con CARGOPLANNER_USUARIO y CARGOPLANNER_CLAVE inicia sesión en `/login` y pide un token por sede con `/login/refresh`
 * (los tokens duran 24 h y se renuevan solos); sin usuario usa CARGOPLANNER_TOKEN, un token fijo.
 * Las listas son por sede, se guardan en memoria unos minutos y, si la API falla, se sigue usando la copia anterior.
 * Sin CARGOPLANNER_URL las listas salen vacías, salvo que DATOS_PRUEBA=true, que carga datos inventados de `datos-prueba.js`.
 */
const env = require('../../config/env');
const { ErrorApp } = require('../../utils/errores');

const cfg = env.cargoplanner;

/** Datos de ejemplo (solo con DATOS_PRUEBA=true y sin CARGOPLANNER_URL); null en cualquier otro caso. */
const prueba = !cfg.url && process.env.DATOS_PRUEBA === 'true' ? require('./datos-prueba') : null;

/** Copia en memoria de cada lista (por sede) con la hora en que se cargó. */
const cache = {};
/** ¿La copia en memoria sigue vigente (más reciente que los minutos de caché)? @param {{en: number}|undefined} c @returns {boolean} */
const vigente = (c) => c && Date.now() - c.en < cfg.minutosCache * 60000;

/** Minutos antes del vencimiento en que un token se considera vencido y se pide uno nuevo. */
const MARGEN_TOKEN_MIN = 5;

/**
 * Nombre de la sede → número de sede (id_site) de Cargoplanner, según `config/cargoplanner.js`.
 * @param {string} sede Nombre de la sede («Santa Marta», «Urabá»).
 * @returns {number|undefined} undefined si la sede no está configurada.
 */
const siteDe = (sede) => cfg.sedes[String(sede || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()];

/** Momento (ms) en que vence un JWT; si no se puede leer, supone 1 hora. @param {string} jwt @returns {number} */
function venceEn(jwt) {
  try { return JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString()).exp * 1000; } catch { return Date.now() + 3600000; }
}

/**
 * Petición a la API con límite de 15 s. Acepta que la respuesta sea un arreglo o un objeto con `data` o `items`.
 * @param {string} metodo 'GET' o 'POST'.
 * @param {string} ruta Ruta relativa a CARGOPLANNER_URL.
 * @param {object} [op] Opciones: `token` (Bearer) y `cuerpo` (JSON a enviar).
 * @returns {Promise<any>} Cuerpo JSON de la respuesta.
 * @throws {ErrorApp} 502 si la API no responde o contesta con error (el error lleva `estadoApi` con el código recibido).
 */
async function llamar(metodo, ruta, { token, cuerpo } = {}) {
  let res;
  try {
    res = await fetch(cfg.url + ruta, {
      method: metodo,
      headers: { Accept: 'application/json', ...(cuerpo ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new ErrorApp(502, 'No se pudo consultar Cargoplanner. Intenta de nuevo en unos minutos.');
  }
  if (!res.ok) {
    const detalle = (await res.text().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
    const e = new ErrorApp(502, `Cargoplanner respondió con error (${res.status}) en ${metodo} ${ruta}.`);
    e.estadoApi = res.status;
    e.detalle = detalle; // solo para la consola: el cuerpo de la respuesta de la API no se muestra a las personas usuarias
    throw e;
  }
  return res.json();
}

/** Texto de un error para la consola: su mensaje y, si la API lo dio, lo que respondió. @param {Error & {detalle?: string}} err @returns {string} */
const textoError = (err) => err.message + (err.detalle ? ` Respuesta: ${err.detalle}` : '');

/** Token del inicio de sesión del usuario de servicio y los tokens de cada sede, con su vencimiento. */
let sesion = null;
const tokensSede = new Map();
/** Pedidos de token en curso (uno por clave), para no repetirlos cuando varias personas piden a la vez. */
const tokenEnCurso = new Map();

/** ¿Un token con este vencimiento sigue sirviendo (le queda más del margen)? @param {number} vence @returns {boolean} */
const sirve = (vence) => vence - Date.now() > MARGEN_TOKEN_MIN * 60000;

/** Inicia sesión con CARGOPLANNER_USUARIO/CLAVE y guarda el token. */
async function iniciarSesion() {
  const r = await llamar('POST', '/login', { cuerpo: { username: cfg.usuario, password: cfg.clave } });
  if (!r || !r.access_token) throw new ErrorApp(502, 'Cargoplanner no entregó un token al iniciar sesión.');
  sesion = { token: r.access_token, vence: venceEn(r.access_token) };
}

/**
 * Token válido para consultar los datos de una sede. Lo pide con `/login/refresh` y `{id_site}` usando el token del inicio de sesión
 * (que se renueva solo si venció o la API lo rechaza).
 * @param {number} site Número de sede (id_site) de Cargoplanner.
 * @returns {Promise<string>}
 */
function tokenDeSede(site) {
  if (!cfg.usuario) return Promise.resolve(cfg.token);
  const t = tokensSede.get(site);
  if (t && sirve(t.vence)) return Promise.resolve(t.token);
  const clave = `sede:${site}`;
  if (!tokenEnCurso.has(clave)) {
    tokenEnCurso.set(clave, (async () => {
      await iniciarSesion(); // la API invalida ("blacklist") el token usado en /login/refresh: cada refresh usa un login nuevo
      const pedirRefresh = () => llamar('POST', '/login/refresh', { token: sesion.token, cuerpo: { id_site: site } });
      let r;
      try { r = await pedirRefresh(); } catch (err) {
        if (err.estadoApi !== 401) throw err;
        await iniciarSesion(); r = await pedirRefresh(); // el token del inicio de sesión ya no servía: se vuelve a iniciar sesión
      }
      if (!r || !r.access_token) throw new ErrorApp(502, 'Cargoplanner no entregó el token de la sede.');
      sesion = null;
      tokensSede.set(site, { token: r.access_token, vence: venceEn(r.access_token) });
      return r.access_token;
    })().finally(() => tokenEnCurso.delete(clave)));
  }
  return tokenEnCurso.get(clave);
}

/**
 * GET autenticado para una sede. Si la API responde 401 se descarta el token de esa sede y se reintenta una vez con uno nuevo.
 * @param {string} ruta Ruta relativa a CARGOPLANNER_URL.
 * @param {number|undefined} site Número de sede (id_site); undefined con token fijo.
 * @returns {Promise<object[]>}
 */
async function pedir(ruta, site) {
  const consultar = async () => llamar('GET', ruta, { token: await tokenDeSede(site) });
  let cuerpo;
  try { cuerpo = await consultar(); } catch (err) {
    if (err.estadoApi !== 401 || !cfg.usuario) throw err;
    tokensSede.delete(site); sesion = null;
    cuerpo = await consultar();
  }
  return Array.isArray(cuerpo) ? cuerpo : cuerpo.data || cuerpo.items || [];
}

/** Consultas en curso por lista: si varias personas piden la lista a la vez, se hace una sola consulta a la API. */
const enCurso = {};
/** Minutos que se espera antes de volver a intentar cuando la API falló y se sigue usando la copia anterior. */
const REINTENTO_MIN = 1;

/**
 * Devuelve una lista con caché: usa la copia vigente; si no, la pide a la API (o toma los datos de prueba / lista vacía).
 * Si la API falla, o responde una lista vacía habiendo una copia buena, se conserva la copia anterior y se reintenta en 1 minuto
 * (así una API caída no hace esperar a cada página). Varias peticiones simultáneas comparten una sola consulta.
 * @param {string} clave Nombre de la lista y la sede en la caché.
 * @param {string} nombre 'servicios' o 'trabajadores' (para los datos de prueba y los avisos).
 * @param {string} ruta Ruta de la API.
 * @param {Function} extraer Convierte la respuesta de la API en una lista de registros.
 * @param {Function} mapear Convierte un registro de la API al formato interno.
 * @param {number|undefined} site Número de sede (id_site) de Cargoplanner.
 * @returns {Promise<object[]>}
 */
function cargar(clave, nombre, ruta, extraer, mapear, site) {
  if (vigente(cache[clave])) return Promise.resolve(cache[clave].lista);
  if (!enCurso[clave]) enCurso[clave] = refrescar(clave, nombre, ruta, extraer, mapear, site).finally(() => { delete enCurso[clave]; });
  return enCurso[clave];
}

/** Trae la lista de la fuente que corresponda y actualiza la caché (ver `cargar`). */
async function refrescar(clave, nombre, ruta, extraer, mapear, site) {
  let lista;
  if (prueba) lista = prueba[nombre];
  else if (!cfg.url || !ruta) lista = [];
  else {
    /** Con una copia anterior, la deja como válida solo REINTENTO_MIN minutos más y la devuelve. */
    const conservar = (motivo) => {
      console.error(`Cargoplanner (${clave}): ${motivo}; se sigue usando la copia anterior y se reintenta en ${REINTENTO_MIN} min.`);
      cache[clave].en = Date.now() - (cfg.minutosCache - REINTENTO_MIN) * 60000;
      return cache[clave].lista;
    };
    const t0 = Date.now();
    try { lista = extraer(await pedir(ruta, site)).map(mapear); } catch (err) {
      if (cache[clave]) return conservar(textoError(err));
      throw err;
    }
    // Una respuesta vacía no reemplaza una lista buena (suele ser un fallo de la API, no que no haya datos).
    if (!lista.length && cache[clave] && cache[clave].lista.length) return conservar('respondió una lista vacía');
    console.log(`Cargoplanner (${clave}): lista actualizada (${lista.length} registros) en ${Date.now() - t0} ms.`);
  }
  cache[clave] = { lista, en: Date.now() };
  return lista;
}

/**
 * Deja de la lista global de trabajadores solo los que se ofrecen en el buscador: de la sede indicada (si hay), en un estado permitido,
 * con código, y sin códigos repetidos (si dos personas comparten código se queda la primera y se avisa en consola).
 * @param {object[]} lista Registros de la API.
 * @param {number|undefined} site Número de sede (id_site); undefined no filtra por sede (token fijo).
 * @returns {object[]} Registros de la API que se ofrecen.
 */
function filtrarTrabajadores(lista, site) {
  const vistos = new Set(), repetidos = new Set(), res = [];
  lista.forEach((t) => {
    if (site !== undefined && Number(t[cfg.campos.trabajadorSede]) !== site) return;
    if (!cfg.estadosTrabajador.includes(t[cfg.campos.trabajadorEstado])) return;
    const cod = String(t[cfg.campos.trabajadorCodigo] ?? '').trim();
    if (!cod) return;
    if (vistos.has(cod)) { repetidos.add(cod); return; }
    vistos.add(cod); res.push(t);
  });
  if (repetidos.size) console.error(`Cargoplanner: códigos de trabajador repetidos (se usó el primero de cada uno): ${[...repetidos].join(', ')}.`);
  return res;
}

/** Retirados de cada sede (registros ya convertidos); se llena al refrescar la lista de trabajadores. */
const retirados = new Map();
/** Retirados de la sede, con código, sin repetidos y sin los códigos de un activo (el activo manda). */
function filtrarRetirados(lista, site, activos) {
  const vistos = new Set(activos.map((t) => String(t[cfg.campos.trabajadorCodigo]).trim()));
  return lista.filter((t) => {
    if (site !== undefined && Number(t[cfg.campos.trabajadorSede]) !== site) return false;
    if (!cfg.estadosRetirado.includes(t[cfg.campos.trabajadorEstado])) return false;
    const cod = String(t[cfg.campos.trabajadorCodigo] ?? '').trim();
    if (!cod || vistos.has(cod)) return false;
    vistos.add(cod); return true;
  });
}

/**
 * Convierte la lista de tareas de la API (`GET /task`, cada una con su lista `SubTask`) en la lista de servicios:
 * las subtareas activas de las tareas activas, sin códigos repetidos.
 * @param {object[]} tareas
 * @returns {object[]} Subtareas (registros de la API).
 */
function aplanarServicios(tareas) {
  const vistos = new Set(), res = [];
  tareas.filter((t) => t.status !== 'INACTIVE').forEach((t) => (t.SubTask || []).forEach((s) => {
    const cod = String(s[cfg.campos.servicioCodigo] ?? '').trim();
    if (s.status === 'INACTIVE' || !cod || vistos.has(cod)) return;
    vistos.add(cod); res.push({ ...s, _tarea: String(t[cfg.campos.tareaNombre] ?? '').trim() });
  }));
  return res;
}

/**
 * Número de sede de Cargoplanner para una sede del aplicativo. Con token fijo no se usa (undefined); si la sede no está configurada falla.
 * @param {string} sede Nombre de la sede.
 * @returns {number|undefined}
 * @throws {ErrorApp} 502 si hay usuario de servicio pero la sede no tiene número configurado.
 */
function siteOError(sede) {
  if (!cfg.usuario || prueba) return siteDe(sede);
  const s = siteDe(sede);
  if (s === undefined) throw new ErrorApp(502, `La sede «${sede}» no tiene número de sede configurado para Cargoplanner.`);
  return s;
}

/**
 * Servicios de Cargoplanner de una sede, como `{codigo, nombre}`.
 * @param {string} sede Nombre de la sede activa.
 * @returns {Promise<Array<{codigo: string, nombre: string, categoria: string}>>} `categoria` es el nombre de la tarea que agrupa al servicio.
 */
const servicios = async (sede) => {
  const site = siteOError(sede);
  return cargar(`servicios:${site}`, 'servicios', cfg.rutaServicios, aplanarServicios, (r) => ({
    codigo: String(r[cfg.campos.servicioCodigo]).trim(), nombre: String(r[cfg.campos.servicioNombre] ?? '').trim(), categoria: r._tarea || '',
  }), site);
};
/**
 * Trabajadores de Cargoplanner como `{codigo (Overlord), nombre, cedula}`. Con `rutaTrabajadores` vacía en `config/cargoplanner.js` sale una lista vacía.
 * @param {string} sede Nombre de la sede activa.
 * @returns {Promise<Array<{codigo: string, nombre: string, cedula: string}>>}
 */
const trabajadores = async (sede) => {
  const site = cfg.rutaTrabajadores ? siteOError(sede) : undefined;
  const aTrabajador = (r) => ({
    codigo: String(r[cfg.campos.trabajadorCodigo]).trim(),
    nombre: String(r[cfg.campos.trabajadorNombre] ?? '').trim(),
    cedula: String(r[cfg.campos.trabajadorDNI] ?? '').trim(),
  });
  return cargar(`trabajadores:${site}`, 'trabajadores', cfg.rutaTrabajadores, (lista) => {
    const activos = filtrarTrabajadores(lista, site);
    // Una respuesta sin activos se considera fallo (se conserva la copia): tampoco pisa los retirados.
    if (activos.length || !retirados.has(site)) retirados.set(site, filtrarRetirados(lista, site, activos).map(aTrabajador));
    return activos;
  }, aTrabajador, site);
};

/**
 * Trabajadores retirados de la sede, con la misma forma que `trabajadores`. Salen de la misma consulta y la misma caché.
 * @param {string} sede Nombre de la sede activa.
 * @returns {Promise<Array<{codigo: string, nombre: string, cedula: string}>>}
 */
const trabajadoresRetirados = async (sede) => {
  if (prueba) return prueba.retirados || [];
  await trabajadores(sede); // misma caché y misma consulta
  return retirados.get(cfg.rutaTrabajadores ? siteOError(sede) : undefined) || [];
};

/**
 * Ambas listas para armar la página. Si la API falla y no hay copia, no rompe la página: registra el error y devuelve listas vacías
 * (el formulario avisa que no hay conexión con Cargoplanner).
 * @param {string} sede Nombre de la sede activa.
 * @returns {Promise<{servicios: object[], trabajadores: object[]}>}
 */
async function catalogos(sede) {
  /**
   * Si Cargoplanner falla, registra el error y devuelve una lista vacía para que la aplicación siga funcionando.
   * @param {Promise<Array>} p Consulta a Cargoplanner.
   * @returns {Promise<Array>}
   */
  const seguro = (p) => p.catch((err) => { console.error('Cargoplanner:', textoError(err)); return []; });
  const [s, t] = await Promise.all([seguro(servicios(sede)), seguro(trabajadores(sede))]);
  return { servicios: s, trabajadores: t };
}

module.exports = { servicios, trabajadores, trabajadoresRetirados, catalogos, conectado: !!cfg.url || !!prueba };
