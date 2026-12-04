/**
 * @fileoverview Punto de entrada: valida la configuración mínima y levanta el servidor HTTP.
 * Se ejecuta con `npm start` (que antes corre las migraciones pendientes).
 */
const env = require('./config/env');

// La firma de sesiones solo hace falta al arrancar el servidor (no para migrate ni crear-admin).
if (env.sessionSecret.length < 32) {
  throw new Error('Falta SESSION_SECRET en .env (mínimo 32 caracteres). Ver .env.example.');
}
const app = require('./app');

const servidor = app.listen(env.port, (err) => {
  // Si no se pudo abrir el puerto (p. ej. ya está en uso) se avisa y se sale con código de falla, para que el supervisor lo note.
  if (err) { console.error(`No se pudo iniciar el servidor en el puerto ${env.port}:`, err.message); process.exit(1); }
  console.log(`Servidor en http://localhost:${env.port}`);
});

// Cierre ordenado: deja de aceptar conexiones, espera las que están en curso y cierra el pool de la base de datos.
let cerrando = false;
/**
 * Cierre ordenado: lo llaman las señales del sistema y los errores no capturados. Una sola vez; si algo no termina en 10 segundos, fuerza la salida.
 * @param {string} senal Nombre de la señal (SIGTERM, SIGINT…).
 */
function cerrar(senal) {
  if (cerrando) return;
  cerrando = true;
  console.log(`${senal} recibido: cerrando…`);
  setTimeout(() => process.exit(1), 10000).unref(); // si algo no termina en 10 s, se fuerza la salida
  // Un cierre por señal es normal (código 0); uno por error no capturado sale con código 1 para que el supervisor lo reconozca como falla.
  servidor.close(() => require('./config/db').pool.end().finally(() => process.exit(senal === 'uncaughtException' ? 1 : 0)));
}
process.on('SIGTERM', () => cerrar('SIGTERM'));
process.on('SIGINT', () => cerrar('SIGINT'));
// Una promesa sin capturar se registra y el servidor sigue; un error síncrono sin capturar deja el proceso en estado dudoso: se registra y se reinicia (el supervisor lo levanta).
process.on('unhandledRejection', (err) => console.error('Promesa rechazada sin capturar:', err));
process.on('uncaughtException', (err) => { console.error('ERROR GRAVE, el servidor se detiene (error no capturado):', err); cerrar('uncaughtException'); });
