// Pruebas de integración de la normalización (migraciones 025 y 026) sobre la base reclamos_nomina_pruebas_limpia.
//
//   node --test test/normalizacion.test.js
//
// Solo usan esa base (el nombre está fijo aquí) y los datos de conexión del .env. No necesitan servidor ni contraseñas de usuarios:
// llaman a los servicios con usuarios armados desde las filas de la base. Todo ocurre dentro de UNA transacción que termina en ROLLBACK:
// db.query y db.withTransaction se sustituyen por un único cliente con SAVEPOINTs. Lo único que no se deshace es el avance de las
// secuencias (los próximos ids saltan algunos números). Cargoplanner es el catálogo simulado y los adjuntos van a una carpeta temporal.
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
const CARPETA = fs.mkdtempSync(path.join(os.tmpdir(), 'nomina-normalizacion-'));
Object.assign(process.env, {
  DB_NAME: BASE_DATOS, DB_URL: '', S3BUCKET: '', S3KEY: '', S3SECRET: '', S3REGION: '',
  CARGOPLANNER_URL: '', CARGOPLANNER_USUARIO: '', CARGOPLANNER_CLAVE: '', CARGOPLANNER_TOKEN: '',
  DATOS_PRUEBA: 'true', UPLOADS_DIR: CARPETA,
});

const src = (p) => path.join(__dirname, '..', 'src', p);
const hayConexion = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD'].every((k) => process.env[k]);

let db, svc, repo, exportar, ExcelJS;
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
  const m = await cliente.query("SELECT 1 FROM schema_migrations WHERE nombre = '026_normalizacion.sql'");
  assert.equal(m.rowCount, 1, 'La migración 026 no está aplicada: se aborta.');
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

caso('1) las novedades existentes se listan con nombres de trabajador y servicio iguales a las tablas maestras', async () => {
  let total = 0, detalles = 0;
  for (const u of [U.admin, U.adminSM]) {
    const lista = await repo.listar(u);
    const [{ n }] = await filas('SELECT count(*)::int AS n FROM novedades n JOIN subzonas s ON s.id = n.subzona_id WHERE s.sede_id = $1', [u.sedeId]);
    assert.equal(lista.length, n);
    total += lista.length;
    detalles += await verificarNombres(lista);
  }
  const [{ n }] = await filas('SELECT (SELECT count(*) FROM cambios)::int + (SELECT count(*) FROM saldos)::int AS n');
  assert.equal(detalles, n, 'Cada fila de cambios y saldos debe salir en la lista');
  assert.ok(total > 0, 'La base no tiene novedades existentes que comprobar');
});

caso('2) cambio de personal ligado 1 a 1 y 1 a varios, y saldo faltante', async () => {
  const n = await svc.crear(U.admin, novedad('Urabá', [
    grupo('cambio', [sale('7001', { vinculo: 1, valor: 50000 }), entra('7002', { vinculo: 1, valor: 50000 })]),
    grupo('cambio', [sale('7003', { vinculo: 1, valor: 100000 }), entra('7004', { vinculo: 1, valor: 60000 }), entra('7005', { vinculo: 1, valor: 40000 })]),
    grupo('faltante', [saldo('7006', 80000, { comentario: 'falta un jornal' })], { servicios: [S2] }),
  ]), []);
  assert.equal(n.estado, 'pendiente_costos');
  assert.deepEqual(n.grupos.map((g) => g.tipo), ['cambio', 'cambio', 'faltante']);
  const ver = (g) => g.detalles.map((d) => [d.cod, d.sentido, d.vinculo, d.valor]);
  assert.deepEqual(ver(n.grupos[0]), [['7001', 'sale', 1, 50000], ['7002', 'entra', 1, 50000]]);
  assert.deepEqual(ver(n.grupos[1]), [['7003', 'sale', 1, 100000], ['7004', 'entra', 1, 60000], ['7005', 'entra', 1, 40000]]);
  assert.deepEqual([n.grupos[2].detalles[0].cod, n.grupos[2].detalles[0].valor, n.grupos[2].detalles[0].comentario], ['7006', 80000, 'falta un jornal']);
  assert.equal(n.grupos[0].detalles[0].trabajador, 'Didier Noriega');
  assert.equal(n.nombresServicio[S2], 'Cargue banano');
  assert.equal((await verificarNombres([n])), 6);
  const [t] = await filas("SELECT cedula FROM trabajadores WHERE codigo = '7001'");
  assert.equal(t.cedula, cedulaDe('7001'));
  // Partes que no suman lo de quien sale: no se guarda nada.
  const [antesN] = await filas('SELECT count(*)::int AS n FROM novedades');
  await rechaza(svc.crear(U.admin, novedad('Urabá', [grupo('cambio', [sale('7001', { vinculo: 1, valor: 100 }), entra('7002', { vinculo: 1, valor: 90 })])]), []), 400, /sumar el mismo valor/);
  assert.deepEqual((await filas('SELECT count(*)::int AS n FROM novedades'))[0], antesN);
});

