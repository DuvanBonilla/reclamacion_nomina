/**
 * @fileoverview Datos de ejemplo de servicios y trabajadores para trabajar sin Cargoplanner.
 */

/**
 * Datos inventados para probar la app sin Cargoplanner (8 servicios y 20 trabajadores con códigos 7001-7020).
 * Solo se usan con DATOS_PRUEBA=true y sin CARGOPLANNER_URL.
 */
const servicios = [
  ['4463', 'Descargue contenedores'], ['4464', 'Cargue banano'], ['4455', 'Estiba muelle'], ['20021', 'Lavado de contenedores'],
  ['4470', 'Inspección de carga'], ['4481', 'Movimiento de pallets'], ['4492', 'Cargue de cajas'], ['4503', 'Descargue a granel'],
].map(([codigo, nombre]) => ({ codigo, nombre }));

const nombres = [
  'Didier Noriega', 'Fabián Torres', 'Diego Obregón', 'Juan David Rodríguez', 'Camilo Guevara', 'Jhon Escudero',
  'Stivinson Chaverra', 'Luis Padilla', 'Andrés Mosquera', 'Yeison Palacios', 'Carlos Hurtado', 'Mauricio Cuesta',
  'Wilmer Rentería', 'Edwin Valencia', 'Brayan Asprilla', 'Kevin Lemos', 'Johan Mena', 'Duván Perea', 'Óscar Murillo', 'Harold Ibarguen',
];
const trabajadores = nombres.map((nombre, i) => ({ codigo: String(7001 + i), nombre }));

/** Retirados inventados (solo se ofrecen con la casilla «Incluir retirados»). */
const retirados = [
  { codigo: '7901', nombre: 'Ramiro Retirado', cedula: '900007901' },
  { codigo: '7902', nombre: 'Nelson Retirado', cedula: '900007902' },
];

module.exports = { servicios, trabajadores, retirados };
