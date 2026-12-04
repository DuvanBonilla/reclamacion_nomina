const bcrypt = require('bcryptjs');
const crypto = require('crypto');

/** @fileoverview Servicios de autenticación: hash y verificación de contraseñas (bcrypt), clave temporal y límite de intentos de ingreso. */
const COSTO = 12; // rondas de bcrypt
/** Hash de relleno para que una cuenta inexistente tarde lo mismo que una real al verificar. */
const HASH_FALSO = bcrypt.hashSync('relleno-no-valido', COSTO);

/** Genera el hash bcrypt de una contraseña. @param {string} clave @returns {Promise<string>} */
const hashear = (clave) => bcrypt.hash(clave, COSTO);
/**
 * Compara una contraseña con su hash. Si la cuenta no existe (hash vacío) compara contra un hash de relleno,
 * para que tarde lo mismo y no se pueda descubrir qué usuarios existen midiendo tiempos.
 * @param {string} clave
 * @param {string|undefined} hash
 * @returns {Promise<boolean>}
 */
const verificar = (clave, hash) => bcrypt.compare(clave, hash || HASH_FALSO);

/** Regla de contraseñas de `utils/validar` (devuelve mensaje de error o null). */
const validarClave = require('../../utils/validar').clave;

/**
 * Genera una contraseña temporal de 11 caracteres con generador criptográfico: sin caracteres que se confundan (0/O, 1/l/I),
 * empieza con letra y termina con dígito para cumplir siempre la regla «letras y números».
 * @returns {string}
 */
function claveTemporal() {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz', digitos = '23456789';
  /**
   * Elige al azar un carácter del conjunto con un generador seguro (crypto).
   * @param {string} set Caracteres posibles.
   * @returns {string}
   */
  const pick = (set) => set[crypto.randomInt(set.length)];
  /** Empieza con letra y termina con dígito para cumplir siempre la regla de combinación. */
  let c = pick(letras);
  for (let i = 0; i < 9; i += 1) c += pick(letras + digitos);
  return c + pick(digitos);
}

/** Límite de intentos fallidos por usuario+IP: 5 en 15 minutos (en memoria; suficiente para una sola instancia). */
const intentos = new Map();
const VENTANA = 15 * 60000, MAX = 5;
/**
 * Consulta si una llave «IP|usuario» está bloqueada por exceso de intentos.
 * @param {string} clave Llave del intento.
 * @returns {number} Minutos que faltan para reintentar (0 = no bloqueada).
 */
function bloqueado(clave) {
  const r = intentos.get(clave);
  if (!r) return 0;
  if (Date.now() - r.desde > VENTANA) { intentos.delete(clave); return 0; }
  return r.n >= MAX ? Math.ceil((VENTANA - (Date.now() - r.desde)) / 60000) : 0;
}
/** Registra un intento fallido para la llave (reinicia el conteo si la ventana de 15 minutos ya venció). @param {string} clave */
function fallo(clave) {
  const r = intentos.get(clave);
  if (!r || Date.now() - r.desde > VENTANA) intentos.set(clave, { n: 1, desde: Date.now() });
  else r.n += 1;
}
/** Borra los intentos fallidos de la llave (se llama tras un ingreso correcto). @param {string} clave */
const limpiar = (clave) => intentos.delete(clave);

module.exports = { hashear, verificar, validarClave, claveTemporal, bloqueado, fallo, limpiar };
