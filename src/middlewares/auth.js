/**
 * @fileoverview Autenticación y autorización: sesión en PostgreSQL, carga del usuario con sus permisos y sede activa, control de origen (anti-CSRF) y exigencia de permisos por ruta.
 */

const session = require('express-session');
const PgStore = require('connect-pg-simple')(session);
const db = require('../config/db');
const env = require('../config/env');
const { ROLES, permisoDeSede } = require('../config/permisos');
const { icon, SPRITE } = require('../utils/icons');
const { vistaDatos } = require('../modules/datosApp');

/**
 * Middleware de sesión (express-session) guardada en la tabla `sesiones` de PostgreSQL.
 * Cookie `nomina.sid`: httpOnly, SameSite=lax, `secure` según COOKIE_SEGURA, limitada a BASE_PATH, dura 8 horas y se renueva con cada petición (rolling).
 */
const sesion = session({
  store: new PgStore({ pool: db.pool, tableName: 'sesiones' }),
  name: 'nomina.sid',
  secret: env.sessionSecret,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  // path: con BASE_PATH la cookie solo viaja a esta aplicación, no a las otras del mismo servidor.
  cookie: { path: env.basePath || '/', httpOnly: true, sameSite: 'lax', secure: env.cookieSegura, maxAge: 8 * 3600 * 1000 },
});

/**
 * Iniciales (máximo 2) de un nombre para el avatar. Ej.: «Juan Manuel Montenegro» → «JM».
 * @param {string} n Nombre completo.
 * @returns {string}
 */
const iniciales = (n) => n.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();

/**
 * Middleware que corre en TODA petición. Prepara las variables de las vistas (`icon`, `sprite`, `ruta`, `scripts`) y,
 * si la sesión tiene `uid`, consulta el usuario con sus permisos en la base de datos, de modo que un cambio de permisos
 * o una desactivación aplican de inmediato. Si el usuario ya no existe o está inactivo, destruye la sesión.
 * Efectos: `req.usuario` (objeto con id, nombre, rol, zona, permisos, debeCambiarClave…) o null;
 * `res.locals.usuario`, `res.locals.tiene(permiso)` y `res.locals.registra` (si puede registrar algún tipo).
 */
async function cargarUsuario(req, res, next) {
  try {
    res.locals.icon = icon;
    res.locals.sprite = SPRITE;
    res.locals.ruta = req.path;
    res.locals.scripts = [];
    req.usuario = null;
    res.locals.usuario = null;
    const uid = req.session && req.session.uid;
    if (uid) {
      const { rows } = await db.query(
        `SELECT u.id, u.nombre, u.usuario, u.correo, u.rol, u.zona_id, z.nombre AS zona, u.activo, u.debe_cambiar_clave,
                COALESCE(array_agg(p.permiso) FILTER (WHERE p.permiso IS NOT NULL), '{}') AS permisos
           FROM usuarios u
           LEFT JOIN zonas z ON z.id = u.zona_id
           LEFT JOIN usuario_permisos p ON p.usuario_id = u.id
          WHERE u.id = $1 GROUP BY u.id, z.nombre`, [uid]);
      const u = rows[0];
      if (!u || !u.activo) {
        await new Promise((ok) => req.session.destroy(ok));
      } else {
        // Sedes a las que tiene acceso (permisos sede_*). Sede activa: la que eligió con el selector de la barra superior si aún
        // la puede usar; si no, la primera a la que tiene acceso. Sin ninguna, sedeId queda null y no puede usar el aplicativo.
        const sedesPermitidas = (await db.query('SELECT id, nombre FROM sedes ORDER BY id')).rows.filter((s) => u.permisos.includes(permisoDeSede(s.nombre)));
        const activa = sedesPermitidas.find((s) => s.id === (req.session && req.session.sedeId)) || sedesPermitidas[0] || null;
        req.usuario = {
          id: u.id, nombre: u.nombre, usuario: u.usuario, correo: u.correo, rolCodigo: u.rol, rol: ROLES[u.rol].nombre,
          zonaId: u.zona_id, zona: u.zona || 'Todas', sedeId: activa && activa.id, sede: activa && activa.nombre, sedesPermitidas,
          permisos: u.permisos, iniciales: iniciales(u.nombre), debeCambiarClave: u.debe_cambiar_clave,
        };
        res.locals.usuario = req.usuario;
        res.locals.sedes = sedesPermitidas; // opciones del selector de sede de la barra superior
        res.locals.tiene = (p) => req.usuario.permisos.includes(p);
        res.locals.registra = req.usuario.permisos.some((p) => p.startsWith('registrar_'));
      }
    }
    next();
  } catch (err) { next(err); }
}

