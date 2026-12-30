/**
 * @fileoverview Pruebas del cliente de Cargoplanner contra una API simulada que imita la real: `/login`, `/login/refresh` (token por sede)
 * y `/task` (tareas con subtareas). No necesitan el servidor encendido ni conexión a Cargoplanner.
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** Token JWT de mentira con la sede y el vencimiento indicados (el cliente solo lee `exp`). */
const jwt = (p, ttl) => `${b64({ alg: 'HS256' })}.${b64({ ...p, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + ttl })}.firma`;
const est = { fallar: 0, vaciar: false, trabajadoresPedidos: 0, logins: 0, refreshes: 0, tareas: [], ttl: 86400, revocarAntes: 0 };
const reiniciar = () => Object.assign(est, { fallar: 0, vaciar: false, trabajadoresPedidos: 0, logins: 0, refreshes: 0, tareas: [], ttl: 86400, revocarAntes: 0 });
/** Tareas como las entrega `GET /task`: con subtareas activas e inactivas, repetidas y sin código. */
const tareas = (site) => [
  { id: 1, name: `Tarea ${site}`, status: 'ACTIVE', SubTask: [
    { name: `Serv ${site}-1`, code: `${site}001`, status: 'ACTIVE' }, { name: 'Inactiva', code: '9999', status: 'INACTIVE' },
    { name: 'Repetida', code: `${site}001`, status: 'ACTIVE' }, { name: 'Sin código', status: 'ACTIVE' }] },
  { id: 2, status: 'INACTIVE', SubTask: [{ name: 'De tarea inactiva', code: '8888', status: 'ACTIVE' }] },
  { id: 3, status: 'ACTIVE', SubTask: [] },
  { id: 4, name: `Otra tarea ${site}`, status: 'ACTIVE', SubTask: [{ name: ` Serv ${site}-2 `, code: ` ${site}002 `, status: 'ACTIVE' }] },
];
/** Lista global de trabajadores como la entrega la API: ambas sedes, varios estados, códigos vacíos y repetidos, y datos que no se deben leer. */
const trabajadores = [
  { code: '101', name: 'ANA A', status: 'AVALIABLE', id_site: 1, dni: '111', phone: '300' },
  { code: 'DC_2', name: 'BETO B', status: 'ASSIGNED', id_site: 1, dni: '222' },
  { code: '103', name: 'CARLA C', status: 'DEACTIVATED', id_site: 1 },
  { code: '104', name: 'DIEGO D', status: 'DISABLE', id_site: 1 },
  { code: null, name: 'SIN CODIGO', status: 'AVALIABLE', id_site: 1 },
  { code: '101', name: 'REPETIDO', status: 'AVALIABLE', id_site: 1 },
  { code: '201', name: 'ELENA E', status: 'AVALIABLE', id_site: 2 },
  { code: ' 202 ', name: ' FABIO F ', status: 'ASSIGNED', id_site: 2 },
];
const srv = http.createServer((req, res) => {
  let cuerpo = ''; req.on('data', (d) => { cuerpo += d; }); req.on('end', () => {
    const j = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const payload = () => { try { const p = JSON.parse(Buffer.from((req.headers.authorization || '').split('.')[1], 'base64url').toString()); return p.exp * 1000 > Date.now() && p.iat >= est.revocarAntes ? p : null; } catch { return null; } };
    if (req.url === '/api/login') {
      const d = JSON.parse(cuerpo || '{}'); if (d.username !== 'svc' || d.password !== 'secreta') return j(401, {});
      est.logins++; return j(200, { access_token: jwt({ id_site: 2 }, est.ttl) });
    }
    if (req.url === '/api/login/refresh') {
      if (!payload()) return j(401, {}); const d = JSON.parse(cuerpo || '{}'); if (![1, 2].includes(d.id_site)) return j(404, {});
      est.refreshes++; return j(200, { access_token: jwt({ id_site: d.id_site }, est.ttl) });
    }
    if (req.url === '/api/task') { const p = payload(); if (!p) return j(401, {}); est.tareas.push(p.id_site); if (est.fallar) return j(est.fallar, { message: 'detalle interno de la API' }); return j(200, est.vaciar ? [] : tareas(p.id_site)); }
    if (req.url === '/api/worker') { if (!payload()) return j(401, {}); est.trabajadoresPedidos++; if (est.fallar) return j(est.fallar, { message: 'detalle interno de la API' }); return j(200, est.vaciar ? [] : trabajadores); }
    j(404, {});
  });
});
let puerto;
before(() => new Promise((ok) => srv.listen(0, () => { puerto = srv.address().port; ok(); })));
after(() => srv.close());

