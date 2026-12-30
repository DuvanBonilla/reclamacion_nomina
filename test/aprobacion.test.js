// Pruebas de integración del flujo de aprobación por fila (Costos -> Nómina), devolver, editar, anular y reabrir.
//
// Necesitan el servidor corriendo contra una BASE DE DATOS DE PRUEBA (crean novedades reales). Si no se configuran, se omiten
// y `npm test` sigue funcionando solo con las pruebas unitarias.
//
//   TEST_BASE_URL=http://127.0.0.1:3000   TEST_COSTOS=usuario:clave   TEST_NOMINA=usuario:clave   TEST_ADMIN=usuario:clave
//   (opcional) TEST_ZONA=...  TEST_SUBZONA=...  TEST_COORDINADOR_ID=1  TEST_SERV_A=4463  TEST_SERV_B=4464  (si no se indican, zona, zona específica y coordinador se toman de la sede activa de Costos)
//   (opcional) TEST_TRAB="7001,7002,7003"  (códigos de trabajador que existan en el catálogo)
//
// Con DATOS_PRUEBA=true en el .env del servidor, esos valores por defecto ya existen.
const test = require('node:test');
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL;
const cred = (v) => (v && v.includes(':') ? v.split(':') : null);
const C = { costos: cred(process.env.TEST_COSTOS), nomina: cred(process.env.TEST_NOMINA), admin: cred(process.env.TEST_ADMIN) };
const listo = Boolean(BASE && C.costos && C.nomina && C.admin);
const opts = { skip: listo ? false : 'Define TEST_BASE_URL, TEST_COSTOS, TEST_NOMINA y TEST_ADMIN para correr estas pruebas.' };

// Las pruebas trabajan en la sede que Costos tiene activa por defecto (según los permisos de sede que ya tiene asignados), con su primera zona,
// su primera zona específica y un coordinador activo de esa sede. Se pueden fijar con TEST_ZONA, TEST_SUBZONA y TEST_COORDINADOR_ID.
let ZONA = process.env.TEST_ZONA, SUBZONA = process.env.TEST_SUBZONA;
let COORD = Number(process.env.TEST_COORDINADOR_ID || 0);
let SEDE = null; // id de la sede de trabajo (se toma antes de las pruebas)
const SEDES = { 'Santa Marta': 1, 'Urabá': 2 };
const SA = process.env.TEST_SERV_A || '4463', SB = process.env.TEST_SERV_B || '4464';
const [T1, T2, T3] = (process.env.TEST_TRAB || '7001,7002,7003').split(',');

/** Inicia sesión y devuelve una función call(método, url, cuerpo) -> { s: estado HTTP, j: JSON }. `sede` = id de la sede activa (1 = Santa Marta, 2 = Urabá); por defecto la sede de trabajo de las pruebas; null = no elegir. */
async function sesion([usuario, clave], sede = SEDE) {
  const r = await fetch(`${BASE}/login`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE },
    body: `usuario=${encodeURIComponent(usuario)}&clave=${encodeURIComponent(clave)}`,
  });
  const ck = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.ok(ck, `No se pudo iniciar sesión con ${usuario}: revisa el usuario y la clave en el .env (y que la cuenta esté activa; 5 intentos fallidos bloquean 15 minutos).`);
  /** Elige la sede activa de la sesión (como el selector de la barra superior). */
  const elegirSede = (id) => fetch(`${BASE}/sede`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: ck, Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `sedeId=${id}`,
  });
  if (sede) assert.notEqual((await elegirSede(sede)).status, 403, `${usuario} no tiene acceso a la sede ${sede} (1 = Santa Marta, 2 = Urabá): dale el permiso en Configuración para correr las pruebas.`);
  const call = async (method, url, body) => {
    const h = { Cookie: ck, Origin: BASE };
    let b = body;
    if (body && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b });
    return { s: res.status, j: await res.json().catch(() => ({})) };
  };
  /** Igual que call pero devuelve la Response cruda (descargas) y acepta un URLSearchParams como formulario. */
  call.raw = (method, url, body) => fetch(BASE + url, { method, headers: { Cookie: ck, Origin: BASE }, body });
  call.sede = elegirSede;
  return call;
}

