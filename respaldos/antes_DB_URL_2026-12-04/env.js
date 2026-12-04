/**
 * @fileoverview Configuración de la aplicación leída de `.env` (ver `.env.example`).
 * Si falta alguna variable obligatoria de base de datos, el proceso se detiene con un mensaje claro.
 * Exporta: puerto, modo producción, cookie segura, secreto de sesión, carpeta de adjuntos, conexión a PostgreSQL
 * y los datos de la API de Cargoplanner (URL, token, rutas, nombres de campos y minutos de caché).
 */
require('dotenv').config();
const path = require('path');

const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  throw new Error(`Faltan variables en .env: ${missing.join(', ')}`);
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  isProduction: process.env.NODE_ENV === 'production',
  // true cuando la app queda detrás de HTTPS (cookie "secure"); en local con http déjalo en false.
  cookieSegura: process.env.COOKIE_SEGURA === 'true',
  sessionSecret: process.env.SESSION_SECRET || '',
  uploadsDir: path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads')),
  db: {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  },
  // API de Cargoplanner (solo lectura). Sin URL se usan datos de ejemplo para poder probar.
  cargoplanner: {
    url: (process.env.CARGOPLANNER_URL || '').replace(/\/$/, ''),
    // Acceso: con CARGOPLANNER_USUARIO y CARGOPLANNER_CLAVE el aplicativo inicia sesión solo y pide un token por sede (se renuevan solos).
    // CARGOPLANNER_TOKEN (token fijo) solo se usa si no hay usuario; caduca, así que sirve apenas para pruebas rápidas.
    usuario: process.env.CARGOPLANNER_USUARIO || '',
    clave: process.env.CARGOPLANNER_CLAVE || '',
    token: process.env.CARGOPLANNER_TOKEN || '',
    // Rutas, campos, sedes y caché no son secretos: están en src/config/cargoplanner.js.
    ...require('./cargoplanner'),
  },
};
