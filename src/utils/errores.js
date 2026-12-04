/**
 * @fileoverview Errores controlados de la aplicación (`ErrorApp`) y el envoltorio `asyncH` para rutas asíncronas.
 */

/**
 * Error controlado de la aplicación: lleva el código HTTP y un mensaje que SÍ es apto para mostrar a la persona usuaria
 * (el manejador de errores muestra el mensaje tal cual cuando `publico` es true, incluso en producción).
 */
class ErrorApp extends Error {
  /**
   * @param {number} status Código HTTP de la respuesta (400 datos inválidos, 403 sin permiso, 404 no existe, 409 conflicto de estado…).
   * @param {string} mensaje Texto en español que verá la persona usuaria.
   */
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
    this.publico = true;
  }
}
/**
 * Envuelve un controlador async de Express para que cualquier error (excepción o promesa rechazada)
 * llegue al manejador central de errores en vez de dejar la petición colgada.
 * @param {Function} fn Controlador async.
 * @returns {Function} Controlador listo para registrar en el router.
 */
const asyncH = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = { ErrorApp, asyncH };