/** Indica si la respuesta debe ser JSON (ruta /api o Accept: application/json). @param {express.Request} req @returns {boolean} */
const quiereJson = (req) => req.path.startsWith('/api/') || req.get('accept') === 'application/json';

/**
 * Exige sesión iniciada. Sin sesión: 401 en JSON o redirección a /login. Con sesión pero con clave temporal pendiente
 * de cambiar: solo deja entrar a /cambiar-clave y /salir (403 en JSON o redirección a /cambiar-clave).
 */
function requerirLogin(req, res, next) {
  if (!req.usuario) {
    if (quiereJson(req)) return res.status(401).json({ error: 'Tu sesión expiró. Vuelve a ingresar.' });
    return res.redirect('/login');
  }
  if (req.usuario.debeCambiarClave && req.path !== '/cambiar-clave' && req.path !== '/salir') {
    if (quiereJson(req)) return res.status(403).json({ error: 'Debes cambiar tu contraseña antes de continuar.' });
    return res.redirect('/cambiar-clave');
  }
  // Sin acceso a ninguna sede no hay datos que mostrar: solo puede cerrar sesión o cambiar su clave.
  if (!req.usuario.sedeId && !['/salir', '/cambiar-clave'].includes(req.path)) {
    if (quiereJson(req)) return res.status(403).json({ error: 'No tienes acceso a ninguna sede. Pide al administrador que te la asigne.' });
    return res.status(403).render('auth/sin-sede', { titulo: 'Sin sede asignada', sinNav: true });
  }
  next();
}

/**
 * Fábrica de middleware: deja pasar solo si la persona tiene AL MENOS UNO de los permisos indicados
 * (códigos de `config/permisos.js`). Si no, responde 403 en JSON o la página «Acceso restringido».
 * @param {...string} permisos Códigos de permiso aceptados.
 * @returns {Function}
 */
const requerirPermiso = (...permisos) => (req, res, next) => {
  if (permisos.some((p) => req.usuario.permisos.includes(p))) return next();
  if (quiereJson(req)) return res.status(403).json({ error: 'No tienes permiso para esta acción.' });
  return vistaDatos(req, res, (err) => (err ? next(err) : res.status(403).render('acceso-restringido', { titulo: 'Acceso restringido', activo: '' })));
};

/**
 * Defensa contra CSRF (además de SameSite): toda petición que modifica datos (no GET/HEAD/OPTIONS) debe traer
 * `Origin` o `Referer` con el mismo host de la aplicación; si no, responde 403 «Petición rechazada.».
 * Por eso helmet usa Referrer-Policy «same-origin» (con «no-referrer» los formularios serían rechazados).
 */
function mismoOrigen(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origen = req.get('origin') || req.get('referer');
  let ok = false;
  try { ok = !!origen && new URL(origen).host === req.get('host'); } catch (_) { ok = false; }
  if (ok) return next();
  if (quiereJson(req)) return res.status(403).json({ error: 'Petición rechazada.' });
  return res.status(403).send('Petición rechazada.');
}

module.exports = { sesion, cargarUsuario, requerirLogin, requerirPermiso, mismoOrigen };
