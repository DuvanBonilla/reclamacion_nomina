/**
 * @fileoverview Rutas de Novedades: páginas (lista, registrar, editar) y API (crear, editar, acciones de aprobación, adjuntos). Valida permisos, sede y datos antes de llamar al servicio.
 */

const { Router } = require('express');
const multer = require('multer');
const fs = require('fs');
const db = require('../../config/db');
const { asyncH, ErrorApp } = require('../../utils/errores');
const { MAX_BYTES, MAX_ARCHIVOS, absoluta, esS3, abrirS3 } = require('../adjuntos/adjuntos.service');
const V = require('../../utils/validar');
const { vistaDatos } = require('../datosApp');
const repo = require('./novedades.repo');
const svc = require('./novedades.service');

const router = Router();
/** Multer en memoria: cada archivo ≤ MAX_BYTES (1 MB); hasta MAX_ARCHIVOS×20 archivos (20 grupos) y 5 campos de texto. */
const subida = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: MAX_ARCHIVOS * 20, fields: 5 } });
/**
 * Lee y valida :id de la URL.
 * @param {express.Request} req
 * @returns {number} Id entero seguro ≥ 1.
 * @throws {ErrorApp} 404 si no es un id válido.
 */
const idValido = (req) => { const id = Number(req.params.id); if (!Number.isSafeInteger(id) || id < 1) throw new ErrorApp(404, 'La novedad no existe.'); return id; };

/**
 * Los datos de la novedad viajan como JSON en el campo "datos"; los archivos, en "archivos".
 *
 * Parsea el campo multipart "datos" (JSON con la novedad).
 * @param {express.Request} req
 * @returns {object} Objeto de la novedad sin validar (la validación la hace el servicio).
 * @throws {ErrorApp} 400 'Datos inválidos.' si no es JSON.
 */
const leerDatos = (req) => {
  try { return JSON.parse(req.body.datos); } catch (_) { throw new ErrorApp(400, 'Datos inválidos.'); }
};
/**
 * Los archivos llegan en campos "archivos_0", "archivos_1"… (uno por grupo).
 *
 * Middleware que procesa el multipart (campo "datos" + archivos_N) y traduce los errores de multer
 * a mensajes en español: tamaño > 1 MB, demasiados archivos por grupo o lectura fallida.
 * Deja los archivos en req.files y el texto en req.body.
 */
const recibir = (req, res, next) => subida.any()(req, res, (err) => {
  if (!err) return next();
  if (err.code === 'LIMIT_FILE_SIZE') return next(new ErrorApp(400, 'Cada archivo puede pesar máximo 1 MB.'));
  if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') return next(new ErrorApp(400, `Cada grupo admite máximo ${MAX_ARCHIVOS} archivos adjuntos.`));
  return next(new ErrorApp(400, 'No se pudieron leer los archivos adjuntos.'));
});

// ── Páginas ──
/** GET /novedades — Página del listado/seguimiento. Los datos viajan embebidos (vistaDatos) y la tabla se arma en el cliente. */
router.get('/novedades', vistaDatos, (req, res) =>
  res.render('novedades/index', {
    titulo: 'Novedades', subtitulo: '', activo: 'novedades',
    scripts: ['detalle.js', 'rango.js', 'novedades.js', 'filtros-movil.js', 'tarjetas-movil.js'],
  }));

/**
 * Registro en página completa. Editar reutiliza la misma pantalla.
 *
 * Arma la cadena de middlewares de la página del formulario.
 * 1) Si el :id no es numérico deja pasar a la siguiente ruta; 2) exige permiso: editar -> 'editar',
 * crear -> algún 'registrar_*' (si falta, responde 403 con la página de acceso restringido); 3) carga datos; 4) renderiza novedades/form.
 * @param {'crear'|'editar'} modo
 * @returns {Function[]} Middlewares para router.get(...).
 */
const formulario = (modo) => [
  (req, res, next) => (req.params.id && !/^\d+$/.test(req.params.id) ? next('route') : next()),
  (req, res, next) => {
    /** Registrar exige algún permiso de registro; editar, el permiso de editar. */
    const ok = modo === 'editar' ? req.usuario.permisos.includes('editar') : req.usuario.permisos.some((p) => p.startsWith('registrar_'));
    if (ok) return next();
    return vistaDatos(req, res, (err) => (err ? next(err) : res.status(403).render('acceso-restringido', { titulo: 'Acceso restringido', activo: 'novedades' })));
  },
  vistaDatos,
  (req, res) => res.render('novedades/form', {
    titulo: modo === 'editar' ? 'Editar novedad' : 'Registro de novedad',
    subtitulo: '', activo: 'novedades', modo, idBase: req.params.id || '', scripts: ['formulario-pagina.js'],
  }),
];
/** GET /novedades/nueva — Página para registrar una novedad (exige poder registrar algún tipo). */
router.get('/novedades/nueva', ...formulario('crear'));
/** GET /novedades/:id/editar — Página para editar una novedad (exige el permiso de editar). */
router.get('/novedades/:id/editar', ...formulario('editar'));

