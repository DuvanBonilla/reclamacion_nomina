/**
 * @fileoverview Aplicación Express: seguridad (helmet), archivos estáticos, sesión, usuario actual, control de origen y rutas.
 * El ORDEN importa: las rutas públicas (login) van antes de `requerirLogin`; el resto exige sesión.
 */
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const db = require('./config/db');
const env = require('./config/env');
const { sesion, cargarUsuario, requerirLogin, mismoOrigen } = require('./middlewares/auth');
const { notFound, errorHandler } = require('./middlewares/errorHandler');
const authRoutes = require('./modules/auth/auth.routes');
const inicioRoutes = require('./modules/inicio/inicio.routes');
const novedadesRoutes = require('./modules/novedades/novedades.routes');
const exportarRoutes = require('./modules/exportar/exportar.routes');
const usuariosRoutes = require('./modules/usuarios/usuarios.routes');
const ayudaRoutes = require('./modules/ayuda/ayuda.routes');

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
if (env.cookieSegura) app.set('trust proxy', 1);

// "upgrade-insecure-requests" solo tiene sentido detrás de HTTPS; con http (red interna) rompería los estilos.
// Referrer-Policy same-origin: con "no-referrer" el navegador envía Origin: null y el control anti-CSRF rechazaría los formularios.
app.use(helmet({ referrerPolicy: { policy: 'same-origin' }, contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'upgrade-insecure-requests': env.cookieSegura ? [] : null } } }));
// no-cache: el navegador revalida en cada carga, así no queda con JS/CSS viejos tras una actualización.
app.use('/static', express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

// Las páginas (no los archivos estáticos) nunca se guardan en caché: con el botón «atrás» el navegador las pide
// de nuevo, así no se muestra el login a quien ya inició sesión ni datos de una sesión ya cerrada.
app.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

/** GET /salud: comprueba que el servidor y la base de datos responden (para monitoreo). */
app.get('/salud', async (req, res, next) => {
  try {
    await db.query('SELECT 1');
    res.json({ estado: 'ok' });
  } catch (err) {
    next(err);
  }
});

// Exportar a Excel envía la lista de ids de todo lo filtrado (hasta 100.000 novedades, para auditorías): esa ruta acepta hasta 1 MB.
// Va antes del lector general, que ya no vuelve a leer un cuerpo que se leyó aquí; las demás rutas siguen con el límite de 100 KB.
app.use('/exportar', express.urlencoded({ extended: false, limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(express.json({ limit: '100kb' }));
app.use(sesion);
app.use(cargarUsuario);
app.use(mismoOrigen);

app.use('/', authRoutes);
app.use(requerirLogin);
app.use('/', inicioRoutes);
app.use('/', novedadesRoutes);
app.use('/', exportarRoutes);
app.use('/', usuariosRoutes);
app.use('/', ayudaRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
