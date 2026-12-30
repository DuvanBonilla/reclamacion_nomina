/**
 * @fileoverview Datos que la interfaz lee al cargar cada página (JSON embebido en #datos-app): usuario, catálogos y novedades que puede ver.
 */
const db = require('../config/db');
const { PERMISOS, TIPOS_SIN_OFRECER } = require('../config/permisos');
const cargoplanner = require('./cargoplanner/cargoplanner.service');
const repo = require('./novedades/novedades.repo');

const { hoyBogota } = require('../utils/validar');

/**
 * Hora actual de Bogotá como 'AAAA-MM-DDTHH:MM:SS' (el mismo formato, sin zona, de las fechas de registro),
 * para calcular antigüedades sin depender del reloj/zona del navegador.
 * @returns {string}
 */
const ahoraBogota = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'medium' }).format(new Date()).replace(' ', 'T');

/** Primer día del semestre en curso en Bogotá (1 de enero o 1 de julio). @returns {string} AAAA-MM-DD */
const inicioSemestre = () => { const h = hoyBogota(); return `${h.slice(0, 4)}-${Number(h.slice(5, 7)) <= 6 ? '01' : '07'}-01`; };

/**
 * Arma el objeto que viaja al navegador: fecha y hora de Bogotá, datos básicos del usuario, zonas con sus zonas específicas
 * (un Coordinador solo recibe la suya), catálogos de Cargoplanner (servicios y trabajadores), lista de coordinadores,
 * unidades de pago, catálogo de permisos y las novedades que ese usuario puede ver.
 * @param {object} usuario `req.usuario` ya cargado por el middleware de sesión.
 * @returns {Promise<object>}
 */
async function datosApp(usuario, { extraIds } = {}) {
  const periodo = inicioSemestre();
  const [novedades, cat, zs, coords, retirados] = await Promise.all([
    repo.listar(usuario, { desde: periodo, extraIds }),
    cargoplanner.catalogos(usuario.sede),
    // Solo las zonas y coordinadores de la sede activa.
    db.query('SELECT z.nombre AS zona, s.nombre AS subzona FROM sedes z JOIN subzonas s ON s.sede_id = z.id WHERE z.id = $1 ORDER BY s.id', [usuario.sedeId]),
    db.query('SELECT id, nombre, activo FROM coordinadores WHERE sede_id = $1 ORDER BY nombre', [usuario.sedeId]),
    // Solo quien puede registrar novedades recibe los retirados; si Cargoplanner falla, catalogos() ya lo registró en consola.
    usuario.permisos.some((p) => p.startsWith('registrar_')) ? cargoplanner.trabajadoresRetirados(usuario.sede).catch(() => []) : [],
  ]);
  const zonas = {};
  zs.rows.forEach((r) => { (zonas[r.zona] ||= []).push(r.subzona); });
  Object.values(zonas).forEach((l) => l.sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))); // zonas específicas en orden alfabético
  const propias = usuario.rolCodigo === 'coordinador' ? { [usuario.zona]: zonas[usuario.zona] || [] } : zonas;
  return {
    hoy: hoyBogota(),
    ahoraBogota: ahoraBogota(),
    usuario: { id: usuario.id, nombre: usuario.nombre, correo: usuario.correo, rol: usuario.rol, zona: usuario.zona, sede: usuario.sede, permisos: usuario.permisos },
    zonas: propias,
    servicios: cat.servicios.map((s) => ({ id: s.codigo, nombre: s.nombre, categoria: s.categoria || '' })),
    trabajadores: cat.trabajadores.map((t) => ({ cod: t.codigo, nombre: t.nombre, cedula: t.cedula || '' })),
    trabajadoresRetirados: retirados.map((t) => ({ cod: t.codigo, nombre: t.nombre, cedula: t.cedula || '' })),
    coordinadores: coords.rows,
    cargoplannerConectado: cargoplanner.conectado,
    unidades: ['Jornal', 'Hora', 'Caja', 'No aplica'],
    permisos: PERMISOS,
    tiposSinOfrecer: TIPOS_SIN_OFRECER,
    // Periodo cargado: el semestre actual y todo lo pendiente; el selector de la interfaz pide más con GET /api/novedades.
    periodo: { clave: 'semestre', desde: periodo },
    novedades,
  };
}

/**
 * Middleware que deja el JSON de `datosApp` en `res.locals.datosJson` para las vistas con barra lateral.
 * Se escapa «<» (como \u003c) para que el contenido nunca pueda cerrar la etiqueta `<script>` que lo contiene.
 * También sirve como `next(err)` para las páginas de error y de acceso restringido.
 */
async function vistaDatos(req, res, next) {
  try {
    // La novedad que se abre (?ver=) o edita (:id) se incluye aunque quede fuera del periodo cargado.
    const extraIds = [Number(req.params.id), Number(req.query.ver)].filter((n) => Number.isSafeInteger(n) && n > 0);
    res.locals.datosJson = JSON.stringify(await datosApp(req.usuario, { extraIds })).replace(/</g, '\\u003c');
    next();
  } catch (err) { next(err); }
}

module.exports = { datosApp, vistaDatos };
