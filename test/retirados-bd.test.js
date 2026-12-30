// Casilla «Incluir retirados» sobre la base reclamos_nomina_pruebas_limpia (requiere la 027).
//
//   node --test test/retirados-bd.test.js
//
// Mismo arranque que normalizacion.test.js: una sola transacción que termina en ROLLBACK; Cargoplanner es el catálogo simulado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE_DATOS = 'reclamos_nomina_pruebas_limpia';

// ─── Entorno aislado: se fija ANTES de cargar cualquier módulo de src ───
require('dotenv').config({ quiet: true });
if (process.env.DB_URL && process.env.DB_URL.trim()) { // DB_URL manda sobre DB_NAME: se pasa a variables sueltas y se anula
  const u = new URL(process.env.DB_URL.trim());
  Object.assign(process.env, { DB_HOST: u.hostname, DB_PORT: u.port || '5432', DB_USER: decodeURIComponent(u.username), DB_PASSWORD: decodeURIComponent(u.password) });
}
const CARPETA = fs.mkdtempSync(path.join(os.tmpdir(), 'nomina-retirados-'));
Object.assign(process.env, {
  DB_NAME: BASE_DATOS, DB_URL: '', S3BUCKET: '', S3KEY: '', S3SECRET: '', S3REGION: '',
  CARGOPLANNER_URL: '', CARGOPLANNER_USUARIO: '', CARGOPLANNER_CLAVE: '', CARGOPLANNER_TOKEN: '',
  DATOS_PRUEBA: 'true', UPLOADS_DIR: CARPETA,
});

const src = (p) => path.join(__dirname, '..', 'src', p);
const hayConexion = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD'].every((k) => process.env[k]);

let db, svc, repo, exportar, ExcelJS, datosApp;
let cliente; // único cliente: su transacción se deshace al final
let conectar; // pool.connect original (conexión aparte para comprobar que no quedan datos)
let motivo = hayConexion ? '' : 'No hay datos de conexión a PostgreSQL (.env).';
let antes; // foto de las tablas antes de empezar
let U; // usuarios armados desde la base
const LUGAR = {}; // sede -> { zona, subzona, coordinadorId }

/** Cédula inventada del catálogo simulado. */
const cedulaDe = (codigo) => `99887${codigo}`;