/** Datos que la página de Novedades trae embebidos (coordinadores, zonas…) para la sede activa de esa sesión. */
const datosPagina = async (call) => JSON.parse((await (await call.raw('GET', '/novedades')).text()).match(/<script type="application\/json" id="datos-app">([\s\S]*?)<\/script>/)[1]);

/** Antes de las pruebas: toma la sede activa de Costos y de ella la zona, la zona específica y un coordinador activo (viajan embebidos en la página de Novedades). */
test.before(async () => {
  if (!listo) return;
  const d = await datosPagina(await sesion(C.costos, null));
  SEDE = SEDES[d.usuario.sede];
  assert.ok(SEDE, `No se reconoce la sede activa de ${C.costos[0]} (${d.usuario.sede}).`);
  const zona = Object.keys(d.zonas)[0];
  assert.ok(zona, `La sede ${d.usuario.sede} no tiene zonas.`);
  ZONA ||= zona; SUBZONA ||= d.zonas[zona][0];
  if (!COORD) {
    const c = d.coordinadores.find((x) => x.activo);
    assert.ok(c, `No hay coordinadores activos en ${d.usuario.sede}: crea uno o define TEST_COORDINADOR_ID.`);
    COORD = c.id;
  }
});

/** Cuerpo de una novedad de 3 grupos: cambio de valor con 2 trabajadores (grupo 1) y saldo faltante con 1 (grupo 2). */
const datos = (extra = {}) => ({
  fecha: '2026-11-03', zona: ZONA, subzona: SUBZONA, coordinadorId: COORD, descripcion: 'prueba automática',
  grupos: [
    { tipo: 'cambio_valor', servicios: [SA], observacion: '', adjuntos: [], detalles: [
      { codigo: T1, unidad: 'Jornal', cantidad: 1, valor: 100000 }, { codigo: T2, unidad: 'Jornal', cantidad: 1, valor: 200000 }] },
    { tipo: 'faltante', servicios: [SB], observacion: '', adjuntos: [], detalles: [{ codigo: T3, unidad: 'Jornal', cantidad: 1, valor: 50000 }] },
  ],
  ...extra,
});
const form = (d) => { const f = new FormData(); f.append('datos', JSON.stringify(d)); return f; };
const fila = (d) => ({ t: d.t, id: d.id });
const apr = (call, id, cuerpo) => call('POST', `/api/novedades/${id}/aprobacion`, cuerpo);

/** Crea una novedad de prueba como Costos y devuelve { id, n } (n = novedad con avance y ids de fila). */
async function nueva(cos) {
  const r = await cos('POST', '/api/novedades', form(datos()));
  assert.equal(r.s, 201, `crear: ${r.s} ${r.j.error || ''}`);
  return { id: r.j.id, n: r.j };
}

test('una novedad nueva tiene una unidad por trabajador y 0 aprobadas', opts, async () => {
  const cos = await sesion(C.costos);
  const { n } = await nueva(cos);
  assert.deepEqual(n.avance, { total: 3, costos: 0, nomina: 0 });
  assert.equal(n.estado, 'pendiente_costos');
});

test('los tipos que ya no se ofrecen (pagar valor y servicios a pagar) se rechazan al crear y al agregarlos al editar', opts, async () => {
  const cos = await sesion(C.costos);
  const grupo = (tipo) => ({ tipo, servicios: [SA], observacion: '', adjuntos: [], detalles: [{ codigo: T1, unidad: 'Jornal', cantidad: 1, valor: 1000 }] });
  for (const tipo of ['pagar_valor', 'servicios_pagar']) {
    const r = await cos('POST', '/api/novedades', form(datos({ grupos: [grupo(tipo)] })));
    assert.equal(r.s, 400, `${tipo}: ${r.s}`);
    assert.match(r.j.error, /ya no está disponible/);
  }
  const { id, n } = await nueva(cos);
  const e = await cos('PUT', `/api/novedades/${id}`, form(datos({ version: n.version, grupos: [...datos().grupos, grupo('pagar_valor')] })));
  assert.equal(e.s, 400, `editar: ${e.s}`);
  assert.match(e.j.error, /ya no está disponible/);
});

