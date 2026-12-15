/**
 * @fileoverview Adjuntos de cada grupo de una novedad: PDF y Excel (.xlsx), máximo 1 MB cada uno y 5 por grupo.
 * Los archivos viven en disco (UPLOADS_DIR, subcarpeta por año, nombre aleatorio), fuera de /static;
 * en la base solo se guarda su nombre original, ruta relativa y tamaño (tabla `adjuntos`).
 */
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const env = require('../../config/env');
const { ErrorApp } = require('../../utils/errores');

/** Tamaño máximo por archivo: 1 MB. */
const MAX_BYTES = 1048576;
/** Máximo de archivos por grupo. */
const MAX_ARCHIVOS = 5;
/** Firma (primeros bytes) de cada formato permitido: no basta con confiar en la extensión del nombre. */
const FIRMAS = { pdf: Buffer.from('%PDF-'), xlsx: Buffer.from([0x50, 0x4b, 0x03, 0x04]) };

/** ¿Los adjuntos nuevos se guardan en S3? (las 4 variables están definidas) @returns {boolean} */
const usaS3 = () => env.s3.activo;
/** Carpeta de una sede en el bucket: "Santa Marta" -> "santamarta", "Urabá" -> "uraba". @param {string} nombre @returns {string} */
const carpetaSede = (nombre) => String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Prefijo que marca en la columna `ruta` los adjuntos guardados en S3 (los de disco no lo llevan). */
const PREFIJO_S3 = 's3:';
/** ¿Esta ruta guardada en la base corresponde a un archivo en S3? @param {string} ruta @returns {boolean} */
const esS3 = (ruta) => String(ruta).startsWith(PREFIJO_S3);
/** Clave del objeto en el bucket para una ruta guardada ("s3:2026/x.pdf" -> "<prefijo>2026/x.pdf"). */
const claveS3 = (ruta) => env.s3.prefix + ruta.slice(PREFIJO_S3.length);

let _s3;
/** Cliente de S3 creado la primera vez que se necesita (el SDK solo se carga si S3 está activo). @returns {{sdk: object, cliente: object}} */
function s3() {
  if (!_s3) {
    const sdk = require('@aws-sdk/client-s3');
    _s3 = { sdk, cliente: new sdk.S3Client({ region: env.s3.region, credentials: { accessKeyId: env.s3.key, secretAccessKey: env.s3.secret } }) };
  }
  return _s3;
}

/**
 * Nombre de archivo seguro para mostrar: multer lo entrega en latin1, se pasa a UTF-8 y se reemplazan por «_» los caracteres
 * de ruta o de control; se conservan los últimos 150.
 * @param {string} n
 * @returns {string}
 */
const limpiarNombre = (n) => Buffer.from(n, 'latin1').toString('utf8').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(-150);

/**
 * Valida y guarda en disco los archivos de UN grupo (los que multer dejó en memoria).
 * Valida: máximo 5, extensión pdf/xlsx, tamaño entre 1 byte y 1 MB y que el contenido coincida con la firma del formato.
 * Si cualquiera falla, borra los que ya había escrito y propaga el error (todo o nada).
 * @param {Array<{originalname: string, size: number, buffer: Buffer}>} [archivos] Archivos de multer.
 * @param {{sede: string, novedadId: number, grupo: number, desde?: number}} [ctx] Solo para S3: con ella el objeto se guarda como
 *   AÑO/<sede>/<novedadId>-g<grupo>-<n>.<ext> (n continúa después de `desde`); sin ella se usa un nombre aleatorio.
 * @returns {Promise<Array<{nombre: string, ruta: string, tamano: number}>>} Datos para `registrar`.
 * @throws {ErrorApp} 400 con el motivo.
 */
