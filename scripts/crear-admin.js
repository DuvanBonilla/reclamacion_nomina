/**
 * @fileoverview Crea el primer administrador (o restablece su clave si ese usuario ya existe). Uso: `npm run crear-admin`.
 * Pide nombre, usuario y correo; genera una contraseña temporal que se muestra UNA sola vez y obliga a cambiarla al ingresar.
 */
const readline = require('readline/promises');
const { stdin: input, stdout: output } = require('process');
const { pool } = require('../src/config/db');
const { ROLES } = require('../src/config/permisos');
const auth = require('../src/modules/auth/auth.service');

/** Flujo del script: pregunta datos, valida, y crea o actualiza el administrador con todos los permisos en una transacción. */
async function main() {
  const rl = readline.createInterface({ input });
  const lineas = rl[Symbol.asyncIterator]();
  /**
   * Muestra una pregunta en consola y devuelve lo que se escriba, sin espacios sobrantes.
   * @param {string} texto
   * @returns {Promise<string>}
   */
  const preguntar = async (texto) => { output.write(texto); return String((await lineas.next()).value || '').trim(); };
  const nombre = await preguntar('Nombre completo: ');
  const usuario = await preguntar('Usuario de acceso: ');
  const correo = await preguntar('Correo: ');
  rl.close();
  if (!nombre || !/^[A-Za-z0-9._-]{3,40}$/.test(usuario) || !/^\S+@\S+\.\S+$/.test(correo)) {
    throw new Error('Datos inválidos: revisa el nombre, el usuario (3 a 40 caracteres) y el correo.');
  }
  const clave = auth.claveTemporal();
  const hash = await auth.hashear(clave);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO usuarios (nombre, usuario, correo, clave_hash, rol, debe_cambiar_clave) VALUES ($1,$2,$3,$4,'administrador',true)
       ON CONFLICT (lower(usuario)) DO UPDATE SET clave_hash = EXCLUDED.clave_hash, debe_cambiar_clave = true, activo = true
       RETURNING id`, [nombre, usuario, correo, hash]);
    await client.query('DELETE FROM usuario_permisos WHERE usuario_id = $1', [rows[0].id]);
    await client.query('INSERT INTO usuario_permisos (usuario_id, permiso) SELECT $1, unnest($2::text[])', [rows[0].id, ROLES.administrador.permisos]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally { client.release(); }
  console.log(`\nAdministrador "${usuario}" listo.\nContraseña temporal: ${clave}\nSe te pedirá cambiarla al ingresar.`);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => pool.end());
