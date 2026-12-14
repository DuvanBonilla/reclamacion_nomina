/**
 * @fileoverview Configuración de la aplicación leída de `.env` (ver `.env.example`).
 * La base de datos se configura con DB_URL (o, como respaldo, con DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASSWORD). Si falta, el proceso se detiene con un mensaje claro.
 * Exporta: puerto, modo producción, cookie segura, secreto de sesión, carpeta de adjuntos, conexión a PostgreSQL
 * y los datos de la API de Cargoplanner (URL, token, rutas, nombres de campos y minutos de caché).
 */
require('dotenv').config();
const path = require('path');

// Conexión a PostgreSQL: con DB_URL (cadena de conexión completa, p. ej. postgresql://usuario:clave@host:5432/base) basta esa variable.
// Si no existe, se usan las variables sueltas DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASSWORD (todas obligatorias en ese caso).
const usaUrl = Boolean(process.env.DB_URL && process.env.DB_URL.trim());
const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const missing = usaUrl ? [] : required.filter((k) => !process.env[k]);
if (missing.length) {
  throw new Error(`Falta DB_URL en .env (o, en su lugar, estas variables: ${missing.join(', ')}).`);
}

// Con `?sslmode=require` la librería pg (v8.2+) exige un certificado válido y rechaza el autofirmado de muchos hostings.
// Para que la URL funcione tal cual la entrega el proveedor, se le agrega por dentro `uselibpqcompat=true` (cifra sin validar el certificado, como psql).
// No toca el .env. Si la URL ya trae uselibpqcompat, o usa verify-ca/verify-full, se respeta tal cual.
function urlCompatible(url) {
  if (/[?&]uselibpqcompat=/i.test(url) || !/[?&]sslmode=(require|prefer|allow)(&|#|$)/i.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + 'uselibpqcompat=true';
}

/**
 * Subruta donde se publica la aplicación (BASE_PATH), p. ej. `/reclamacion_nomina` cuando Apache la sirve en
 * http://servidor/reclamacion_nomina/. Vacía o `/` = en la raíz del dominio. Se devuelve sin `/` al final.
 * @param {string} [valor]
 * @returns {string} '' o '/algo'
 */
function normalizarBase(valor) {
  const v = String(valor || '').trim().replace(/\/+$/, '');
  if (!v) return '';
  const base = v.startsWith('/') ? v : `/${v}`;
  if (!/^(\/[A-Za-z0-9_-]+)+$/.test(base)) throw new Error(`BASE_PATH inválido: "${valor}". Ejemplo válido: /reclamacion_nomina`);
  return base;
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  // Prefijo de todas las rutas (páginas, API, estáticos y cookie). '' en la raíz.
  basePath: normalizarBase(process.env.BASE_PATH),
  isProduction: process.env.NODE_ENV === 'production',
  // true cuando la app queda detrás de HTTPS (cookie "secure"); en local con http déjalo en false.
  cookieSegura: process.env.COOKIE_SEGURA === 'true',
  sessionSecret: process.env.SESSION_SECRET || '',
  uploadsDir: path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, '..', '..', 'uploads')),
  // Adjuntos en AWS S3 (opcional): solo se usa S3 si están las 4 variables S3REGION, S3KEY, S3SECRET y S3BUCKET; si falta alguna, los adjuntos siguen en disco (uploadsDir).
  // S3PREFIX es la carpeta dentro del bucket (por defecto "nomina_reclamo/") para no mezclarse con los archivos de otras aplicaciones.
  s3: {
    region: (process.env.S3REGION || '').trim(),
    key: (process.env.S3KEY || '').trim(),
    secret: (process.env.S3SECRET || '').trim(),
    bucket: (process.env.S3BUCKET || '').trim(),
    prefix: ((process.env.S3PREFIX || 'nomina_reclamo').trim().replace(/^\/+|\/+$/g, '') + '/').replace(/^\/$/, ''),
    activo: Boolean(process.env.S3REGION && process.env.S3KEY && process.env.S3SECRET && process.env.S3BUCKET),
  },
  db: usaUrl ? { connectionString: urlCompatible(process.env.DB_URL.trim()) } : {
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
