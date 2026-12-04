const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/utils/validar');

/** Comprueba que `fn` lance un error de validación 400 (y, si se pasa `patron`, que su mensaje lo cumpla). */
const falla = (fn, patron) => assert.throws(fn, (e) => e.status === 400 && (!patron || patron.test(e.message)));

/** Fechas: formato AAAA-MM-DD, existentes, dentro del rango y no futuras. */
test('fechaISO: acepta fechas reales y rechaza las que no existen', () => {
  assert.equal(V.fechaISO('2026-02-28'), '2026-02-28');
  falla(() => V.fechaISO('2026-02-31'), /calendario/);
  falla(() => V.fechaISO('2026-13-01'));
  falla(() => V.fechaISO('30/10/2026'));
  falla(() => V.fechaISO(undefined));
  falla(() => V.fechaISO('2019-12-31', { desde: '2020-01-01' }), /anterior/);
  falla(() => V.fechaISO('2999-01-01', { noFutura: true }), /futura/);
  assert.equal(V.fechaISO(V.hoyBogota(), { noFutura: true }), V.hoyBogota());
});

/** Dinero en COP: positivo, hasta 2 decimales, no acepta texto. */
test('dinero: positivo, máximo 2 decimales, sin texto', () => {
  assert.equal(V.dinero(1500000, 'El valor'), 1500000);
  assert.equal(V.dinero('87318,5', 'El valor'), 87318.5);
  falla(() => V.dinero(0, 'El valor'));
  falla(() => V.dinero(-5, 'El valor'));
  falla(() => V.dinero('abc', 'El valor'));
  falla(() => V.dinero(10.123, 'El valor'), /2 decimales/);
  falla(() => V.dinero(1e15, 'El valor'));
  falla(() => V.dinero(null, 'El valor'));
});

/** Texto libre: tipo string, largo máximo y sin caracteres de control. */
test('texto: tipo, largo y caracteres de control', () => {
  assert.equal(V.texto('  hola  ', { campo: 'X', max: 10 }), 'hola');
  assert.equal(V.texto(undefined, { campo: 'X', max: 10 }), '');
  falla(() => V.texto('', { campo: 'X', obligatorio: true }));
  falla(() => V.texto('a'.repeat(11), { campo: 'X', max: 10 }));
  falla(() => V.texto({ a: 1 }, { campo: 'X' }));
  falla(() => V.texto('a\u0000b', { campo: 'X' }), /no permitidos/);
  assert.equal(V.texto('línea 1\nlínea 2', { campo: 'X' }), 'línea 1\nlínea 2');
});

/** Id numérico positivo, objeto no nulo y lista con mínimo/máximo. */
test('id, objeto y lista', () => {
  assert.equal(V.id('15'), 15);
  falla(() => V.id('0'));
  falla(() => V.id('1e3'));
  falla(() => V.id('abc'));
  falla(() => V.objeto(null, 'X'));
  falla(() => V.objeto([], 'X'));
  falla(() => V.lista('x', { campo: 'X' }));
  falla(() => V.lista([], { campo: 'X', min: 1 }));
  falla(() => V.lista([1, 2, 3], { campo: 'X', max: 2 }));
});

/** Correo con formato válido y nombre de acceso (usuario) permitido. */
test('correo y usuario', () => {
  assert.equal(V.correo(' Ana@Empresa.CO '), 'ana@empresa.co');
  falla(() => V.correo('ana@'));
  falla(() => V.correo('ana@empresa'));
  falla(() => V.correo('a b@empresa.co'));
  assert.equal(V.usuario('juan.perez'), 'juan.perez');
  falla(() => V.usuario('ab'));
  falla(() => V.usuario('con espacio'));
});

/** Nombre completo: letras, espacios y signos permitidos, largo mínimo. */
test('nombrePersona', () => {
  assert.equal(V.nombrePersona('  María   José Pérez '), 'María José Pérez');
  falla(() => V.nombrePersona('Ana'.slice(0, 2)));
  falla(() => V.nombrePersona('Juan123'));
  falla(() => V.nombrePersona('<script>'));
});

/** Contraseña: reglas de longitud y composición. */
test('clave', () => {
  assert.equal(V.clave('Clave12345'), null);
  assert.match(V.clave('corta1'), /8 caracteres/);
  assert.match(V.clave('sololetrasxx'), /letras y números/);
  assert.match(V.clave('con espacio1'), /espacios/);
  assert.match(V.clave('a1'.repeat(40)), /72/);
});

/** Cantidad: hasta 4 decimales, mayor que cero y con tope. */
test('cantidad: acepta hasta 4 decimales con punto o coma y rechaza más', () => {
  assert.equal(V.cantidad('1000,6667', 'c'), 1000.6667);
  assert.equal(V.cantidad(1000.6667, 'c'), 1000.6667);
  assert.equal(V.cantidad('2.5', 'c'), 2.5);
  assert.equal(V.cantidad('99999999', 'c'), 99999999);
  falla(() => V.cantidad('1,23456', 'c'), /4 decimales/);
  falla(() => V.cantidad('0', 'c'), /mayor que cero/);
  falla(() => V.cantidad('100000000', 'c'), /mayor que cero/);
});