caso('3) «cambiar valor» guarda sin valor; los demás tipos exigen valor mayor que 0 (app y base)', async () => {
  const n = await svc.crear(U.admin, novedad('Urabá', [grupo('cambio_valor', [saldo('7001', ''), saldo('7002', null)])]), []);
  assert.deepEqual(n.grupos[0].detalles.map((d) => d.valor), [null, null]);
  for (const valor of ['', null, undefined, 0, '0']) {
    for (const tipo of ['faltante', 'sobrante', 'pagar_valor']) {
      await rechaza(svc.normalizar(novedad('Urabá', [grupo(tipo, [saldo('7001', valor, { valor })])]), 'Urabá'), 400, /mayor que cero/);
    }
    await rechaza(svc.normalizar(novedad('Urabá', [grupo('servicios_pagar', [saldo('7001', 1, { valor, servicio: S1 })])]), 'Urabá'), 400, /mayor que cero/);
  }
  await rechaza(svc.crear(U.admin, novedad('Urabá', [grupo('faltante', [saldo('7001', 0)])]), []), 400, /mayor que cero/);
  await rechaza(svc.normalizar(novedad('Urabá', [grupo('cambio_valor', [saldo('7001', 0)])]), 'Urabá'), 400, /mayor que cero/);
  await rechaza(svc.normalizar(novedad('Urabá', [grupo('cambio_valor', [saldo('7001', '', { unidad: 'No aplica' })])]), 'Urabá'), 400, /unidad de pago/);

  const f = await svc.crear(U.admin, novedad('Urabá', [faltante('7001')]), []);
  const id = f.grupos[0].detalles[0].id;
  await rechazaBase('UPDATE saldos SET valor = NULL WHERE id = $1', [id]);
  await rechazaBase('UPDATE saldos SET valor = 0 WHERE id = $1', [id]);
  await rechazaBase("INSERT INTO saldos (grupo_id, servicio_codigo, trabajador_codigo, unidad, cantidad, valor) VALUES ($1, $2, '7001', 'Jornal', 1, NULL)", [f.grupos[0].id, S1]);
  await rechazaBase('UPDATE saldos SET valor = 0 WHERE id = $1', [n.grupos[0].detalles[0].id]);
  await rechazaBase("UPDATE grupos SET tipo = 'faltante' WHERE id = $1", [n.grupos[0].id]);
});