/** Carga el cliente de nuevo (caché y tokens vacíos) con la configuración indicada. */
function cliente(extra = {}, config = {}) {
  Object.keys(require.cache).filter((k) => /[\\/]src[\\/]/.test(k)).forEach((k) => delete require.cache[k]);
  Object.assign(process.env, { CARGOPLANNER_URL: `http://localhost:${puerto}/api`, CARGOPLANNER_USUARIO: 'svc', CARGOPLANNER_CLAVE: 'secreta', CARGOPLANNER_TOKEN: '',
    DATOS_PRUEBA: 'false' }, extra);
  Object.assign(require('../src/config/env').cargoplanner, config); // rutas y caché ya no vienen del .env
  return require('../src/modules/cargoplanner/cargoplanner.service');
}
const callar = () => { const q = console.error; console.error = () => {}; return () => { console.error = q; }; };

test('los servicios salen de las subtareas activas, sin repetidos ni códigos vacíos', async () => {
  reiniciar();
  const r = await cliente().servicios('Urabá');
  assert.deepEqual(r, [{ codigo: '2001', nombre: 'Serv 2-1', categoria: 'Tarea 2' }, { codigo: '2002', nombre: 'Serv 2-2', categoria: 'Otra tarea 2' }]);
});

test('cada sede usa su propio token: un login nuevo y un refresh por sede', async () => {
  reiniciar();
  const cp = cliente();
  assert.equal((await cp.servicios('Santa Marta'))[0].codigo, '1001');
  assert.equal((await cp.servicios('Urabá'))[0].codigo, '2001');
  assert.deepEqual(est.tareas, [1, 2]);
  assert.equal(est.logins, 2); assert.equal(est.refreshes, 2);
});

test('la caché evita consultas repetidas y las simultáneas comparten una sola', async () => {
  reiniciar();
  const cp = cliente();
  await Promise.all([cp.servicios('Urabá'), cp.servicios('Urabá'), cp.servicios('Urabá')]);
  await cp.servicios('Urabá');
  assert.equal(est.tareas.length, 1); assert.equal(est.logins, 1);
});

test('si la API rechaza el token guardado, vuelve a iniciar sesión y la consulta sale bien', async () => {
  reiniciar();
  const cp = cliente({}, { minutosCache: 0.0001 });
  await cp.servicios('Urabá');
  await new Promise((ok) => setTimeout(ok, 1100));
  est.revocarAntes = Math.floor(Date.now() / 1000); // la API «olvida» los tokens emitidos antes
  assert.equal((await cp.servicios('Urabá')).length, 2);
  assert.equal(est.logins, 2);
});

test('con clave incorrecta o sede sin número, el error es claro y las páginas no se rompen', async () => {
  reiniciar();
  const silencio = callar();
  try {
    await assert.rejects(() => cliente({ CARGOPLANNER_CLAVE: 'mala' }).servicios('Urabá'), /401.*\/login/);
    await assert.rejects(() => cliente().servicios('Otra sede'), /no tiene número de sede/);
    assert.deepEqual(await cliente({ CARGOPLANNER_CLAVE: 'mala' }).catalogos('Urabá'), { servicios: [], trabajadores: [] });
    assert.deepEqual(await cliente().catalogos('Otra sede'), { servicios: [], trabajadores: [] });
  } finally { silencio(); }
});

test('sin URL las listas salen vacías, y con DATOS_PRUEBA=true salen los datos de ejemplo', async () => {
  assert.deepEqual(await cliente({ CARGOPLANNER_URL: '' }).servicios('Urabá'), []);
  const cp = cliente({ CARGOPLANNER_URL: '', DATOS_PRUEBA: 'true' });
  assert.ok((await cp.servicios('Urabá')).length >= 8); assert.ok((await cp.trabajadores('Urabá')).length >= 20);
});

