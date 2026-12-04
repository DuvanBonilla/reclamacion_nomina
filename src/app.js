/**
 * @fileoverview Aplicación Express: seguridad (helmet), archivos estáticos, sesión, usuario actual, control de origen y rutas.
 * El ORDEN importa: las rutas públicas (login) van antes de `requerirLogin`; el resto exige sesión.
 * Todo cuelga de un router montado en BASE_PATH (p. ej. /reclamacion_nomina), así la app puede publicarse en una subruta.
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
const base = env.basePath;

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
if (env.cookieSegura) app.set('trust proxy', 1);

// "upgrade-insecure-requests" solo tiene sentido detrás de HTTPS; con http (red interna) rompería los estilos.
// Referrer-Policy same-origin: con "no-referrer" el navegador envía Origin: null y el control anti-CSRF rechazaría los formularios.
app.use(helmet({ referrerPolicy: { policy: 'same-origin' }, contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'upgrade-insecure-requests': env.cookieSegura ? [] : null } } }));

// Subruta: las vistas usan `base` en enlaces y formularios, y toda redirección a una ruta absoluta («/login») se prefija sola.
app.use((req, res, next) => {
  res.locals.base = base;
  const redirigir = res.redirect.bind(res);
  res.redirect = (a, b) => {
    const [status, url] = typeof a === 'number' ? [a, b] : [302, a];
    const destino = typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? base + url : url;
    return redirigir(status, destino);
  };
  next();
});

const rutas = express.Router();

// no-cache: el navegador revalida en cada carga, así no queda con JS/CSS viejos tras una actualización.
rutas.use('/static', express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

// Las páginas (no los archivos estáticos) nunca se guardan en caché: con el botón «atrás» el navegador las pide
// de nuevo, así no se muestra el login a quien ya inició sesión ni datos de una sesión ya cerrada.
rutas.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

/** GET /salud: comprueba que el servidor y la base de datos responden (para monitoreo). */
rutas.get('/salud', async (req, res, next) => {
  try {
    await db.query('SELECT 1');
    res.json({ estado: 'ok' });
  } catch (err) {
    next(err);
  }
});

// Exportar a Excel envía la lista de ids de todo lo filtrado (hasta 100.000 novedades, para auditorías): esa ruta acepta hasta 1 MB.
// Va antes del lector general, que ya no vuelve a leer un cuerpo que se leyó aquí; las demás rutas siguen con el límite de 100 KB.
rutas.use('/exportar', express.urlencoded({ extended: false, limit: '1mb' }));
rutas.use(express.urlencoded({ extended: false }));
rutas.use(express.json({ limit: '100kb' }));
rutas.use(sesion);
rutas.use(cargarUsuario);
rutas.use(mismoOrigen);

rutas.use('/', authRoutes);
rutas.use(requerirLogin);
rutas.use('/', inicioRoutes);
rutas.use('/', novedadesRoutes);
rutas.use('/', exportarRoutes);
rutas.use('/', usuariosRoutes);
rutas.use('/', ayudaRoutes);

rutas.use(notFound);
rutas.use(errorHandler);

app.use(base || '/', rutas);

// Con subruta, cualquier dirección fuera de ella (p. ej. «/» al probar en local) lleva al inicio de la app.
if (base) app.use((req, res) => res.redirect('/'));

module.exports = app;