test('Nómina no puede aprobar lo que Costos no aprobó, ni actuar como Costos', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const { id } = await nueva(cos);
  assert.equal((await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad' })).s, 409);
  assert.equal((await apr(nom, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' })).s, 403);
});

test('el estado se calcula: aprobar fila a fila hasta completar Costos y luego Nómina', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const { id, n } = await nueva(cos);
  const [a, b] = n.grupos[0].detalles, c = n.grupos[1].detalles[0];
  let r = await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [fila(a)] });
  assert.equal(r.s, 200); assert.equal(r.j.avance.costos, 1); assert.equal(r.j.estado, 'pendiente_costos');
  // Nómina ya puede aprobar esa fila aunque la novedad siga en Costos
  r = await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'filas', filas: [fila(a)] });
  assert.equal(r.s, 200); assert.equal(r.j.avance.nomina, 1); assert.equal(r.j.estado, 'pendiente_costos');
  r = await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [fila(b), fila(c)] });
  assert.equal(r.j.estado, 'pendiente_nomina');
  r = await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad' });
  assert.equal(r.j.estado, 'completada'); assert.equal(r.j.avance.nomina, 3);
});

test('aprobar un grupo solo afecta a ese grupo; una fila inexistente da 409', opts, async () => {
  const cos = await sesion(C.costos);
  const { id } = await nueva(cos);
  const r = await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 2 });
  assert.equal(r.s, 200); assert.equal(r.j.avance.costos, 1);
  assert.equal((await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [{ t: 's', id: 99999999 }] })).s, 409);
});

test('devolver exige observación y conserva lo aprobado de las demás filas', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const { id, n } = await nueva(cos);
  const [a, b] = n.grupos[0].detalles;
  await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' });
  await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'filas', filas: [fila(b)] });
  const cuerpo = { accion: 'devolver', etapa: 'nomina', alcance: 'filas', filas: [fila(a)] };
  assert.equal((await apr(nom, id, cuerpo)).s, 400);
  const r = await apr(nom, id, { ...cuerpo, observacion: 'soporte incorrecto' });
  assert.equal(r.s, 200); assert.equal(r.j.estado, 'devuelta');
  assert.equal(r.j.avance.nomina, 1, 'la fila b conserva su aprobación de Nómina');
  assert.equal(r.j.avance.costos, 2, 'la fila devuelta pierde su aprobación; Costos conserva las otras');
});

test('editar conserva aprobaciones de lo que no cambió y rechaza cambiar lo aprobado por Nómina', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const { id, n } = await nueva(cos);
  const [a, b] = n.grupos[0].detalles;
  await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' });
  await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'filas', filas: [fila(a)] });
  let r = await apr(nom, id, { accion: 'devolver', etapa: 'nomina', alcance: 'filas', filas: [fila(b)], observacion: 'corregir valor' });
  assert.equal(r.j.estado, 'devuelta');
  // 1) Cambiar solo la fila devuelta (b): se permite; la fila a conserva sus aprobaciones.
  const d1 = datos({ version: r.j.version });
  d1.grupos[0].detalles[1].valor = 250000;
  r = await cos('PUT', `/api/novedades/${id}`, form(d1));
  assert.equal(r.s, 200, `editar: ${r.s} ${r.j.error || ''}`);
  assert.equal(r.j.avance.nomina, 1); assert.ok(r.j.avance.costos >= 1);
  // 2) Cambiar la fila a (aprobada por Nómina): 409.
  const d2 = datos({ version: r.j.version });
  d2.grupos[0].detalles[0].valor = 111111;
  assert.equal((await cos('PUT', `/api/novedades/${id}`, form(d2))).s, 409);
});

