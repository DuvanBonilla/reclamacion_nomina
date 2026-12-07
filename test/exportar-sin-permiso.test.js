// Pruebas del cambio «Exportar a Excel ya no es un permiso» (2026-12-07).
// Las primeras (sin servidor) corren siempre: revisan el catálogo de permisos, la ruta, la guía y los botones de la vista por rol.
// Las últimas son de integración: se omiten si faltan TEST_BASE_URL, TEST_COSTOS, TEST_NOMINA y TEST_ADMIN (igual que flujos.test.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ejs = require('ejs');

// Solo para poder cargar los módulos: el Pool de pg no se conecta hasta la primera consulta, así que esta URL no se usa.
process.env.DB_URL = process.env.DB_URL || 'postgresql://prueba:prueba@127.0.0.1:5432/prueba';

const { PERMISOS, CODIGOS, ROLES } = require('../src/config/permisos');
const { SECCIONES } = require('../src/modules/ayuda/guia');
const { icon } = require('../src/utils/icons');
const { BASE, C, opts, sesion } = require('./ayuda');

test('el permiso «exportar» ya no existe en el catálogo ni en ninguna plantilla de rol', () => {
  assert.ok(!PERMISOS.some((p) => p.codigo === 'exportar'), 'no debe aparecer en PERMISOS (pantalla de usuarios)');
  assert.ok(!CODIGOS.includes('exportar'), 'tampoco en CODIGOS (el Administrador ya no lo recibe)');
  for (const [rol, def] of Object.entries(ROLES)) assert.ok(!def.permisos.includes('exportar'), `el rol ${rol} no debe traerlo`);
});

test('la ruta POST /exportar solo tiene el manejador: no pide ningún permiso (el login lo exige app.js)', () => {
  const router = require('../src/modules/exportar/exportar.routes');
  const capa = router.stack.find((l) => l.route && l.route.path === '/exportar' && l.route.methods.post);
  assert.ok(capa, 'debe existir POST /exportar');
  assert.equal(capa.route.stack.length, 1, 'sin middleware de permiso delante del manejador');
});

test('la sección de la guía sobre Excel la ven todos los roles', () => {
  const s = SECCIONES.find((x) => x.id === 'excel');
  assert.ok(s, 'la sección existe');
  assert.equal(s.ver, undefined, 'sin `ver`: no depende de ningún permiso');
});

/** Renderiza la pantalla de novedades como la vería un usuario del rol dado (sin barra lateral: solo interesan los botones). */
async function pantalla(rolCodigo, rol) {
  return ejs.renderFile(path.join(__dirname, '..', 'src', 'views', 'novedades', 'index.ejs'), {
    base: '', titulo: 'Novedades', sprite: '', icon, scripts: [], sinNav: true, activo: 'novedades', registra: false,
    usuario: { rolCodigo, rol }, tiene: () => false, // tiene() siempre false: si algo todavía dependiera de un permiso, el botón no saldría
  });
}
const GRUPAL = 'Exportar excel grupal', INDIVIDUAL = 'Exportar excel individual';

test('botones de Excel por rol, sin depender de permisos: Administrador solo grupal; los demás solo individual', async () => {
  const adm = await pantalla('administrador', 'Administrador');
  assert.ok(adm.includes(GRUPAL) && !adm.includes(INDIVIDUAL), 'Administrador: grupal sí, individual no');
  for (const [rolCodigo, rol] of [['costos', 'Costos'], ['nomina', 'Nómina'], ['coordinador', 'Coordinador']]) {
    const h = await pantalla(rolCodigo, rol);
    assert.ok(h.includes(INDIVIDUAL) && !h.includes(GRUPAL), `${rol}: individual sí, grupal no`);
  }
});

// --- Integración (necesita el servidor y usuarios de prueba) ---

test('Nómina y Costos exportan el Excel individual aunque no tengan ningún permiso de exportar', opts, async () => {
  for (const cred of [C.nomina, C.costos]) {
    const call = await sesion(cred);
    const r = await call.raw('POST', '/exportar', new URLSearchParams({ ids: '', modo: 'trabajadores' }));
    assert.equal(r.status, 200, `${cred[0]} debe poder exportar el individual`);
    assert.match(r.headers.get('content-type') || '', /spreadsheetml/);
  }
});

test('el Excel grupal sigue siendo solo del Administrador', opts, async () => {
  assert.equal((await (await sesion(C.admin)).raw('POST', '/exportar', new URLSearchParams({ ids: '' }))).status, 200);
  for (const cred of [C.nomina, C.costos]) {
    assert.equal((await (await sesion(cred)).raw('POST', '/exportar', new URLSearchParams({ ids: '' }))).status, 403, `${cred[0]} no exporta el grupal`);
  }
});

test('sin iniciar sesión no se puede exportar', opts, async () => {
  for (const modo of ['trabajadores', '']) {
    const r = await fetch(`${BASE}/exportar`, {
      method: 'POST', redirect: 'manual', headers: { Origin: BASE },
      body: new URLSearchParams(modo ? { ids: '', modo } : { ids: '' }),
    });
    assert.notEqual(r.status, 200, 'sin sesión no debe entregar el archivo');
    assert.ok(r.status === 302 || r.status === 401 || r.status === 403, `respuesta inesperada ${r.status}`);
  }
});
