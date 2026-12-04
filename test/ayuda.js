// Ayudas compartidas por las pruebas de integración nuevas (flujos.test.js). No contiene pruebas.
// Mismas variables de entorno que aprobacion.test.js: TEST_BASE_URL, TEST_COSTOS, TEST_NOMINA, TEST_ADMIN (usuario:clave).
const assert = require('node:assert/strict');

const BASE = process.env.TEST_BASE_URL;
const cred = (v) => (v && v.includes(':') ? v.split(':') : null);
const C = { costos: cred(process.env.TEST_COSTOS), nomina: cred(process.env.TEST_NOMINA), admin: cred(process.env.TEST_ADMIN) };
const listo = Boolean(BASE && C.costos && C.nomina && C.admin);
const opts = { skip: listo ? false : 'Define TEST_BASE_URL, TEST_COSTOS, TEST_NOMINA y TEST_ADMIN para correr estas pruebas.' };

// Contexto de trabajo: la sede que Costos tiene activa por defecto (según los permisos de sede que ya tiene asignados) y de ella la primera zona,
// la primera zona específica y un coordinador activo. Lo llena preparar(); TEST_ZONA, TEST_SUBZONA y TEST_COORDINADOR_ID lo fijan a mano.
const ctx = { sede: null, zona: process.env.TEST_ZONA, subzona: process.env.TEST_SUBZONA, coordinadorId: Number(process.env.TEST_COORDINADOR_ID || 0) };
const SEDES = { 'Santa Marta': 1, 'Urabá': 2 };
const SA = process.env.TEST_SERV_A || '4463', SB = process.env.TEST_SERV_B || '4464';
const [T1, T2, T3] = (process.env.TEST_TRAB || '7001,7002,7003').split(',');

/** Inicia sesión y devuelve call(método, url, cuerpo) -> { s, j }; call.raw devuelve la Response. `sede` = id de la sede activa (1 = Santa Marta, 2 = Urabá); por defecto la sede de trabajo (ctx.sede); null = no elegir. */
async function sesion([usuario, clave], sede = ctx.sede) {
  const r = await fetch(`${BASE}/login`, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: BASE },
    body: `usuario=${encodeURIComponent(usuario)}&clave=${encodeURIComponent(clave)}`,
  });
  const ck = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  assert.ok(ck, `No se pudo iniciar sesión con ${usuario}: revisa el usuario y la clave en el .env (y que la cuenta esté activa; 5 intentos fallidos bloquean 15 minutos).`);
  if (sede) {
    const s = await fetch(`${BASE}/sede`, { method: 'POST', redirect: 'manual', headers: { Cookie: ck, Origin: BASE, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `sedeId=${sede}` });
    assert.notEqual(s.status, 403, `${usuario} no tiene acceso a la sede ${sede} (1 = Santa Marta, 2 = Urabá): dale el permiso en Configuración para correr las pruebas.`);
  }
  const call = async (method, url, body) => {
    const h = { Cookie: ck, Origin: BASE };
    let b = body;
    if (body && !(body instanceof FormData)) { h['Content-Type'] = 'application/json'; b = JSON.stringify(body); }
    const res = await fetch(BASE + url, { method, headers: h, body: b });
    return { s: res.status, j: await res.json().catch(() => ({})) };
  };
  call.raw = (method, url, body) => fetch(BASE + url, { method, redirect: 'manual', headers: { Cookie: ck, Origin: BASE }, body });
  return call;
}

/** Datos embebidos en la página de Novedades de esa sesión (coordinadores, zonas…). */
const datosPagina = async (call) => JSON.parse((await (await call.raw('GET', '/novedades')).text()).match(/<script type="application\/json" id="datos-app">([\s\S]*?)<\/script>/)[1]);

/** Llena ctx una sola vez con la sede activa de Costos y de ella la zona, la zona específica y un coordinador activo. */
async function preparar() {
  if (ctx.sede) return ctx;
  const d = await datosPagina(await sesion(C.costos, null));
  const sede = SEDES[d.usuario.sede];
  assert.ok(sede, `No se reconoce la sede activa de ${C.costos[0]} (${d.usuario.sede}).`);
  const zona = Object.keys(d.zonas)[0];
  assert.ok(zona, `La sede ${d.usuario.sede} no tiene zonas.`);
  ctx.zona ||= zona; ctx.subzona ||= d.zonas[zona][0];
  if (!ctx.coordinadorId) {
    const c = d.coordinadores.find((x) => x.activo);
    assert.ok(c, `No hay coordinadores activos en ${d.usuario.sede}: crea uno o define TEST_COORDINADOR_ID.`);
    ctx.coordinadorId = c.id;
  }
  ctx.sede = sede;
  return ctx;
}

/** Cuerpo de una novedad de 2 grupos (cambio de valor con 2 trabajadores y faltante con 1). `extra` se mezcla al final. */
const datos = (coordinadorId, extra = {}) => ({
  fecha: '2026-11-03', zona: ctx.zona, subzona: ctx.subzona, coordinadorId, descripcion: 'prueba automática',
  grupos: [
    { tipo: 'cambio_valor', servicios: [SA], observacion: '', adjuntos: [], detalles: [
      { codigo: T1, unidad: 'Jornal', cantidad: 1, valor: 100000 }, { codigo: T2, unidad: 'Jornal', cantidad: 1, valor: 200000 }] },
    { tipo: 'faltante', servicios: [SB], observacion: '', adjuntos: [], detalles: [{ codigo: T3, unidad: 'Jornal', cantidad: 1, valor: 50000 }] },
  ],
  ...extra,
});

/** FormData multipart: campo «datos» + archivos del grupo N en «archivos_N» (archivos = { N: [{ nombre, tipo, bytes }] }). */
const form = (d, archivos = {}) => {
  const f = new FormData();
  f.append('datos', JSON.stringify(d));
  for (const [n, lista] of Object.entries(archivos)) lista.forEach((a) => f.append(`archivos_${n}`, new Blob([a.bytes], { type: a.tipo }), a.nombre));
  return f;
};

module.exports = { BASE, C, listo, opts, SA, SB, T1, T2, T3, ctx, sesion, datosPagina, preparar, datos, form };