caso('4) editar agregando y quitando trabajador conserva lo que no cambió', async () => {
  let n = await svc.crear(U.admin, novedad('Urabá', [faltante('7001', '7002')]), []);
  const fila = n.grupos[0].detalles.find((d) => d.cod === '7001');
  n = await svc.aprobacion(U.costos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [{ t: fila.t, id: fila.id }], version: n.version });
  const vieja = n.version;
  n = await svc.editar(U.admin, n.id, novedad('Urabá', [faltante('7001', '7002', '7003')], { version: n.version }), []);
  assert.deepEqual(codigos(n.grupos[0]), ['7001', '7002', '7003']);
  assert.ok(n.version > vieja);
  n = await svc.editar(U.admin, n.id, novedad('Urabá', [faltante('7001', '7003')], { version: n.version }), []);
  assert.deepEqual(codigos(n.grupos[0]), ['7001', '7003']);
  assert.deepEqual(n.grupos[0].detalles.map((d) => [d.cod, d.ac]).sort(), [['7001', true], ['7003', false]]);
  assert.equal(await verificarNombres([n]), 2);
  const [{ c }] = await filas('SELECT count(*)::int AS c FROM saldos s JOIN grupos g ON g.id = s.grupo_id WHERE g.novedad_id = $1', [n.id]);
  assert.equal(c, 2);
  await rechaza(svc.editar(U.admin, n.id, novedad('Urabá', [faltante('7001')], { version: vieja }), []), 409);
});

caso('5) al quitar el primer grupo, el archivo del segundo sigue ligado a su grupo', async () => {
  const uno = grupo('faltante', [saldo('7001')]), dos = grupo('sobrante', [saldo('7002')], { servicios: [S2] });
  let n = await svc.crear(U.admin, novedad('Urabá', [uno, dos]), [pdf(0, 'primero.pdf'), pdf(1, 'segundo.pdf')]);
  assert.deepEqual(n.grupos.map((g) => g.archivos.map((a) => a.nombre)), [['primero.pdf'], ['segundo.pdf']]);
  const rutas = new Map((await filas('SELECT nombre, ruta FROM adjuntos WHERE novedad_id = $1', [n.id])).map((a) => [a.nombre, path.join(CARPETA, a.ruta)]));
  rutas.forEach((r) => assert.ok(fs.existsSync(r), 'El adjunto debe estar en la carpeta temporal'));

  const idSegundo = n.grupos[1].archivos[0].id;
  n = await svc.editar(U.admin, n.id, novedad('Urabá', [{ ...dos, adjuntos: [idSegundo] }], { version: n.version }), []);
  assert.equal(n.grupos.length, 1);
  assert.equal(n.grupos[0].tipo, 'sobrante');
  assert.deepEqual(n.grupos[0].archivos.map((a) => [a.id, a.nombre]), [[idSegundo, 'segundo.pdf']]);
  const enBase = await filas(
    `SELECT a.nombre, a.grupo_numero, g.tipo FROM adjuntos a JOIN grupos g ON g.novedad_id = a.novedad_id AND g.numero = a.grupo_numero WHERE a.novedad_id = $1`, [n.id]);
  assert.deepEqual(enBase, [{ nombre: 'segundo.pdf', grupo_numero: 1, tipo: 'sobrante' }]);
  assert.ok(!fs.existsSync(rutas.get('primero.pdf')), 'El archivo quitado debe borrarse del disco');
  assert.equal(fs.readFileSync(rutas.get('segundo.pdf'), 'utf8'), '%PDF-1.4 segundo.pdf');
});

