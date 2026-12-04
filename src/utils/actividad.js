/**
 * @fileoverview Registro de actividad: guarda quién hizo qué y cuándo (accesos y cambios sensibles de usuarios y coordinadores)
 * y define los nombres que se muestran en la vista Actividad de Configuración. Registrar nunca debe romper la acción original.
 */
const db = require('../config/db');

/** Eventos registrados: código → texto visible y grupo (acceso o cambio) para filtrar. */
const EVENTOS = {
  ingreso: { texto: 'Ingreso', grupo: 'acceso' },
  ingreso_fallido: { texto: 'Intento fallido', grupo: 'acceso' },
  bloqueo: { texto: 'Bloqueo por intentos', grupo: 'acceso' },
  salida: { texto: 'Cierre de sesión', grupo: 'acceso' },
  clave_cambiada: { texto: 'Cambio de contraseña', grupo: 'acceso' },
  usuario_creado: { texto: 'Usuario creado', grupo: 'cambio' },
  usuario_editado: { texto: 'Usuario editado', grupo: 'cambio' },
  clave_restablecida: { texto: 'Clave restablecida', grupo: 'cambio' },
  coordinador_agregado: { texto: 'Coordinador agregado', grupo: 'cambio' },
  coordinador_estado: { texto: 'Coordinador activado/desactivado', grupo: 'cambio' },
};

/**
 * Guarda un evento. Si falla, solo lo deja en la consola: la acción que se estaba haciendo continúa.
 * @param {express.Request} req Petición (de ahí salen la IP y, si hay sesión, quién actúa).
 * @param {string} evento Clave de EVENTOS.
 * @param {object} [o]
 * @param {number|null} [o.usuarioId] Quién actúa; por defecto el usuario de la sesión.
 * @param {string} [o.usuario] Nombre de acceso a mostrar; por defecto el del usuario de la sesión.
 * @param {string} [o.detalle] Texto corto, p. ej. a qué cuenta afectó.
 * @returns {Promise<void>}
 */
async function registrar(req, evento, { usuarioId, usuario, detalle = '' } = {}) {
  try {
    const id = usuarioId !== undefined ? usuarioId : (req.usuario ? req.usuario.id : null);
    const texto = usuario || (req.usuario ? req.usuario.usuario || req.usuario.nombre : '') || '—';
    await db.query('INSERT INTO actividad (usuario_id, usuario_texto, evento, detalle, ip) VALUES ($1,$2,$3,$4,$5)',
      [id, String(texto).slice(0, 80), evento, String(detalle).slice(0, 300), String(req.ip || '').slice(0, 64)]);
  } catch (err) { console.error('No se pudo registrar la actividad:', err.message); }
}

module.exports = { registrar, EVENTOS };
