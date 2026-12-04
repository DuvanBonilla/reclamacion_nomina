/**
 * @fileoverview Validadores compartidos. Cada uno devuelve el valor ya limpio o lanza un ErrorApp 400 con un mensaje apto para mostrar.
 */
const { ErrorApp } = require('./errores');

/** Crea un ErrorApp 400 con el mensaje dado (se usa como `throw bad('…')`). @param {string} msg @returns {ErrorApp} */
const bad = (msg) => new ErrorApp(400, msg);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/; // permite salto de línea y tabulación

/** Fecha de hoy en Bogotá (UTC-5) en formato AAAA-MM-DD; es la «hoy» que usa toda la aplicación. @returns {string} */
const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

/**
 * Exige un objeto JSON plano (no null, no arreglo).
 * @param {any} v Valor recibido.
 * @param {string} campo Nombre para el mensaje de error.
 * @returns {object} El mismo objeto.
 */
function objeto(v, campo) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad(`${campo}: formato no válido.`);
  return v;
}

/**
 * Exige un arreglo con cantidad de elementos dentro de [min, max]. `undefined`/`null` se tratan como lista vacía.
 * @param {any} v Valor recibido.
 * @param {{campo: string, min: (number|undefined), max: (number|undefined)}} opciones Nombre para el mensaje y límites.
 * @returns {any[]} El arreglo (o [] si no venía).
 */
function lista(v, { campo, min = 0, max = Infinity }) {
  if (v === undefined || v === null) v = [];
  if (!Array.isArray(v)) throw bad(`${campo}: formato no válido.`);
  if (v.length < min) throw bad(`${campo}: agrega al menos ${min}.`);
  if (v.length > max) throw bad(`${campo}: máximo ${max}.`);
  return v;
}

/**
 * Texto limpio: solo acepta cadenas, las recorta, rechaza caracteres de control y controla el largo.
 * @param {any} v Valor recibido (cadena, undefined o null).
 * @param {{campo: string, min: (number|undefined), max: (number|undefined), obligatorio: (boolean|undefined), unaLinea: (boolean|undefined)}} o
 *   `unaLinea` colapsa espacios y saltos en un solo espacio; `obligatorio` rechaza el vacío.
 * @returns {string} Texto recortado ('' si estaba vacío y no era obligatorio).
 */
function texto(v, { campo, min = 0, max, obligatorio = false, unaLinea = false }) {
  if (v !== undefined && v !== null && typeof v !== 'string') throw bad(`${campo}: formato no válido.`);
  let s = (v || '').trim();
  if (unaLinea) s = s.replace(/\s+/g, ' ');
  if (CONTROL.test(s)) throw bad(`${campo} contiene caracteres no permitidos.`);
  if (!s && obligatorio) throw bad(`${campo} es obligatorio.`);
  if (s && s.length < min) throw bad(`${campo} debe tener al menos ${min} caracteres.`);
  if (max && s.length > max) throw bad(`${campo} no puede superar ${max} caracteres.`);
  return s;
}

/**
 * Fecha AAAA-MM-DD que exista en el calendario (rechaza 2026-02-31, porque reconstruye la fecha y la compara).
 * @param {any} v Valor recibido.
 * @param {{campo: (string|undefined), desde: (string|undefined), hasta: (string|undefined), noFutura: (boolean|undefined)}} [o]
 *   `desde`/`hasta` en AAAA-MM-DD (inclusive); `noFutura` rechaza fechas posteriores a hoy en Bogotá.
 * @returns {string} La misma fecha.
 */