caso('6) aprobar por fila y completa, devolver, reenviar y versión desactualizada (409)', async () => {
  let n = await svc.crear(U.admin, novedad('Urabá', [faltante('7001', '7002'), grupo('cambio', [sale('7003'), entra('7004')])]), []);
  const inicial = n.version;
  const una = n.grupos[0].detalles[0];
  const porFila = (etapa, version) => ({ accion: 'aprobar', etapa, alcance: 'filas', filas: [{ t: una.t, id: una.id }], version });
  const completa = (accion, etapa, version, observacion) => ({ accion, etapa, alcance: 'novedad', version, observacion });

  n = await svc.aprobacion(U.costos, n.id, porFila('costos', n.version));
  assert.equal(n.estado, 'pendiente_costos');
  assert.deepEqual(n.avance, { total: 4, costos: 1, nomina: 0 });
  await rechaza(svc.aprobacion(U.costos, n.id, completa('aprobar', 'costos', inicial)), 409, /Otra persona/);
  await rechaza(svc.aprobacion(U.costos, n.id, porFila('costos', n.version)), 409);

  n = await svc.aprobacion(U.costos, n.id, completa('aprobar', 'costos', n.version));
  assert.equal(n.estado, 'pendiente_nomina');
  assert.deepEqual(n.avance, { total: 4, costos: 4, nomina: 0 });
  n = await svc.aprobacion(U.nomina, n.id, porFila('nomina', n.version));
  assert.deepEqual([n.estado, n.avance.nomina], ['pendiente_nomina', 1]);

  const previa = n.version;
  n = await svc.aprobacion(U.nomina, n.id, completa('devolver', 'nomina', n.version, 'revisar'));
  assert.equal(n.estado, 'devuelta');
  assert.deepEqual(n.avance, { total: 4, costos: 1, nomina: 1 }, 'Solo pierde aprobaciones lo que se devolvió');
  await rechaza(svc.transicion(U.costos, n.id, 'reenviar', '', previa), 409);
  n = await svc.transicion(U.costos, n.id, 'reenviar', '', n.version);
  assert.equal(n.estado, 'pendiente_costos');

  n = await svc.transicion(U.costos, n.id, 'aprobarCostos', '', n.version);
  assert.equal(n.estado, 'pendiente_nomina');
  n = await svc.transicion(U.nomina, n.id, 'aprobarNomina', '', n.version);
  assert.equal(n.estado, 'completada');
  assert.deepEqual(n.avance, { total: 4, costos: 4, nomina: 4 });
  assert.ok(n.fechaCompletada);
  assert.ok(n.historial.some((h) => h.accion === 'Devuelta por Nómina' && h.obs === 'revisar'));
  await rechaza(svc.editar(U.admin, n.id, novedad('Urabá', [faltante('7001')], { version: n.version }), []), 409);
});

caso('7) un coordinador solo ve y registra en su sede', async () => {
  const ajena = await svc.crear(U.admin, novedad('Urabá', [faltante('7001')]), []);
  const propia = await svc.crear(U.coordinador, novedad('Santa Marta', [faltante('7002')]), []);
  const ids = (await repo.listar(U.coordinador)).map((n) => n.id);
  assert.ok(ids.includes(propia.id));
  assert.ok(!ids.includes(ajena.id));
  const sedes = await filas('SELECT DISTINCT s.sede_id FROM novedades n JOIN subzonas s ON s.id = n.subzona_id WHERE n.id = ANY($1::bigint[])', [ids]);
  assert.deepEqual(sedes, [{ sede_id: LUGAR['Santa Marta'].id }]);
  assert.equal(await repo.obtener(U.coordinador, ajena.id), null);

  await rechaza(svc.crear(U.coordinador, novedad('Urabá', [faltante('7002')]), []), 403);
  // Aunque la sede activa quedara en otra, la zona del coordinador sigue mandando.
  const forzado = { ...U.coordinador, sedeId: LUGAR['Urabá'].id, sede: 'Urabá' };
  assert.deepEqual(await repo.listar(forzado), []);
  await rechaza(svc.crear(forzado, novedad('Urabá', [faltante('7002')]), []), 403, /tu zona/);
  await rechaza(svc.transicion(U.coordinador, ajena.id, 'reenviar', ''), 404);
  const libro = await excel(U.coordinador, { modo: 'trabajadores', ids: `${ajena.id},${propia.id}` });
  assert.deepEqual(libro.Trabajadores.map((f) => f['ID novedad']), [propia.id]);
});