/** Foto de todas las tablas: cantidad y huella del contenido (sesiones solo cantidad: un servidor abierto las refresca). */
async function foto() {
  const c = await conectar();
  try {
    const tablas = (await c.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")).rows.map((r) => r.tablename);
    const res = {};
    for (const t of tablas) {
      const huella = t === 'sesiones' ? "''" : "md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), ''))";
      res[t] = (await c.query(`SELECT count(*)::int AS n, ${huella} AS h FROM "${t}" x`)).rows[0];
    }
    return res;
  } finally { c.release(); }
}

/** Ejecuta en orden (una a la vez) lo que se le entregue: el código hace consultas en paralelo y aquí hay un solo cliente. */
const enFila = () => { let cola = Promise.resolve(); return (fn) => { const r = cola.then(fn); cola = r.catch(() => {}); return r; }; };
const turno = enFila();
let sp = 0;
/** Ejecuta fn entre SAVEPOINT y RELEASE; si falla, vuelve al punto. */
async function conPunto(fn) {
  const n = `p${++sp}`;
  await cliente.query(`SAVEPOINT ${n}`);
  try {
    const r = await fn();
    await cliente.query(`RELEASE SAVEPOINT ${n}`);
    return r;
  } catch (err) {
    await cliente.query(`ROLLBACK TO SAVEPOINT ${n}`);
    await cliente.query(`RELEASE SAVEPOINT ${n}`);
    throw err;
  }
}
const consulta = (text, params) => turno(() => conPunto(() => cliente.query(text, params)));
/** Imita withTransaction: al «confirmar» también comprueba las llaves diferidas (adjuntos -> grupo), como haría el COMMIT real. */
const transaccion = (fn) => turno(() => conPunto(async () => {
  const fila = enFila();
  const c = { query: (text, params) => fila(() => cliente.query(text, params)) };
  const r = await fn(c);
  await cliente.query('SET CONSTRAINTS adjuntos_grupo_fkey IMMEDIATE');
  await cliente.query('SET CONSTRAINTS adjuntos_grupo_fkey DEFERRED');
  return r;
}));
const filas = async (sql, params) => (await consulta(sql, params)).rows;
test.before(async () => {
  if (motivo) return;
  // Cédulas inventadas para el catálogo simulado (solo en memoria de este proceso).
  require(src('modules/cargoplanner/datos-prueba.js')).trabajadores.forEach((t) => { t.cedula = cedulaDe(t.codigo); });
  db = require(src('config/db.js'));
  conectar = db.pool.connect.bind(db.pool);
  try {
    cliente = await conectar();
  } catch (err) {
    if (err.code === '3D000') { motivo = `No existe la base ${BASE_DATOS}.`; return; }
    throw err;
  }
  const actual = (await cliente.query('SELECT current_database() AS d')).rows[0].d;
  assert.equal(actual, BASE_DATOS, `Base equivocada (${actual}): se aborta.`);
  const m = await cliente.query("SELECT 1 FROM schema_migrations WHERE nombre = '027_evento_resumen.sql'");
  assert.equal(m.rowCount, 1, 'La migración 027 no está aplicada: se aborta.');
  antes = await foto();
  await cliente.query('BEGIN');

  // Desde aquí nada de src puede usar otra conexión.
  db.query = consulta;
  db.withTransaction = transaccion;
  db.pool.query = consulta;
  db.pool.connect = async () => { throw new Error('La prueba no permite abrir otra conexión.'); };

  svc = require(src('modules/novedades/novedades.service.js'));
  repo = require(src('modules/novedades/novedades.repo.js'));
  exportar = require(src('modules/exportar/exportar.routes.js')).stack.find((l) => l.route && l.route.path === '/exportar').route.stack[0].handle;
  ExcelJS = require('exceljs');
  datosApp = require(src('modules/datosApp.js')).datosApp;

  const sedes = await filas('SELECT id, nombre FROM sedes ORDER BY id');
  for (const s of sedes) {
    const sub = (await filas('SELECT nombre FROM subzonas WHERE sede_id = $1 ORDER BY id LIMIT 1', [s.id]))[0];
    const coord = (await filas('SELECT id FROM coordinadores WHERE sede_id = $1 AND activo ORDER BY id LIMIT 1', [s.id]))[0];
    assert.ok(sub && coord, `La sede ${s.nombre} necesita una zona específica y un coordinador activo.`);
    LUGAR[s.nombre] = { id: s.id, zona: s.nombre, subzona: sub.nombre, coordinadorId: coord.id };
  }
  const usuarios = await filas(
    `SELECT u.id, u.nombre, u.rol, u.sede_id, COALESCE(array_agg(p.permiso) FILTER (WHERE p.permiso IS NOT NULL), '{}') AS permisos
       FROM usuarios u LEFT JOIN usuario_permisos p ON p.usuario_id = u.id WHERE u.activo GROUP BY u.id ORDER BY u.id`);
  const armar = (rol, sede) => {
    const u = usuarios.find((x) => x.rol === rol && (!x.sede_id || x.sede_id === LUGAR[sede].id));
    assert.ok(u, `No hay un usuario activo con rol ${rol} para ${sede}.`);
    return { id: u.id, nombre: u.nombre, rolCodigo: rol, zonaId: u.sede_id, zona: u.sede_id ? sede : 'Todas', sedeId: LUGAR[sede].id, sede, permisos: u.permisos };
  };
  U = {
    admin: armar('administrador', 'Urabá'), adminSM: armar('administrador', 'Santa Marta'),
    costos: armar('costos', 'Urabá'), nomina: armar('nomina', 'Urabá'), coordinador: armar('coordinador', 'Santa Marta'),
  };
});

test.after(async () => {
  if (cliente) { await cliente.query('ROLLBACK').catch(() => {}); cliente.release(); }
  if (db) await db.pool.end();
  fs.rmSync(CARPETA, { recursive: true, force: true });
});

const caso = (nombre, fn) => test(nombre, { timeout: 60000 }, async (t) => (motivo ? t.skip(motivo) : fn(t)));
const rechaza = (promesa, estado, patron) => assert.rejects(promesa, (e) => {
  assert.equal(e.status, estado, e.message);
  if (patron) assert.match(e.message, patron);
  return true;
});
/** La base (no la app) debe rechazar la sentencia con una restricción o trigger. */
const rechazaBase = (sql, params) => assert.rejects(consulta(sql, params), (e) => {
  assert.equal(e.code, '23514', `${e.code} ${e.message}`);
  return true;
});

const S1 = '4463', S2 = '4464';
const novedad = (sede, grupos, extra = {}) => ({
  fecha: '2026-01-15', zona: LUGAR[sede].zona, subzona: LUGAR[sede].subzona, coordinadorId: LUGAR[sede].coordinadorId,
  descripcion: 'prueba de normalización', grupos, ...extra,
});
const saldo = (codigo, valor = 1000, extra = {}) => ({ codigo, unidad: 'Jornal', cantidad: 1, valor, ...extra });
const grupo = (tipo, detalles, extra = {}) => ({ tipo, servicios: [S1], adjuntos: [], detalles, ...extra });
const faltante = (...codigos) => grupo('faltante', codigos.map((c) => saldo(c)));
const sale = (codigo, extra) => ({ sentido: 'sale', codigo, servicio: S1, ...extra });
const entra = (codigo, extra) => ({ sentido: 'entra', codigo, servicio: S1, ...extra });
const pdf = (indice, nombre) => { const buffer = Buffer.from(`%PDF-1.4 ${nombre}`); return { fieldname: `archivos_${indice}`, originalname: nombre, size: buffer.length, buffer }; };
const codigos = (g) => g.detalles.map((d) => d.cod).sort();

/** Nombres y servicios de lo que entrega repo.listar deben ser los de las tablas maestras. */
async function verificarNombres(novedades) {
  const trab = new Map((await filas('SELECT codigo, nombre FROM trabajadores')).map((r) => [r.codigo, r.nombre]));
  const serv = new Map((await filas('SELECT codigo, nombre FROM servicios')).map((r) => [r.codigo, r.nombre]));
  let detalles = 0;
  for (const n of novedades) {
    for (const g of n.grupos) {
      assert.ok(g.servicios.length, `Novedad ${n.id}: grupo ${g.numero} sin servicios`);
      for (const c of g.servicios) {
        assert.ok(n.nombresServicio[c], `Novedad ${n.id}: servicio ${c} sin nombre`);
        assert.equal(n.nombresServicio[c], serv.get(c));
      }
      for (const d of g.detalles) {
        assert.ok(d.trabajador, `Novedad ${n.id}: trabajador ${d.cod} sin nombre`);
        assert.equal(d.trabajador, trab.get(d.cod));
        assert.ok(g.servicios.includes(d.servicio));
        detalles += 1;
      }
    }
  }
  return detalles;
}

/** Llama al manejador de POST /exportar y devuelve las hojas como arreglos de objetos {encabezado: valor}. */
async function excel(usuario, body) {
  let estado = 200, contenido;
  const res = { set() { return this; }, status(s) { estado = s; return this; }, send(x) { contenido = x; return this; } };
  let error;
  await exportar({ usuario, body }, res, (e) => { error = e; });
  if (error) throw error;
  assert.equal(estado, 200, String(contenido));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(contenido);
  return Object.fromEntries(wb.worksheets.map((ws) => {
    const cab = ws.getRow(1).values;
    const datos = [];
    for (let i = 2; i <= ws.rowCount; i++) {
      const v = ws.getRow(i).values;
      if (!v.length) break; // después de la fila en blanco vienen los totales
      datos.push(Object.fromEntries(cab.map((c, k) => [c, v[k] ?? null]).filter(([c]) => c)));
    }
    return [ws.name, datos];
  }));
}

const RET = '7901', CEDULA = '900007901';
const soloConsulta = (u) => ({ ...u, permisos: u.permisos.filter((p) => !p.startsWith('registrar_')) });
let creada;

caso('1) se registra un retirado y queda en trabajadores con su cédula', async () => {
  creada = await svc.crear(U.costos, novedad('Urabá', [faltante(RET)]), []);
  assert.equal(creada.grupos[0].detalles[0].trabajador, 'Ramiro Retirado');
  assert.equal(creada.grupos[0].detalles[0].cedula, CEDULA);
  const [t] = await filas('SELECT cedula FROM trabajadores WHERE codigo = $1', [RET]);
  assert.equal(t.cedula, CEDULA);
});

caso('2) al editar se conserva el retirado y se puede agregar otro', async () => {
  const n = await svc.editar(U.costos, creada.id, novedad('Urabá', [faltante(RET, '7902')], { version: creada.version }), []);
  assert.deepEqual(codigos(n.grupos[0]), [RET, '7902']);
});

caso('3) exportar por cédula del retirado devuelve su fila', async () => {
  const libro = await excel(U.costos, { modo: 'trabajadores', ids: String(creada.id), q: CEDULA });
  assert.equal(libro.Trabajadores.length, 1);
  assert.ok(Object.values(libro.Trabajadores[0]).includes(RET));
});

caso('4) datosApp solo entrega los retirados a quien puede registrar', async () => {
  const con = await datosApp(U.costos), sin = await datosApp(soloConsulta(U.costos));
  assert.deepEqual(con.trabajadoresRetirados.map((t) => t.cod), ['7901', '7902']);
  assert.deepEqual(sin.trabajadoresRetirados, []);
  assert.deepEqual(con.trabajadores, sin.trabajadores);
});

caso('al final no queda ningún dato: ROLLBACK y tablas iguales que al inicio', async () => {
  await cliente.query('ROLLBACK');
  assert.deepEqual(await foto(), antes);
});
