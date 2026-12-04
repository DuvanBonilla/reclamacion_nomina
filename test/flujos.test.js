// Pruebas de integración de los flujos que no cubre aprobacion.test.js: validaciones al registrar, reenviar, permisos por rol,
// adjuntos y Excel grupal. No crean usuarios ni coordinadores. Mismas variables de entorno (ver ayuda.js); crean novedades en la BD de prueba.
const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { BASE, C, opts, sesion, datos, form, preparar } = require('./ayuda');

let COORD = 0;
test.before(async () => { if (opts.skip) return; COORD = (await preparar()).coordinadorId; });

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
const crear = async (cos, extra, archivos) => cos('POST', '/api/novedades', form(datos(COORD, extra), archivos));

// ── Validaciones al registrar ──
test('registrar rechaza datos inválidos con 400 y no crea nada', opts, async () => {
  const cos = await sesion(C.costos);
  assert.equal((await crear(cos, { fecha: 'no-es-fecha' })).s, 400, 'fecha inválida');
  assert.equal((await crear(cos, { grupos: [] })).s, 400, 'sin grupos');
  const tipoRaro = datos(COORD); tipoRaro.grupos[0].tipo = 'inventado';
  assert.equal((await cos('POST', '/api/novedades', form(tipoRaro))).s, 400, 'tipo inexistente');
  const sinServ = datos(COORD); sinServ.grupos[0].servicios = [];
  assert.equal((await cos('POST', '/api/novedades', form(sinServ))).s, 400, 'grupo sin servicios');
  const negativo = datos(COORD); negativo.grupos[0].detalles[0].valor = -5;
  assert.equal((await cos('POST', '/api/novedades', form(negativo))).s, 400, 'valor negativo');
  const decimales = datos(COORD); decimales.grupos[0].detalles[0].cantidad = 1.12345;
  assert.equal((await cos('POST', '/api/novedades', form(decimales))).s, 400, 'más de 4 decimales');
  const repetido = datos(COORD); repetido.grupos[0].detalles[1].codigo = repetido.grupos[0].detalles[0].codigo;
  assert.equal((await cos('POST', '/api/novedades', form(repetido))).s, 400, 'trabajador repetido en el mismo servicio');
  assert.equal((await cos('POST', '/api/novedades', form(datos(COORD, { zona: 'Zona Inexistente' })))).s, 400, 'zona inexistente');
});

test('un id de novedad inexistente o malformado no rompe el servidor', opts, async () => {
  const cos = await sesion(C.costos);
  assert.equal((await cos('POST', '/api/novedades/99999999/accion', { accion: 'anular', observacion: 'x' })).s, 404);
  assert.equal((await cos('POST', '/api/novedades/abc/aprobacion', {})).s, 404);
  const n = (await crear(cos)).j;
  assert.equal((await cos('POST', `/api/novedades/${n.id}/accion`, { accion: 'inventada' })).s, 400);
});

// ── Devolver y reenviar ──
test('una novedad devuelta se puede reenviar y vuelve a Costos', opts, async () => {
  const cos = await sesion(C.costos);
  const n = (await crear(cos)).j;
  let r = await cos('POST', `/api/novedades/${n.id}/accion`, { accion: 'devolver', observacion: 'corregir', version: n.version });
  assert.equal(r.s, 200); assert.equal(r.j.estado, 'devuelta');
  assert.equal((await cos('POST', `/api/novedades/${n.id}/accion`, { accion: 'reenviar', version: r.j.version })).j.estado, 'pendiente_costos');
  assert.equal((await cos('POST', `/api/novedades/${n.id}/accion`, { accion: 'reenviar' })).s, 409, 'ya no está devuelta');
});

// ── Permisos por rol ──
test('Nómina no registra, edita ni anula; sin sesión no hay acceso a la API', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const n = (await crear(cos)).j;
  assert.equal((await nom('POST', '/api/novedades', form(datos(COORD)))).s, 403, 'Nómina no registra');
  assert.equal((await nom('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { version: n.version })))).s, 403, 'Nómina no edita');
  assert.equal((await nom('POST', `/api/novedades/${n.id}/accion`, { accion: 'anular', observacion: 'x', version: n.version })).s, 403, 'Nómina no anula');
  const sinSesion = await fetch(`${BASE}/api/novedades`, { redirect: 'manual', headers: { Accept: 'application/json' } });
  assert.ok([401, 302].includes(sinSesion.status), `sin sesión: ${sinSesion.status}`);
  assert.equal((await fetch(`${BASE}/adjuntos/1`, { redirect: 'manual' })).status === 200, false, 'adjuntos exigen sesión');
});

test('solo el administrador ve el Excel grupal; trae las hojas esperadas', opts, async () => {
  const adm = await sesion(C.admin), cos = await sesion(C.costos);
  const n = (await crear(cos)).j;
  assert.equal((await cos.raw('POST', '/exportar', new URLSearchParams({ ids: String(n.id) }))).status, 403, 'Costos no exporta el grupal');
  assert.equal((await cos.raw('POST', '/exportar', new URLSearchParams({ ids: String(n.id), modo: 'trabajadores' }))).status, 200, 'Costos sí exporta el individual');
  const r = await adm.raw('POST', '/exportar', new URLSearchParams({ ids: String(n.id) }));
  assert.equal(r.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Datos', 'RDT']);
  const cab = wb.getWorksheet('Datos').getRow(1).values.slice(1);
  assert.ok(cab.includes('ID novedad') && !cab.includes('Personas involucradas'), 'Datos sin «Personas involucradas»');
  let filas = 0; wb.getWorksheet('Datos').eachRow((row, i) => { if (i > 1 && row.values[1] === Number(n.id)) filas++; });
  assert.equal(filas, 2, 'una fila por grupo');
  assert.equal((await adm.raw('POST', '/exportar', new URLSearchParams({ ids: '' }))).status, 200, 'sin ids sale un archivo vacío, no un error');
});

// ── Adjuntos ──
test('adjuntos: acepta PDF válido, lo descarga y rechaza tipos o firmas falsas', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const ok = await crear(cos, {}, { 0: [{ nombre: 'soporte.pdf', tipo: 'application/pdf', bytes: PDF }] });
  assert.equal(ok.s, 201, JSON.stringify(ok.j));
  const adj = ok.j.grupos[0].archivos[0];
  assert.ok(adj && adj.id, 'el grupo 1 tiene su adjunto');
  const d = await cos.raw('GET', `/adjuntos/${adj.id}`);
  assert.equal(d.status, 200); assert.match(d.headers.get('content-type'), /pdf/);
  assert.deepEqual(Buffer.from(await d.arrayBuffer()), PDF);
  assert.equal((await nom.raw('GET', `/adjuntos/${adj.id}`)).status, 200, 'Nómina también lo ve');
  assert.equal((await cos.raw('GET', '/adjuntos/99999999')).status, 404);
  assert.equal((await crear(cos, {}, { 0: [{ nombre: 'nota.txt', tipo: 'text/plain', bytes: Buffer.from('hola') }] })).s, 400, 'extensión no permitida');
  assert.equal((await crear(cos, {}, { 0: [{ nombre: 'falso.pdf', tipo: 'application/pdf', bytes: Buffer.from('no soy un pdf') }] })).s, 400, 'firma falsa');
  assert.equal((await crear(cos, {}, { 0: [{ nombre: 'grande.pdf', tipo: 'application/pdf', bytes: Buffer.concat([PDF, Buffer.alloc(1024 * 1024)]) }] })).s, 400, 'más de 1 MB');
});