caso('8) exportación a Excel con nombres correctos y búsqueda por cédula', async () => {
  const nueva = await svc.crear(U.admin, novedad('Urabá', [
    grupo('faltante', [saldo('7010'), saldo('7011')]),
    grupo('cambio', [sale('7012'), entra('7013')], { servicios: [S1] }),
  ]), []);
  const ids = (await repo.listar(U.admin)).map((n) => n.id);
  const trab = new Map((await filas('SELECT codigo, nombre FROM trabajadores')).map((r) => [r.codigo, r.nombre]));
  const serv = new Map((await filas('SELECT codigo, nombre FROM servicios')).map((r) => [r.codigo, r.nombre]));
  const comprobar = (hoja) => hoja.forEach((f) => {
    if (!f['Código trabajador']) return;
    assert.ok(f.Trabajador && f.Servicio);
    assert.equal(f.Trabajador, trab.get(f['Código trabajador']));
    assert.equal(f.Servicio, serv.get(f['Código servicio']));
  });

  const grupal = await excel(U.admin, { ids: ids.join(',') });
  const [{ g }] = await filas('SELECT count(*)::int AS g FROM grupos WHERE novedad_id = ANY($1::bigint[])', [ids]);
  assert.equal(grupal.Datos.length, g);
  const [{ d }] = await filas(
    `SELECT count(*)::int AS d FROM (SELECT grupo_id FROM cambios UNION ALL SELECT grupo_id FROM saldos) x JOIN grupos g ON g.id = x.grupo_id WHERE g.novedad_id = ANY($1::bigint[])`, [ids]);
  assert.equal(grupal.RDT.filter((f) => f['Código trabajador']).length, d);
  comprobar(grupal.RDT);
  grupal.Datos.forEach((f) => {
    assert.ok(f.Servicios);
    String(f.Servicios).split(', ').filter((s) => s.includes(' · ')).forEach((s) => { const [c, nombre] = s.split(' · '); assert.ok(serv.get(c).startsWith(nombre)); });
  });
  const datos = grupal.Datos.find((f) => f['ID novedad'] === nueva.id && f.Grupo === 1);
  assert.equal(datos.Servicios, `${S1} · Descargue contenedores`);

  const buscar = async (q) => (await excel(U.admin, { modo: 'trabajadores', ids: ids.join(','), q })).Trabajadores;
  const porCedula = await buscar(cedulaDe('7010'));
  assert.deepEqual(porCedula.map((f) => [f['ID novedad'], f['Código trabajador'], f.Trabajador]), [[nueva.id, '7010', trab.get('7010')]]);
  const porNombre = await buscar(trab.get('7012'));
  assert.ok(porNombre.some((f) => f['ID novedad'] === nueva.id && f['Código trabajador'] === '7012'));
  comprobar(porNombre);
  assert.deepEqual(await buscar('cedula-que-no-existe'), []);
  const [v] = await filas("SELECT trabajador_cedula FROM v_excel_rdt WHERE id_novedad = $1 AND trabajador_codigo = '7010'", [nueva.id]);
  assert.equal(v.trabajador_cedula, cedulaDe('7010'));
});

caso('9) la base rechaza cambios fuera de un grupo «cambio» y saldos dentro de uno', async () => {
  const n = await svc.crear(U.admin, novedad('Urabá', [grupo('cambio', [sale('7001'), entra('7002')]), faltante('7003')]), []);
  const [gc, gs] = n.grupos;
  await rechazaBase("INSERT INTO cambios (grupo_id, sentido, servicio_codigo, trabajador_codigo) VALUES ($1, 'sale', $2, '7001')", [gs.id, S1]);
  await rechazaBase("INSERT INTO saldos (grupo_id, servicio_codigo, trabajador_codigo, unidad, cantidad, valor) VALUES ($1, $2, '7001', 'Jornal', 1, 100)", [gc.id, S1]);
  await rechazaBase('UPDATE cambios SET grupo_id = $2 WHERE grupo_id = $1', [gc.id, gs.id]);
  await rechazaBase('UPDATE saldos SET grupo_id = $2 WHERE grupo_id = $1', [gs.id, gc.id]);
  await rechazaBase("UPDATE grupos SET tipo = 'faltante' WHERE id = $1", [gc.id]);
  await rechazaBase("UPDATE grupos SET tipo = 'cambio' WHERE id = $1", [gs.id]);
});

caso('al final no queda ningún dato: ROLLBACK y tablas iguales que al inicio', async () => {
  await cliente.query('ROLLBACK');
  assert.deepEqual(await foto(), antes);
});