test('anular se bloquea con filas aprobadas por Nómina; reabrir borra aprobaciones', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina), adm = await sesion(C.admin);
  const { id } = await nueva(cos);
  await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' });
  let r = await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad' });
  assert.equal(r.j.estado, 'completada');
  const anular = await cos('POST', `/api/novedades/${id}/accion`, { accion: 'anular', observacion: 'prueba', version: r.j.version });
  assert.equal(anular.s, 409);
  r = await adm('POST', `/api/novedades/${id}/accion`, { accion: 'reabrir', observacion: 'prueba', version: r.j.version });
  assert.equal(r.s, 200); assert.deepEqual(r.j.avance, { total: 3, costos: 0, nomina: 0 }); assert.equal(r.j.estado, 'pendiente_costos');
  const ok = await cos('POST', `/api/novedades/${id}/accion`, { accion: 'anular', observacion: 'prueba', version: r.j.version });
  assert.equal(ok.s, 200); assert.equal(ok.j.estado, 'anulada');
});

test('una versión desactualizada se rechaza con 409', opts, async () => {
  const cos = await sesion(C.costos);
  const { id, n } = await nueva(cos);
  await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 2 });
  const r = await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad', version: n.version });
  assert.equal(r.s, 409);
});

test('dos aprobaciones simultáneas con la misma versión: solo entra una', opts, async () => {
  const cos = await sesion(C.costos);
  const { id, n } = await nueva(cos);
  const rs = await Promise.all([1, 2].map((g) => apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: g, version: n.version })));
  assert.deepEqual(rs.map((r) => r.s).sort(), [200, 409]);
});

/** POST /exportar en modo «trabajadores»; devuelve las filas de datos de la hoja como objetos {Encabezado: valor}. */
async function exportarTrab(cookieDe, ids, extra = {}) {
  const ExcelJS = require('exceljs');
  const r = await cookieDe.raw('POST', '/exportar', new URLSearchParams({ ids: ids.join(','), modo: 'trabajadores', ...extra }));
  assert.equal(r.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await r.arrayBuffer()));
  const ws = wb.getWorksheet('Trabajadores');
  const cab = ws.getRow(1).values.slice(1);
  const filas = [];
  // Las filas de trabajadores llevan el ID de novedad (número); la fila en blanco y los «Totales por tipo» del final se ignoran.
  ws.eachRow((row, n) => { if (n > 1 && typeof row.values[1] === 'number') filas.push(Object.fromEntries(cab.map((c, i) => [c, row.values[i + 1]]))); });
  return filas;
}

test('Exportar por trabajador filtra por estado y adjunto de cada fila, y muestra el estado de la fila', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const { id, n } = await nueva(cos);
  const [a] = n.grupos[0].detalles;
  await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [fila(a)] });
  // a: Costos aprobó (pendiente de Nómina); b y c: pendientes de Costos.
  const todas = await exportarTrab(cos, [id]);
  assert.equal(todas.length, 3);
  const pn = await exportarTrab(cos, [id], { estado: 'pendiente_nomina' });
  assert.equal(pn.length, 1);
  assert.equal(pn[0]['Estado del trabajador'], 'Pendiente Nómina');
  const pc = await exportarTrab(cos, [id], { estado: 'pendiente_costos' });
  assert.equal(pc.length, 2);
  assert.ok(pc.every((f) => f['Estado del trabajador'] === 'Pendiente Costos'));
  await apr(nom, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'filas', filas: [fila(a)] });
  const ap = await exportarTrab(cos, [id], { estado: 'completada' });
  assert.equal(ap.length, 1); assert.equal(ap[0]['Estado del trabajador'], 'Aprobada');
  assert.equal((await exportarTrab(cos, [id], { adjunto: '1' })).length, 0, 'sin adjuntos no sale ninguna fila');
});

