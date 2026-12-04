/**
 * @fileoverview Manejo de errores: respuesta 404 para rutas inexistentes y manejador final que responde JSON o una página según lo que pida el cliente, sin exponer detalles internos en producción.
 */

const env = require('../config/env');
const { vistaDatos } = require('../modules/datosApp');

/**
 * Indica si la respuesta debe ser JSON (rutas /api o petición con Accept: application/json) en vez de una página HTML.
 * @param {express.Request} req
 * @returns {boolean}
 */
const quiereJson = (req) => req.path.startsWith('/api/') || req.get('accept') === 'application/json';

/**
 * Responde con un error en el formato adecuado: JSON `{ error }` para la API, o la página `error` para el navegador
 * (dentro del menú si hay sesión; página sola si no la hay o si falla la carga de datos del menú).
 * @param {express.Request} req
 * @param {express.Response} res
 * @param {number} status Código HTTP.
 * @param {string} titulo Título de la página de error.
 * @param {string} mensaje Texto que ve la persona usuaria.
 */
function mostrar(req, res, status, titulo, mensaje) {
  if (quiereJson(req)) return res.status(status).json({ error: mensaje });
  const datos = { titulo, mensaje, activo: '' };
  // Con sesión se muestra dentro del menú; sin sesión (o si falla la carga de datos), página sola.
  if (!req.usuario) return res.status(status).render('error', { ...datos, sinNav: true });
  return vistaDatos(req, res, (err) => res.status(status).render('error', { ...datos, sinNav: !!err }));
}

/** Middleware final: toda ruta no registrada responde 404 «La página no existe». */
function notFound(req, res) {
  mostrar(req, res, 404, 'No encontrado', 'La página no existe.');
}

/**
 * Manejador central de errores de Express (4 parámetros). Calcula el código HTTP (500 si no hay uno válido),
 * registra en consola los errores 5xx y decide el mensaje: el de un `ErrorApp` se muestra siempre; cualquier otro
 * error solo se detalla fuera de producción (en producción dice «Intenta de nuevo más tarde.»).
 * @param {Error} err
 */
/** eslint-disable-next-line no-unused-vars */
function errorHandler(err, req, res, next) {
  const status = err.status && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error(err);
  const mensaje = err.publico || !env.isProduction ? err.message : 'Intenta de nuevo más tarde.';
  mostrar(req, res, status, status === 500 ? 'Ocurrió un error' : 'No se pudo completar', mensaje);
}

module.exports = { notFound, errorHandler };