async function escribir(archivos = [], ctx) {
  if (archivos.length > MAX_ARCHIVOS) throw new ErrorApp(400, `Cada grupo admite máximo ${MAX_ARCHIVOS} archivos adjuntos.`);
  const hechos = [];
  try {
    for (const f of archivos) {
      const nombre = limpiarNombre(f.originalname);
      const ext = path.extname(nombre).slice(1).toLowerCase();
      if (!FIRMAS[ext]) throw new ErrorApp(400, `"${nombre}": solo se permiten archivos PDF o Excel (.xlsx).`);
      if (f.size > MAX_BYTES || f.size < 1) throw new ErrorApp(400, `"${nombre}" supera 1 MB o está vacío.`);
      if (!f.buffer.subarray(0, FIRMAS[ext].length).equals(FIRMAS[ext])) throw new ErrorApp(400, `"${nombre}" no es un archivo ${ext.toUpperCase()} válido.`);
      const sub = String(new Date().getFullYear());
      const ruta = path.posix.join(sub, `${crypto.randomUUID()}.${ext}`);
      if (env.s3.activo) {
        const { sdk, cliente } = s3();
        const rutaS3 = ctx
          ? PREFIJO_S3 + path.posix.join(...[sub, carpetaSede(ctx.sede), `${ctx.novedadId}-g${ctx.grupo}-${(ctx.desde || 0) + hechos.length + 1}.${ext}`].filter(Boolean))
          : PREFIJO_S3 + ruta;
        console.log(`S3: subiendo "${nombre}" (${f.size} bytes) a ${env.s3.bucket}/${claveS3(rutaS3)}...`);
        await cliente.send(new sdk.PutObjectCommand({ Bucket: env.s3.bucket, Key: claveS3(rutaS3), Body: f.buffer, ContentType: ext === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
        console.log(`S3: subida confirmada -> ${claveS3(rutaS3)}`);
        hechos.push({ nombre, ruta: rutaS3, tamano: f.size });
        continue;
      }
      await fs.mkdir(path.join(env.uploadsDir, sub), { recursive: true });
      await fs.writeFile(path.join(env.uploadsDir, ruta), f.buffer, { flag: 'wx' });
      hechos.push({ nombre, ruta, tamano: f.size });
    }
  } catch (err) {
    if (env.s3.activo) console.error(`S3: fallo al guardar adjuntos (${err.name || 'Error'}: ${err.message}); se revierten ${hechos.length} ya subidos.`);
    await borrar(hechos.map((h) => h.ruta));
    throw err;
  }
  return hechos;
}

/**
 * Inserta en la tabla `adjuntos` los archivos ya guardados de un grupo. Va dentro de la transacción de la novedad.
 * @param {pg.PoolClient} cliente Cliente de la transacción.
 * @param {number} novedadId
 * @param {number} grupoNumero Número del grupo (1, 2…).
 * @param {Array<{nombre: string, ruta: string, tamano: number}>} guardados Resultado de `escribir`.
 */
async function registrar(cliente, novedadId, grupoNumero, guardados) {
  for (const g of guardados) {
    await cliente.query('INSERT INTO adjuntos (novedad_id, grupo_numero, nombre, ruta, tamano_bytes) VALUES ($1,$2,$3,$4,$5)', [novedadId, grupoNumero, g.nombre, g.ruta, g.tamano]);
  }
}

/** Borra de disco los archivos de esas rutas relativas; ignora los que no existan o fallen. @param {string[]} rutas @returns {Promise<void[]>} */
const borrar = (rutas) => Promise.all(rutas.map((r) => {
  if (esS3(r)) {
    const { sdk, cliente } = s3();
    return cliente.send(new sdk.DeleteObjectCommand({ Bucket: env.s3.bucket, Key: claveS3(r) }))
      .then(() => console.log(`S3: eliminado ${claveS3(r)}`))
      .catch((err) => console.error(`S3: no se pudo eliminar ${claveS3(r)} (${err.name}: ${err.message})`));
  }
  return fs.rm(path.join(env.uploadsDir, r), { force: true }).catch(() => {});
}));

/**
 * Abre para lectura un adjunto guardado en S3.
 * @param {string} ruta Ruta guardada en la base (empieza con "s3:").
 * @returns {Promise<stream.Readable>}
 * @throws {ErrorApp} 404 si S3 no está configurado o el objeto no existe.
 */
async function abrirS3(ruta) {
  if (!env.s3.activo) throw new ErrorApp(404, 'El archivo ya no está disponible.');
  try {
    const { sdk, cliente } = s3();
    const r = await cliente.send(new sdk.GetObjectCommand({ Bucket: env.s3.bucket, Key: claveS3(ruta) }));
    console.log(`S3: leyendo ${claveS3(ruta)}`);
    return r.Body;
  } catch (err) {
    if (err instanceof ErrorApp) throw err;
    console.error(`S3: no se pudo leer ${claveS3(ruta)} (${err.name}: ${err.message})`);
    throw new ErrorApp(404, 'El archivo ya no está disponible.');
  }
}

/**
 * Convierte una ruta relativa guardada en la base en ruta absoluta, garantizando que no salga de la carpeta de adjuntos.
 * @param {string} ruta
 * @returns {string}
 * @throws {ErrorApp} 404 si apunta fuera de la carpeta.
 */
function absoluta(ruta) {
  const p = path.resolve(env.uploadsDir, ruta);
  if (!p.startsWith(env.uploadsDir + path.sep)) throw new ErrorApp(404, 'Archivo no encontrado.');
  return p;
}

module.exports = { MAX_BYTES, MAX_ARCHIVOS, escribir, registrar, borrar, absoluta, esS3, abrirS3, usaS3 };