test('GET /api/novedades: limita por periodo pero siempre incluye lo pendiente o devuelto', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const crear = async (fecha) => { const r = await cos('POST', '/api/novedades', form(datos({ fecha }))); assert.equal(r.s, 201); return r.j.id; };
  const aprobada = await crear('2026-03-05');
  await apr(cos, aprobada, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' });
  assert.equal((await apr(nom, aprobada, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad' })).j.estado, 'completada');
  const pendiente = await crear('2026-03-06');
  const ids = async (q) => { const r = await cos('GET', `/api/novedades${q}`); assert.equal(r.s, 200, `GET ${q}`); return r.j.novedades.map((n) => n.id); };
  const desdeJulio = await ids('?desde=2026-07-01');
  assert.ok(!desdeJulio.includes(aprobada), 'una aprobada anterior al periodo no se carga');
  assert.ok(desdeJulio.includes(pendiente), 'una pendiente anterior al periodo sí se carga');
  const todo = await ids('');
  assert.ok(todo.includes(aprobada) && todo.includes(pendiente), 'sin periodo salen todas');
  assert.ok((await ids('?desde=2026-03-05&hasta=2026-03-05')).includes(aprobada), 'el rango exacto la incluye');
  assert.equal((await cos('GET', '/api/novedades?desde=2026-02-31')).s, 400, 'fecha inexistente');
});

test('sedes: cada sede solo ve sus novedades, zonas y coordinadores (el administrador también)', opts, async (t) => {
  const otra = 3 - SEDE; // la otra sede (ids 1 y 2)
  const adm = await sesion(C.admin, otra);
  const dAdm = await datosPagina(adm);
  const zonaO = Object.keys(dAdm.zonas)[0], subO = dAdm.zonas[zonaO][0];
  // Se usa un coordinador activo que ya exista en la otra sede (la prueba no crea coordinadores).
  const coordO = dAdm.coordinadores.find((x) => x.activo);
  if (!coordO) return t.skip('La otra sede no tiene coordinadores activos');
  const coordId = coordO.id;
  const ajena = { zona: zonaO, subzona: subO, coordinadorId: coordId };
  // El coordinador de la sede de trabajo no sirve en la otra sede, ni la zona de la otra sede en la de trabajo.
  assert.equal((await adm('POST', '/api/novedades', form(datos({ ...ajena, coordinadorId: COORD })))).s, 400, 'coordinador de otra sede');
  const nueva = await adm('POST', '/api/novedades', form(datos(ajena)));
  assert.equal(nueva.s, 201);
  const id = nueva.j.id;
  const ids = async (call) => (await call('GET', '/api/novedades')).j.novedades.map((n) => n.id);
  assert.ok((await ids(adm)).includes(id), 'la sede de la novedad la ve');
  const cos = await sesion(C.costos);
  assert.ok(!(await ids(cos)).includes(id), 'la otra sede no la ve');
  // El Excel también respeta la sede: pidiendo el id de la otra sede no sale; desde su propia sede sí.
  const enExcel = async (call) => {
    const ExcelJS = require('exceljs');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await (await call.raw('POST', '/exportar', new URLSearchParams({ ids: String(id) }))).arrayBuffer()));
    let hay = false; wb.getWorksheet('Datos').eachRow((row, n) => { if (n > 1 && row.values[1] === Number(id)) hay = true; });
    return hay;
  };
  assert.equal((await exportarTrab(cos, [id])).length, 0, 'el Excel individual no trae novedades de otra sede');
  assert.equal((await cos.raw('POST', '/exportar', new URLSearchParams({ ids: String(id) }))).status, 403, 'el Excel grupal es solo del administrador');
  assert.equal(await enExcel(adm), true, 'el Excel de su propia sede sí la trae');
  assert.equal((await cos('POST', '/api/novedades', form(datos({ zona: zonaO, subzona: subO })))).s, 403, 'no registra en una zona de otra sede');
  assert.equal((await apr(cos, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad' })).s, 404, 'no actúa sobre novedades de otra sede');
  // Si Costos tiene permiso para la otra sede, al cambiarla con el selector sí la ve; si no, el cambio se rechaza y sigue sin verla.
  const cambio = await cos.sede(otra);
  if (cambio.status === 302) assert.ok((await ids(cos)).includes(id), 'al cambiar de sede la ve');
  else { assert.equal(cambio.status, 403); assert.ok(!(await ids(cos)).includes(id), 'sin permiso de esa sede no la ve'); }
});