function fechaISO(v, { campo = 'La fecha', desde, hasta, noFutura = false } = {}) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad(`${campo} no es válida.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw bad(`${campo} no es una fecha real del calendario.`);
  if (desde && v < desde) throw bad(`${campo} no puede ser anterior al ${desde.split('-').reverse().join('/')}.`);
  if (hasta && v > hasta) throw bad(`${campo} no puede ser posterior al ${hasta.split('-').reverse().join('/')}.`);
  if (noFutura && v > hoyBogota()) throw bad(`${campo} no puede ser una fecha futura.`);
  return v;
}

/**
 * Identificador numérico entero positivo, que puede llegar como número o como texto de solo dígitos (de la URL o del cuerpo).
 * @param {any} v
 * @param {string} [campo]
 * @returns {number}
 */
function id(v, campo = 'El identificador') {
  const n = typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : v;
  if (!Number.isSafeInteger(n) || n < 1) throw bad(`${campo}: formato no válido.`);
  return n;
}

/** Valor monetario máximo aceptado (cabe en la columna numeric(14,2)). */
const MAX_VALOR = 999999999999.99; // 12 enteros + 2 decimales: cabe en numeric(14,2)
/** Número desde un número o un texto con punto o coma decimal; NaN si no es numérico. @param {any} v @returns {number} */
const aNumero = (v) => (typeof v === 'number' ? v : (typeof v === 'string' && /^\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(',', '.')) : NaN));

/**
 * Dinero en pesos colombianos: número (o texto con punto/coma decimal) mayor que cero, máximo 2 decimales y ≤ MAX_VALOR.
 * @param {any} v
 * @param {string} campo Nombre para el mensaje de error.
 * @returns {number} Valor redondeado a 2 decimales.
 */
function dinero(v, campo) {
  const n = aNumero(v);
  if (!Number.isFinite(n) || n <= 0 || n > MAX_VALOR) throw bad(`${campo} debe ser un número mayor que cero.`);
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) throw bad(`${campo} admite máximo 2 decimales.`);
  return Math.round(n * 100) / 100;
}

/**
 * Cantidad de unidades de pago (jornales, horas, cajas): mayor que cero, máximo 4 decimales y ≤ 99.999.999 (columna numeric(12,4)).
 * @param {any} v Número o texto con punto/coma decimal.
 * @param {string} campo Nombre para el mensaje de error.
 * @returns {number}
 */
function cantidad(v, campo) {
  const n = aNumero(v);
  if (!Number.isFinite(n) || n <= 0 || n > 99999999) throw bad(`${campo} debe ser un número mayor que cero.`);
  // Los decimales se cuentan en el texto del número (multiplicar por 10000 acumularía error de coma flotante).
  const decimales = (String(typeof v === 'string' ? v.trim().replace(',', '.') : v).split('.')[1] || '').length;
  if (decimales > 4) throw bad(`${campo} admite máximo 4 decimales.`);
  return Math.round(n * 10000) / 10000;
}

/** Correo obligatorio (≤160), en minúsculas y con forma usuario@dominio.ext. @param {any} v @returns {string} */
function correo(v) {
  const s = texto(v, { campo: 'El correo', obligatorio: true, max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) throw bad('Escribe un correo válido.');
  return s;
}

/** Usuario de acceso: 3 a 40 caracteres entre letras, números, punto, guion y guion bajo. @param {any} v @returns {string} */
function usuario(v) {
  const s = texto(v, { campo: 'El usuario', obligatorio: true });
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(s)) throw bad('El usuario debe tener entre 3 y 40 caracteres: letras, números, punto, guion o guion bajo.');
  return s;
}

/**
 * Nombre de persona (3 a 120): letras con tildes, espacios, punto, apóstrofe y guion; sin números ni símbolos raros.
 * @param {any} v
 * @param {string} [campo]
 * @returns {string} Nombre con espacios normalizados.
 */
function nombrePersona(v, campo = 'El nombre') {
  const s = texto(v, { campo, obligatorio: true, min: 3, max: 120, unaLinea: true });
  if (!/^[\p{L}][\p{L}\p{M}.'’ -]*$/u.test(s)) throw bad(`${campo} solo admite letras, espacios, punto, apóstrofe y guion.`);
  return s;
}

/**
 * Regla de contraseñas: 8 a 72 caracteres, con letras y números, sin espacios.
 * OJO: a diferencia de los otros validadores NO lanza error; devuelve el mensaje de la primera regla incumplida o null si es válida.
 * @param {any} v
 * @returns {string|null}
 */
function clave(v) {
  if (typeof v !== 'string' || v.length < 8) return 'La contraseña debe tener al menos 8 caracteres.';
  if (v.length > 72) return 'La contraseña no puede superar 72 caracteres.';
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) return 'La contraseña debe combinar letras y números.';
  if (/\s/.test(v)) return 'La contraseña no puede tener espacios.';
  return null;
}

module.exports = { cantidad, bad, hoyBogota, objeto, lista, texto, fechaISO, id, dinero, correo, usuario, nombrePersona, clave };