// ── API ──
/**
 * GET /api/novedades?desde=AAAA-MM-DD&hasta=AAAA-MM-DD — Novedades visibles del periodo (por fecha de la novedad) más todas las pendientes
 * o devueltas. Sin `desde` ni `hasta` devuelve todas. Misma forma que las novedades embebidas en cada página: { novedades }.
 */
router.get('/api/novedades', asyncH(async (req, res) => {
  /**
   * Valida una fecha opcional AAAA-MM-DD de la URL; sin valor devuelve undefined.
   * @param {string} [v]
   * @returns {string|undefined}
   */
  const fecha = (v) => (v ? V.fechaISO(v, { campo: 'La fecha' }) : undefined);
  res.json({ novedades: await repo.listar(req.usuario, { desde: fecha(req.query.desde), hasta: fecha(req.query.hasta) }) });
}));
/** POST /api/novedades — Crea una novedad (multipart: datos + archivos_N). 201 con la novedad creada. Errores de validación: 400. */
router.post('/api/novedades', recibir, asyncH(async (req, res) => {
  res.status(201).json(await svc.crear(req.usuario, leerDatos(req), req.files));
}));
/** PUT /api/novedades/:id — Reemplaza los datos de una novedad editable (pendiente de Costos o devuelta). Mismo multipart que crear; cada grupo conserva los adjuntos listados en su campo `adjuntos` (ids). */
router.put('/api/novedades/:id', recibir, asyncH(async (req, res) => {
  res.json(await svc.editar(req.usuario, idValido(req), leerDatos(req), req.files));
}));
/** POST /api/novedades/:id/accion — Cambia el estado. Cuerpo: { accion, observacion }. Acciones: aprobarCostos, aprobarNomina, devolver, reenviar, anular, reabrir (ver TRANSICIONES en novedades.service). Responde con la novedad actualizada. */
router.post('/api/novedades/:id/accion', asyncH(async (req, res) => {
  const { accion, observacion, version } = req.body || {};
  res.json(await svc.transicion(req.usuario, idValido(req), String(accion), observacion, version));
}));
/**
 * POST /api/novedades/:id/aprobacion — Aprueba o devuelve por trabajador, por grupo o por novedad completa.
 * Cuerpo: { accion: 'aprobar'|'devolver', etapa: 'costos'|'nomina'|'auto', alcance: 'novedad'|'grupo'|'filas', grupo?, filas?: [{t, id}], observacion?, version }.
 * Responde con la novedad actualizada (ver aprobacion en novedades.service).
 */
router.post('/api/novedades/:id/aprobacion', asyncH(async (req, res) => {
  res.json(await svc.aprobacion(req.usuario, idValido(req), req.body));
}));

// ── Descarga de adjuntos (autorizada por la visibilidad de la novedad) ──
/**
 * GET /adjuntos/:id — Descarga/visualiza un adjunto. Solo si el usuario puede ver su novedad.
 * PDF se muestra en línea; .xlsx se descarga. Se envía con CSP restrictiva (sandbox) por seguridad.
 * 404 si el id es inválido, no existe, no es visible o el archivo ya no está en disco.
 */
router.get('/adjuntos/:id', asyncH(async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new ErrorApp(404, 'Archivo no encontrado.');
  const { rows } = await db.query('SELECT novedad_id, nombre, ruta FROM adjuntos WHERE id = $1', [id]);
  const a = rows[0];
  if (!a || !(await repo.obtener(req.usuario, Number(a.novedad_id)))) throw new ErrorApp(404, 'Archivo no encontrado.');
  const deS3 = esS3(a.ruta);
  const ruta = deS3 ? null : absoluta(a.ruta);
  if (!deS3 && !fs.existsSync(ruta)) throw new ErrorApp(404, 'El archivo ya no está disponible.');
  const flujoS3 = deS3 ? await abrirS3(a.ruta) : null;
  const esPdf = /\.pdf$/i.test(a.nombre);
  res.set('Content-Security-Policy', "default-src 'none'; sandbox");
  res.type(esPdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `${esPdf ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`);
  (flujoS3 || fs.createReadStream(ruta)).pipe(res);
}));

module.exports = router;
