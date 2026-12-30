// C1: al editar una novedad, los trabajadores y servicios que ya tenía siguen siendo válidos aunque Cargoplanner ya no los ofrezca;
// lo nuevo se sigue validando contra Cargoplanner. Prueba de unidad de normalizar() con un catálogo simulado (no usa red ni base de datos).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Catálogo simulado: solo el servicio S1 y el trabajador T1 están activos.
const rutaCp = require.resolve('../src/modules/cargoplanner/cargoplanner.service');
require.cache[rutaCp] = {
  id: rutaCp, filename: rutaCp, loaded: true,
  exports: {
    servicios: async () => [{ codigo: 'S1', nombre: 'Servicio uno', categoria: '' }],
    trabajadoresRetirados: async () => [],
    trabajadores: async () => [{ codigo: 'T1', nombre: 'Ana Activa' }],
    catalogos: async () => ({ servicios: [], trabajadores: [] }), conectado: true,
  },
};
const { normalizar } = require('../src/modules/novedades/novedades.service');

const base = (detalles, servicios = ['S1']) => ({
  fecha: '2026-11-03', descripcion: '',
  grupos: [{ tipo: 'faltante', servicios, detalles }],
});
const fila = (codigo, servicio = 'S1') => ({ codigo, servicio, unidad: 'Jornal', cantidad: 1, valor: 1000 });
const previos = {
  servicios: new Map([['S0', { codigo: 'S0', nombre: 'Servicio retirado' }]]),
  trabajadores: new Map([['T9', { codigo: 'T9', nombre: 'Beto Retirado' }]]),
};

test('sin «previos» (registro nuevo) un trabajador fuera del catálogo se rechaza', async () => {
  await assert.rejects(normalizar(base([fila('T9')]), 'Santa Marta'), /no existe en Cargoplanner/);
});

test('al editar, un trabajador que ya estaba y ya no está en Cargoplanner se acepta con su nombre guardado', async () => {
  const n = await normalizar(base([fila('T1'), fila('T9')]), 'Santa Marta', previos);
  assert.equal(n.grupos[0].detalles.find((d) => d.t.codigo === 'T9').t.nombre, 'Beto Retirado');
});

test('al editar, un servicio que ya estaba y ya no está en Cargoplanner se acepta', async () => {
  const n = await normalizar(base([fila('T1', 'S0')], ['S0']), 'Santa Marta', previos);
  assert.equal(n.grupos[0].servicios[0].nombre, 'Servicio retirado');
});

test('al editar, un trabajador o servicio NUEVO que no está en Cargoplanner se sigue rechazando', async () => {
  await assert.rejects(normalizar(base([fila('T7')]), 'Santa Marta', previos), /no existe en Cargoplanner/);
  await assert.rejects(normalizar(base([fila('T1', 'S7')], ['S7']), 'Santa Marta', previos), /no existe en Cargoplanner/);
});

test('si el código sigue en Cargoplanner, manda el nombre actual del catálogo', async () => {
  const n = await normalizar(base([fila('T1')]), 'Santa Marta', { servicios: new Map(), trabajadores: new Map([['T1', { codigo: 'T1', nombre: 'Nombre viejo' }]]) });
  assert.equal(n.grupos[0].detalles[0].t.nombre, 'Ana Activa');
});
