// I1: al editar una novedad, (a) un grupo que solo tiene adjuntos pierde su aprobación si cambian sus adjuntos y
// (b) con algo ya aprobado por Nómina no se cambia la fecha, la zona ni el coordinador. Mismas variables de entorno que flujos.test.js (ver ayuda.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { C, opts, SB, T1, ctx, sesion, preparar, datos, form } = require('./ayuda');

let COORD = 0;
test.before(async () => { if (opts.skip) return; COORD = (await preparar()).coordinadorId; });

const pdf = (extra) => ({ nombre: 'soporte.pdf', tipo: 'application/pdf', bytes: Buffer.from(`%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n${extra}`) });
const apr = (call, id, cuerpo) => call('POST', `/api/novedades/${id}/aprobacion`, cuerpo);
/** Novedad de 2 grupos: el 1 solo con adjunto (sin trabajadores) y el 2 con un trabajador. */
const gruposAdj = () => [
  { tipo: 'faltante', servicios: [SB], observacion: '', adjuntos: [], detalles: [] },
  { tipo: 'faltante', servicios: [SB], observacion: '', adjuntos: [], detalles: [{ codigo: T1, unidad: 'Jornal', cantidad: 1, valor: 1000 }] },
];

test('fecha, zona y coordinador: se pueden cambiar sin aprobación de Nómina (se conservan las aprobaciones) y se bloquean con ella', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const r = await cos('POST', '/api/novedades', form(datos(COORD)));
  assert.equal(r.s, 201);
  let n = r.j;
  const a = n.grupos[0].detalles[0];
  // Solo Costos aprobó una fila: cambiar la fecha se permite y la aprobación de esa fila se conserva.
  n = (await apr(cos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'filas', filas: [{ t: a.t, id: a.id }] })).j;
  let e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { fecha: '2026-11-04', version: n.version })));
  assert.equal(e.s, 200, e.j.error);
  assert.equal(e.j.fechaNovedad, '2026-11-04');
  assert.equal(e.j.avance.costos, 1, 'la aprobación de Costos de la fila sin cambios se conserva');
  n = e.j;
  // Nómina aprueba esa fila: ahora cambiar la fecha se rechaza, y la novedad queda igual.
  const a2 = n.grupos[0].detalles[0];
  n = (await apr(nom, n.id, { accion: 'aprobar', etapa: 'nomina', alcance: 'filas', filas: [{ t: a2.t, id: a2.id }] })).j;
  e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { fecha: '2026-11-05', version: n.version })));
  assert.equal(e.s, 409); assert.match(e.j.error, /no se puede cambiar la fecha, la zona ni el coordinador/);
  // Sin cambiar la fecha, la zona ni el coordinador, editar otra cosa sí se permite.
  e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { fecha: '2026-11-04', descripcion: 'cambio de texto', version: n.version })));
  assert.equal(e.s, 200, e.j.error);
  assert.equal(e.j.avance.nomina, 1, 'la aprobación de Nómina de la fila sin cambios se conserva');
});

test('un grupo solo con adjuntos conserva su aprobación si los adjuntos no cambian y la pierde si se reemplazan', opts, async () => {
  const cos = await sesion(C.costos);
  const r = await cos('POST', '/api/novedades', form(datos(COORD, { grupos: gruposAdj() }), { 0: [pdf('uno')] }));
  assert.equal(r.s, 201, r.j.error);
  let n = r.j;
  n = (await apr(cos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 1 })).j;
  assert.equal(n.avance.costos, 1);
  const adjId = n.grupos[0].archivos[0].id;
  // Edita otra cosa y conserva el mismo adjunto: la aprobación del grupo se mantiene.
  const conserva = gruposAdj(); conserva[0].adjuntos = [adjId];
  let e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { grupos: conserva, descripcion: 'otro texto', version: n.version })));
  assert.equal(e.s, 200, e.j.error);
  assert.equal(e.j.avance.costos, 1, 'mismo adjunto: sigue aprobado');
  n = e.j;
  // Reemplaza el adjunto por otro: el grupo pierde su aprobación.
  e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { grupos: gruposAdj(), version: n.version }), { 0: [pdf('dos')] }));
  assert.equal(e.s, 200, e.j.error);
  assert.equal(e.j.avance.costos, 0, 'adjunto reemplazado: se pierde la aprobación');
});

test('un grupo solo con adjuntos aprobado por Nómina no permite cambiar sus adjuntos', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const r = await cos('POST', '/api/novedades', form(datos(COORD, { grupos: gruposAdj() }), { 0: [pdf('uno')] }));
  let n = r.j;
  n = (await apr(cos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 1 })).j;
  n = (await apr(nom, n.id, { accion: 'aprobar', etapa: 'nomina', alcance: 'grupo', grupo: 1 })).j;
  assert.equal(n.avance.nomina, 1);
  const e = await cos('PUT', `/api/novedades/${n.id}`, form(datos(COORD, { grupos: gruposAdj(), version: n.version }), { 0: [pdf('dos')] }));
  assert.equal(e.s, 409); assert.match(e.j.error, /Nómina ya aprobó/);
});

// ── I3: quitar un grupo renumera los siguientes; sus aprobaciones deben seguir a su fila ──
test('quitar el grupo 1 no pierde las aprobaciones (Costos y Nómina) de las filas del grupo siguiente', opts, async () => {
  const cos = await sesion(C.costos), nom = await sesion(C.nomina);
  const r = await cos('POST', '/api/novedades', form(datos(COORD)));
  assert.equal(r.s, 201);
  let n = r.j;
  assert.equal(n.grupos.length, 2);
  // Aprueban solo el grupo 2 (Costos y luego Nómina); el grupo 1 queda pendiente, así la novedad sigue editable.
  n = (await apr(cos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 2 })).j;
  n = (await apr(nom, n.id, { accion: 'aprobar', etapa: 'nomina', alcance: 'grupo', grupo: 2 })).j;
  assert.deepEqual([n.avance.costos, n.avance.nomina], [1, 1]);
  // Se quita el grupo 1: el que era grupo 2 pasa a ser el 1 y conserva sus dos aprobaciones.
  const soloSegundo = datos(COORD, { version: n.version }); soloSegundo.grupos = [soloSegundo.grupos[1]];
  const e = await cos('PUT', `/api/novedades/${n.id}`, form(soloSegundo));
  assert.equal(e.s, 200, e.j.error);
  assert.equal(e.j.grupos.length, 1);
  assert.deepEqual(e.j.avance, { total: 1, costos: 1, nomina: 1 }, 'la fila sigue aprobada por Costos y por Nómina');
  assert.equal(e.j.estado, 'completada');
});

test('quitar un grupo sí pierde la aprobación de la fila cuyo contenido cambió', opts, async () => {
  const cos = await sesion(C.costos);
  const r = await cos('POST', '/api/novedades', form(datos(COORD)));
  let n = r.j;
  n = (await apr(cos, n.id, { accion: 'aprobar', etapa: 'costos', alcance: 'grupo', grupo: 2 })).j;
  const soloSegundo = datos(COORD, { version: n.version }); soloSegundo.grupos = [soloSegundo.grupos[1]];
  soloSegundo.grupos[0].detalles[0].valor = 77777; // la fila aprobada cambia de valor
  const e = await cos('PUT', `/api/novedades/${n.id}`, form(soloSegundo));
  assert.equal(e.s, 200, e.j.error);
  assert.deepEqual(e.j.avance, { total: 1, costos: 0, nomina: 0 });
});