test('trabajadores: solo los de la sede, disponibles o asignados, con código y sin repetidos; no se guarda nada más', async () => {
  reiniciar();
  const silencio = callar();
  try {
    const cp = cliente({}, { rutaTrabajadores: '/worker' });
    assert.deepEqual(await cp.trabajadores('Santa Marta'), [{ codigo: '101', nombre: 'ANA A', cedula: '111' }, { codigo: 'DC_2', nombre: 'BETO B', cedula: '222' }]);
    assert.deepEqual(await cp.trabajadores('Urabá'), [{ codigo: '201', nombre: 'ELENA E', cedula: '' }, { codigo: '202', nombre: 'FABIO F', cedula: '' }]);
    await cp.trabajadores('Urabá'); assert.equal(est.trabajadoresPedidos, 2); // una consulta por sede; la segunda vez sale de la caché
  } finally { silencio(); }
});

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Cliente con caché de 6 ms: la copia vence casi al instante y cada consulta nueva sale a la API. */
const clienteCortoPlazo = () => cliente({}, { minutosCache: 0.0001, rutaTrabajadores: '/worker' });

test('al vencer la caché se vuelve a consultar la API y se actualiza la lista', async () => {
  reiniciar();
  const cp = clienteCortoPlazo();
  await cp.servicios('Urabá');
  await espera(30);
  await cp.servicios('Urabá');
  assert.equal(est.tareas.length, 2);
});

test('con la API caída y una copia buena, se sigue usando la copia (sin error) y no se consulta de nuevo en el minuto de espera', async () => {
  reiniciar();
  const silencio = callar();
  try {
    const cp = clienteCortoPlazo();
    const antes = await cp.servicios('Urabá');
    await cp.trabajadores('Urabá');
    await espera(30);
    est.fallar = 500;
    assert.deepEqual(await cp.servicios('Urabá'), antes);
    assert.equal((await cp.trabajadores('Urabá')).length, 2);
    const pedidos = est.tareas.length;
    await cp.servicios('Urabá'); // dentro del minuto de espera: sin consulta nueva
    assert.equal(est.tareas.length, pedidos);
  } finally { silencio(); }
});

test('una respuesta vacía no reemplaza una lista buena', async () => {
  reiniciar();
  const silencio = callar();
  try {
    const cp = clienteCortoPlazo();
    const antes = await cp.servicios('Urabá');
    await espera(30);
    est.vaciar = true;
    assert.deepEqual(await cp.servicios('Urabá'), antes);
  } finally { silencio(); }
});

test('sin copia previa y con la API caída: servicios() falla con un error claro y catalogos() devuelve listas vacías', async () => {
  reiniciar();
  const silencio = callar();
  try {
    est.fallar = 500;
    await assert.rejects(() => clienteCortoPlazo().servicios('Urabá'), /500.*\/task/);
    assert.deepEqual(await clienteCortoPlazo().catalogos('Urabá'), { servicios: [], trabajadores: [] });
  } finally { silencio(); }
});

test('el error que verá la persona no incluye lo que respondió la API (solo va en el detalle para la consola)', async () => {
  reiniciar();
  const silencio = callar();
  try {
    est.fallar = 500;
    const err = await clienteCortoPlazo().servicios('Urabá').then(() => null, (e) => e);
    assert.ok(err && err.publico);
    assert.doesNotMatch(err.message, /detalle interno/);
    assert.match(err.detalle, /detalle interno/);
  } finally { silencio(); }
});

test('de cada trabajador solo salen código y nombre (nunca cédula ni teléfono)', async () => {
  reiniciar();
  const lista = await clienteCortoPlazo().trabajadores('Santa Marta');
  lista.forEach((t) => assert.deepEqual(Object.keys(t).sort(), ['codigo', 'nombre']));
  assert.doesNotMatch(JSON.stringify(lista), /111|222|300/);
});

test('el cliente no envía el token a otra dirección que no sea CARGOPLANNER_URL', async () => {
  reiniciar();
  const silencio = callar();
  try {
    const cp = cliente({}, { rutaServicios: 'http://otro-servidor.invalid/task' });
    await assert.rejects(() => cp.servicios('Urabá'), /404.*otro-servidor/); // la petición llegó a la API simulada (URL base + ruta) y no al otro host
  } finally { silencio(); }
});
