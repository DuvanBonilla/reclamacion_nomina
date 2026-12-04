/**
 * @fileoverview Aplica en orden alfabético los archivos db/migrations/*.sql que aún no se han ejecutado (`npm run migrate`; también corre en `prestart`).
 * Lleva el registro en la tabla `schema_migrations`; cada migración corre en su propia transacción junto con su registro.
 */
const fs = require('fs');
const path = require('path');
const { pool, withTransaction } = require('../src/config/db');

const dir = path.join(__dirname, '..', 'db', 'migrations');

/** Crea la tabla de control si falta, calcula las migraciones pendientes y las aplica una por una. */
async function main() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      nombre text PRIMARY KEY,
      aplicada_en timestamptz NOT NULL DEFAULT now()
    )`);

  const aplicadas = new Set(
    (await pool.query('SELECT nombre FROM schema_migrations')).rows.map((r) => r.nombre)
  );
  const pendientes = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && !aplicadas.has(f))
    .sort();

  if (!pendientes.length) {
    console.log('Sin migraciones pendientes.');
    return;
  }

  for (const archivo of pendientes) {
    const sql = fs.readFileSync(path.join(dir, archivo), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (nombre) VALUES ($1)', [archivo]);
    });
    console.log(`Aplicada: ${archivo}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
