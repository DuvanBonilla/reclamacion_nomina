// Casilla «Incluir retirados» : catálogo de retirados y validación al guardar.
// Usa una API de Cargoplanner simulada en el propio equipo y un catálogo simulado; no usa red externa ni base de datos.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const t = (payroll_code, name, status, id_site, dni = '') => ({ payroll_code, name, status, id_site, dni });
const lista = [
  t('101', 'Ana Activa', 'AVALIABLE', 1, '111'),
  t('102', 'Beto Asignado', 'ASSIGNED', 1, '222'),
  t('901', 'Rita Retirada', 'DEACTIVATED', 1, '999'),
  t('902', 'Dario Deshabilitado', 'DISABLE', 1, '888'),
  t('903', 'Otra Sede', 'DEACTIVATED', 2),
  t('', 'Sin Codigo', 'DEACTIVATED', 1),
  t('102', 'Homonimo Retirado', 'DEACTIVATED', 1),
];
const est = { pedidos: 0, fallar: false, vaciar: false };
const srv = http.createServer((req, res) => {
  est.pedidos++;
  res.writeHead(est.fallar ? 500 : 200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(est.fallar || est.vaciar ? [] : lista));
});
let puerto;
before(() => new Promise((ok) => srv.listen(0, () => { puerto = srv.address().port; ok(); })));
after(() => srv.close());

const limpiar = () => Object.keys(require.cache).filter((k) => /[\\/]src[\\/]/.test(k)).forEach((k) => delete require.cache[k]);
/** Cliente de Cargoplanner nuevo (caché vacía) contra la API simulada, con token fijo (no filtra por sede salvo que se configure). */
function cliente(config = {}) {
  limpiar();
  Object.assign(process.env, { CARGOPLANNER_URL: `http://localhost:${puerto}`, CARGOPLANNER_USUARIO: '', CARGOPLANNER_CLAVE: '', CARGOPLANNER_TOKEN: 'x', DATOS_PRUEBA: 'false' });
  Object.assign(require('../src/config/env').cargoplanner, { rutaTrabajadores: '/worker', ...config });
  return require('../src/modules/cargoplanner/cargoplanner.service');
}
const codigos = (l) => l.map((x) => x.codigo);
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const reiniciar = () => Object.assign(est, { pedidos: 0, fallar: false, vaciar: false });

test('trabajadores() no incluye retirados; trabajadoresRetirados() trae los de la sede con código, y el activo manda', async () => {
  reiniciar();
  const cp = cliente();
  assert.deepEqual(codigos(await cp.trabajadores('Santa Marta')), ['101', '102']);
  assert.deepEqual(await cp.trabajadoresRetirados('Santa Marta'), [{ codigo: '901', nombre: 'Rita Retirada', cedula: '999' }, { codigo: '902', nombre: 'Dario Deshabilitado', cedula: '888' }]);
  assert.equal(est.pedidos, 1, 'misma consulta y misma caché');
});

test('pedir primero los retirados hace una sola consulta', async () => {
  reiniciar();
  const cp = cliente();
  const [r, a] = await Promise.all([cp.trabajadoresRetirados('Santa Marta'), cp.trabajadores('Santa Marta')]);
  assert.deepEqual([codigos(r), codigos(a)], [['901', '902'], ['101', '102']]);
  assert.equal(est.pedidos, 1);
});

test('con la API caída o una respuesta vacía se conservan las dos listas', async () => {
  const q = console.error; console.error = () => {};
  try {
    for (const fallo of ['fallar', 'vaciar']) {
      reiniciar();
      const cp = cliente({ minutosCache: 0.0001 });
      await cp.trabajadores('Santa Marta');
      await espera(30);
      est[fallo] = true;
      assert.deepEqual(codigos(await cp.trabajadoresRetirados('Santa Marta')), ['901', '902']);
      assert.deepEqual(codigos(await cp.trabajadores('Santa Marta')), ['101', '102']);
    }
  } finally { console.error = q; }
});

test('catalogos() sigue devolviendo solo servicios y trabajadores', async () => {
  reiniciar();
  const c = await cliente({ rutaServicios: '' }).catalogos('Santa Marta');
  assert.deepEqual(Object.keys(c), ['servicios', 'trabajadores']);
  assert.deepEqual(codigos(c.trabajadores), ['101', '102']);
});

/** normalizar() con un catálogo simulado. */
function servicio() {
  limpiar();
  const ruta = require.resolve('../src/modules/cargoplanner/cargoplanner.service');
  require.cache[ruta] = {
    id: ruta, filename: ruta, loaded: true,
    exports: {
      servicios: async () => [{ codigo: 'S1', nombre: 'Servicio uno', categoria: '' }],
      trabajadores: async () => [{ codigo: 'T1', nombre: 'Ana Activa' }],
      trabajadoresRetirados: async () => [{ codigo: 'R1', nombre: 'Rita Retirada' }, { codigo: 'R2', nombre: 'Dario Retirado' }, { codigo: 'T1', nombre: 'Homónimo retirado' }],
      catalogos: async () => ({ servicios: [], trabajadores: [] }), conectado: true,
    },
  };
  return require('../src/modules/novedades/novedades.service');
}
const datos = (...cods) => ({ fecha: '2026-11-03', descripcion: '', grupos: [{ tipo: 'faltante', servicios: ['S1'], detalles: cods.map((codigo) => ({ codigo, servicio: 'S1', unidad: 'Jornal', cantidad: 1, valor: 1000 })) }] });
const nombres = (n) => n.grupos[0].detalles.map((d) => d.t.nombre);

test('un retirado de la sede se acepta; un código que no existe, no', async () => {
  const { normalizar } = servicio();
  assert.deepEqual(nombres(await normalizar(datos('R1'), 'Santa Marta')), ['Rita Retirada']);
  await assert.rejects(normalizar(datos('R9'), 'Santa Marta'), /R9 no existe/);
});

test('al editar se conserva el retirado que ya estaba y se puede agregar otro', async () => {
  const { normalizar } = servicio();
  const previos = { servicios: new Map(), trabajadores: new Map([['R1', { codigo: 'R1', nombre: 'Rita Retirada' }]]) };
  assert.deepEqual(nombres(await normalizar(datos('R1', 'R2'), 'Santa Marta', previos)), ['Rita Retirada', 'Dario Retirado']);
});

test('con el mismo código activo y retirado queda el activo', async () => {
  const { normalizar } = servicio();
  assert.deepEqual(nombres(await normalizar(datos('T1'), 'Santa Marta')), ['Ana Activa']);
});
