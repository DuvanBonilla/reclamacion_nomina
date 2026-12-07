// Pruebas del cambio «la contraseña la define el administrador» (2026-12-07).
// Las primeras corren siempre (sin servidor). Las de integración no modifican datos y se omiten si faltan TEST_BASE_URL, TEST_COSTOS, TEST_NOMINA y TEST_ADMIN.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Solo para poder cargar los módulos: el Pool de pg no se conecta hasta la primera consulta.
process.env.DB_URL = process.env.DB_URL || 'postgresql://prueba:prueba@127.0.0.1:5432/prueba';

const { validarClave } = require('../src/modules/auth/auth.service');
const { opts, C, sesion } = require('./ayuda');
const leer = (...ruta) => fs.readFileSync(path.join(__dirname, '..', 'src', ...ruta), 'utf8');

test('el menú de usuario ya no tiene el enlace «Cambiar contraseña»', () => {
  const head = leer('views', 'partials', 'head.ejs');
  assert.ok(!head.includes('cambiar-clave'), 'sin enlace a /cambiar-clave');
  assert.ok(!head.includes('Cambiar contraseña'), 'sin el texto del botón');
  assert.ok(head.includes('Cerrar sesión'), 'el resto del menú sigue');
});

test('la pantalla de Usuarios tiene el modal para escribir la contraseña y la ruta lo usa', () => {
  const vista = leer('views', 'usuarios', 'index.ejs');
  assert.ok(vista.includes('id="form-clave-nueva"') && vista.includes('name="confirmar"'));
  assert.ok(!vista.includes('name="cambiar"'), 'no hay interruptor para pedir el cambio: la clave escrita es la definitiva');
  assert.ok(!leer('public', 'js', 'usuarios.js').includes('cambiarAlIngresar'), 'el JS ya no envía esa opción');
});

test('el formulario de crear usuario pide la contraseña (con confirmación) en vez de generar una temporal', () => {
  const vista = leer('views', 'usuarios', 'index.ejs');
  const form = vista.slice(vista.indexOf('id="form-usuario"'), vista.indexOf('</form>', vista.indexOf('id="form-usuario"')));
  assert.ok(form.includes('name="clave"') && form.includes('name="confirmar"'), 'los dos campos están en el formulario');
  assert.ok(!form.includes('Se genera al guardar'), 'ya no dice que se genera una temporal');
  const rutas = leer('modules', 'usuarios', 'usuarios.routes.js');
  assert.ok(!rutas.includes('claveTemporal: sinAcceso'), 'crear ya no devuelve una clave temporal');
});

test('la regla de contraseñas (8-72, letras y números, sin espacios) acepta y rechaza lo esperado', () => {
  assert.equal(validarClave('Costos.2026'), null);
  for (const mala of ['corta1', 'sololetrasaquiii', '123456789012', 'tiene espacio1', 'a1'.repeat(40), undefined, 12345678]) {
    assert.ok(validarClave(mala), `debe rechazar ${String(mala).slice(0, 12)}`);
  }
});

// --- Integración (no cambia ninguna contraseña) ---

test('sin cambio pendiente, /cambiar-clave ya no abre la pantalla ni acepta el cambio', opts, async () => {
  for (const cred of [C.costos, C.nomina, C.admin]) {
    const call = await sesion(cred);
    const g = await call.raw('GET', '/cambiar-clave');
    assert.equal(g.status, 302, `${cred[0]}: la pantalla redirige al inicio`);
    const p = await call.raw('POST', '/cambiar-clave', new URLSearchParams({ actual: 'x', nueva: 'Nueva1234', confirmar: 'Nueva1234' }));
    assert.equal(p.status, 403, `${cred[0]}: no puede cambiar su clave por su cuenta`);
  }
});

test('la clave que escribe el administrador se valida en el servidor antes de tocar nada', opts, async () => {
  const adm = await sesion(C.admin);
  for (const clave of ['corta1', 'sinnumerosaqui', 'tiene espacio1', '']) {
    assert.equal((await adm('POST', '/api/usuarios/999999/clave', { clave })).s, 400, `rechaza «${clave}»`);
  }
});

test('crear un usuario exige la contraseña del administrador y la valida antes de guardar nada', opts, async () => {
  const adm = await sesion(C.admin);
  const base = { nombre: 'Prueba Sin Guardar', codigo: 'prueba_sin_guardar', correo: 'prueba.sin.guardar@example.com', rol: 'Costos', zona: '', activo: true, permisos: [] };
  for (const clave of [undefined, '', 'corta1', 'sinnumerosaqui', 'tiene espacio1']) {
    const r = await adm('POST', '/api/usuarios', { ...base, clave });
    assert.equal(r.s, 400, `rechaza ${JSON.stringify(clave)}`);
    assert.match(JSON.stringify(r.j), /contraseña/i, 'el mensaje habla de la contraseña');
  }
});

test('solo quien gestiona usuarios puede cambiar claves', opts, async () => {
  for (const cred of [C.costos, C.nomina]) {
    const call = await sesion(cred);
    assert.equal((await call('POST', '/api/usuarios/999999/clave', { clave: 'Valida12345' })).s, 403, `${cred[0]} no puede`);
  }
});
