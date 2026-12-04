/**
 * @fileoverview Pool de conexiones a PostgreSQL (librería `pg`, sin ORM) compartido por todos los módulos. Se importa como `db` y se usa con `db.query(sql, parametros)`.
 */

const { Pool } = require('pg');
const env = require('./env');

/** Pool de conexiones a PostgreSQL con los datos de `.env` (DB_URL, o DB_HOST, DB_PORT, DB_NAME, DB_USER y DB_PASSWORD). */
const pool = new Pool(env.db);
// Un error en una conexión inactiva (p. ej. PostgreSQL se reinició) no debe tumbar el proceso: se registra y el pool abre una conexión nueva.
pool.on('error', (err) => console.error('Error en una conexión inactiva de la base de datos:', err.message));

/**
 * Ejecuta una consulta parametrizada (los valores van en `params`, nunca concatenados al SQL).
 * @param {string} text Sentencia SQL con marcadores $1, $2…
 * @param {any[]} [params] Valores de los marcadores.
 * @returns {Promise<pg.QueryResult>} Resultado; las filas están en `.rows`.
 */
const query = (text, params) => pool.query(text, params);

/**
 * Ejecuta varias consultas como una sola transacción: si `fn` termina bien se confirma (COMMIT);
 * si lanza cualquier error se deshace todo (ROLLBACK) y el error se propaga. Siempre libera la conexión.
 * @param {Function} fn Recibe el cliente dedicado a la transacción; úsalo en lugar de `query`.
 * @returns {Promise<any>} Lo que devuelva `fn`.
 */
async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, withTransaction };
