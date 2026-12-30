// Cambio de personal con valores ligados: validación de normalizar() sin base de datos (Cargoplanner y la BD se reemplazan por dobles).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const src = (p) => path.join(__dirname, '..', 'src', p);
const doble = (ruta, exports) => { const f = require.resolve(src(ruta)); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };
doble('config/db.js', { query: async () => ({ rows: [] }) });
doble('modules/adjuntos/adjuntos.service.js', {});
doble('modules/novedades/novedades.repo.js', {});
doble('modules/cargoplanner/cargoplanner.service.js', {
  servicios: async () => [{ codigo: 'S1', nombre: 'Servicio 1' }],
  trabajadoresRetirados: async () => [],
  trabajadores: async () => ['T1', 'T2', 'T3', 'T4'].map((c) => ({ codigo: c, nombre: `Trabajador ${c}` })),
});
const { normalizar } = require(src('modules/novedades/novedades.service.js'));

const novedad = (detalles) => ({ fecha: '2026-01-15', grupos: [{ tipo: 'cambio', servicios: ['S1'], detalles }] });
const falla = (detalles, patron) => assert.rejects(normalizar(novedad(detalles), 1), (e) => e.status === 400 && patron.test(e.message));

test('sin valores ligados todo queda como antes (vinculo y valor nulos)', async () => {
  const r = await normalizar(novedad([{ sentido: 'sale', codigo: 'T1', servicio: 'S1' }, { sentido: 'entra', codigo: 'T2', servicio: 'S1' }]), 1);
  r.grupos[0].detalles.forEach((d) => { assert.equal(d.vinculo, null); assert.equal(d.valor, null); });
});

test('un par con el mismo valor se acepta; el resto puede quedar sin ligar', async () => {
  const r = await normalizar(novedad([
    { sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 50000 }, { sentido: 'sale', codigo: 'T3', servicio: 'S1' },
    { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 50000 }, { sentido: 'entra', codigo: 'T4', servicio: 'S1' },
  ]), 1);
  const d = r.grupos[0].detalles;
  assert.deepEqual(d.map((x) => [x.vinculo, x.valor]), [[1, 50000], [null, null], [1, 50000], [null, null]]);
});

test('rechaza valores distintos, parejas incompletas y valor sin pareja', async () => {
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 50000 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 40000 }], /sumar el mismo valor/);
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 50000 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1' }], /que sale y al menos uno que entra/);
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 5 }, { sentido: 'sale', codigo: 'T3', servicio: 'S1', vinculo: 1, valor: 5 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 5 }], /que sale y al menos uno que entra/);
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', valor: 5 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1' }], /ligado/);
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: -5 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: -5 }], /mayor que cero/);
  await falla([{ sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 'x', valor: 5 }, { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 'x', valor: 5 }], /pareja/);
});

test('un trabajador que sale puede cubrir a varios que entran si las partes suman su valor', async () => {
  const r = await normalizar(novedad([
    { sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 100000 },
    { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 33333.34 }, { sentido: 'entra', codigo: 'T3', servicio: 'S1', vinculo: 1, valor: 33333.33 },
    { sentido: 'entra', codigo: 'T4', servicio: 'S1', vinculo: 1, valor: 33333.33 },
  ]), 1);
  assert.deepEqual(r.grupos[0].detalles.map((x) => [x.vinculo, x.valor]), [[1, 100000], [1, 33333.34], [1, 33333.33], [1, 33333.33]]);
  await falla([
    { sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 100000 },
    { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 50000 }, { sentido: 'entra', codigo: 'T3', servicio: 'S1', vinculo: 1, valor: 40000 },
  ], /sumar el mismo valor/);
});

test('varios que entran con valores distintos: se acepta si suman el valor de quien sale', async () => {
  const r = await normalizar(novedad([
    { sentido: 'sale', codigo: 'T1', servicio: 'S1', vinculo: 1, valor: 120000 },
    { sentido: 'entra', codigo: 'T2', servicio: 'S1', vinculo: 1, valor: 80000 }, { sentido: 'entra', codigo: 'T3', servicio: 'S1', vinculo: 1, valor: 30000 },
    { sentido: 'entra', codigo: 'T4', servicio: 'S1', vinculo: 1, valor: 10000 },
  ]), 1);
  assert.deepEqual(r.grupos[0].detalles.map((x) => x.valor), [120000, 80000, 30000, 10000]);
});
