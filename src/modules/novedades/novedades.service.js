/**
 * @fileoverview Reglas de negocio de las novedades: validación y guardado de grupos y trabajadores, aprobaciones por fila, cálculo del estado, historial y control de versión (edición simultánea).
 */

const db = require('../../config/db');
const { ErrorApp } = require('../../utils/errores');
const V = require('../../utils/validar');
const cargoplanner = require('../cargoplanner/cargoplanner.service');
const adjuntos = require('../adjuntos/adjuntos.service');
const repo = require('./novedades.repo');
const { TIPOS_SIN_OFRECER } = require('../../config/permisos');

/** Unidades de pago válidas en los tipos con saldos ('No aplica' no lleva cantidad). */
const UNIDADES = ['Jornal', 'Hora', 'Caja', 'No aplica'];
const TIPOS = ['cambio', 'faltante', 'sobrante', 'cambio_valor', 'pagar_valor', 'servicios_pagar'];
/** Fecha mínima aceptada para una novedad (no se permiten fechas futuras). */
const FECHA_MINIMA = '2020-01-01';

const { bad, dinero } = V;

/**
 * Valida y normaliza lo que envía la interfaz; los nombres y códigos salen de Cargoplanner, no del navegador.
 *
 * Valida y normaliza el JSON que envía la interfaz. Nombres y códigos se toman del catálogo de Cargoplanner,
 * nunca del navegador. Reglas por grupo: tipo válido; ≥1 servicio (en servicios_pagar salen de las filas);
 * trabajador existente y no repetido (en servicios_pagar se permite repetirlo con otro servicio);
 * cambio de personal: sentido 'sale'|'entra' (sin exigir igual cantidad); demás tipos: unidad, cantidad
 * (null si 'No aplica'), valor en COP y comentario ≤200. La regla de «trabajadores o adjunto» va aparte (validarPersonas).
 * @param {object} d { fecha:'YYYY-MM-DD', descripcion?, grupos:[{tipo, servicios:[código], detalles:[...]}] } (1–20 grupos).
 * @param {string} sede Nombre de la sede activa del usuario: los servicios y trabajadores válidos son los de esa sede en Cargoplanner.
 * @param {{trabajadores: Map<string,object>, servicios: Map<string,object>}} [previos] Al editar: trabajadores y servicios que la novedad YA tenía guardados.
 *   Se aceptan aunque ya no estén activos en Cargoplanner (usando el nombre guardado) para poder corregir lo demás; el catálogo actual manda si el código sigue en él.
 *   Los que se agreguen nuevos se siguen validando solo contra Cargoplanner.
 * @returns {Promise<{fecha:string, descripcion:string, grupos:Array<{tipo:string, servicios:object[], detalles:object[]}>}>}
 *   Cada detalle lleva `t` (trabajador del catálogo) y `servicio` (código); los de saldos añaden unidad, cantidad, valor, comentario.
 * @throws {ErrorApp} 400 con mensaje «Grupo N: …» ante cualquier dato inválido.
 */
async function normalizar(d, sede, previos) {
  V.objeto(d, 'Los datos');
  V.fechaISO(d.fecha, { campo: 'La fecha de la novedad', desde: FECHA_MINIMA, noFutura: true });
  const descripcion = V.texto(d.descripcion, { campo: 'La descripción', max: 500 });
  const lista = V.lista(d.grupos, { campo: 'Grupos', min: 1, max: 20 });

  const [catS, catT, catR] = await Promise.all([cargoplanner.servicios(sede), cargoplanner.trabajadores(sede),
    cargoplanner.trabajadoresRetirados(sede)]);
  const mapS = new Map(catS.map((s) => [s.codigo, s])), mapT = new Map(catT.map((t) => [t.codigo, t]));
  catR.forEach((t) => { if (!mapT.has(t.codigo)) mapT.set(t.codigo, t); }); // también se aceptan los retirados; el activo manda
  // Al editar: lo que la novedad ya tenía sigue siendo válido aunque Cargoplanner ya no lo ofrezca (retiro del trabajador, servicio inactivo).
  if (previos) {
    previos.servicios.forEach((s, c) => { if (!mapS.has(c)) mapS.set(c, s); });
    previos.trabajadores.forEach((t, c) => { if (!mapT.has(c)) mapT.set(c, t); });
  }
  /** Busca un trabajador por código en el catálogo de Cargoplanner o lanza 400 si no existe. */
  const trabajador = (codigo) => { const t = mapT.get(String(codigo)); if (!t) throw bad(`El trabajador con código ${codigo} no existe en Cargoplanner.`); return t; };

  const grupos = lista.map((g, gi) => {
    const etiqueta = `Grupo ${gi + 1}`;
    V.objeto(g, etiqueta);
    if (!TIPOS.includes(g.tipo)) throw bad(`${etiqueta}: elige un tipo de novedad.`);
    /** En «Servicios a pagar» el servicio va en cada trabajador (no en el grupo): los servicios del grupo salen de sus filas. */
    const porTrabajador = g.tipo === 'servicios_pagar';
    /** Cambio de personal: al menos 1 trabajador. Los demás tipos: ver validarPersonas (depende de si hay adjunto). */
    const esCambio = g.tipo === 'cambio';
    const filas = V.lista(g.detalles, { campo: `${etiqueta}: trabajadores`, min: esCambio ? 1 : 0, max: 200 }).map((x) => V.objeto(x, `${etiqueta}: un trabajador`));
    /** Acepta el código de servicio como texto o número y lo devuelve como texto. */
    const codigoServ = (c) => { if (typeof c !== 'string' && typeof c !== 'number') throw bad(`${etiqueta}: servicio no válido.`); return String(c); };
    const codigos = [...new Set(porTrabajador && filas.length
      ? filas.map((x) => { if (!x.servicio) throw bad(`${etiqueta}: elige el servicio de cada trabajador.`); return codigoServ(x.servicio); })
      : V.lista(g.servicios, { campo: `${etiqueta}: servicios`, max: 50 }).map(codigoServ))];
    if (!codigos.length) throw bad(`${etiqueta}: agrega al menos un servicio.`);
    const servicios = codigos.map((c) => { const s = mapS.get(c); if (!s) throw bad(`${etiqueta}: el servicio ${c} no existe en Cargoplanner.`); return s; });
    /** Código de servicio de una fila: el propio, o el único del grupo si la fila no lo trae; debe estar entre los del grupo. */
    const servicioDe = (x) => {
      const c = String(x.servicio || (codigos.length === 1 ? codigos[0] : ''));
      if (!codigos.includes(c)) throw bad(`${etiqueta}: cada trabajador debe tener un servicio de los seleccionados.`);
      return c;
    };
    const vistos = new Set();
    /**
     * Un trabajador puede repetirse en cualquier tipo siempre que sea con servicios distintos.
     * Controla duplicados dentro del grupo (por trabajador, o por trabajador+servicio en servicios_pagar) y devuelve el trabajador.
     */
    const porServicio = true; // en todos los tipos un trabajador puede repetirse si el servicio es distinto (ej. pagaron mal varias veces)
    const unico = (t, x) => { const k = porServicio ? `${t.codigo}|${servicioDe(x)}` : t.codigo; if (vistos.has(k)) throw bad(`${etiqueta}: ${t.nombre} aparece más de una vez${porServicio ? ' con el mismo servicio' : ''}.`); vistos.add(k); return t; };
    let detalles;
    if (g.tipo === 'cambio') {
      // Quien sale y quien entra son independientes: no se exige la misma cantidad de cada lado.
      detalles = filas.map((x) => {
        if (!['sale', 'entra'].includes(x.sentido)) throw bad(`${etiqueta}: indica si cada trabajador sale o entra.`);
        const t = unico(trabajador(x.codigo), x);
        const comentario = V.texto(x.comentario, { campo: `${etiqueta}: el comentario de ${t.nombre}`, max: 200, unaLinea: true });
        // Valores ligados (opcional): «vinculo» y «valor» llegan juntos; sin ellos la fila queda como siempre (sin valor).
        const ligada = x.vinculo !== undefined && x.vinculo !== null && x.vinculo !== '';
        if (!ligada && x.valor !== undefined && x.valor !== null && x.valor !== '') throw bad(`${etiqueta}: el valor de ${t.nombre} necesita estar ligado a otro trabajador.`);
        let vinculo = null, valor = null;
        if (ligada) {
          vinculo = Number(x.vinculo);
          if (!Number.isInteger(vinculo) || vinculo < 1 || vinculo > 200) throw bad(`${etiqueta}: la pareja de ${t.nombre} no es válida.`);
          valor = dinero(x.valor, `${etiqueta}: el valor de ${t.nombre}`);
        }
        return { sentido: x.sentido, servicio: servicioDe(x), t, comentario: comentario || null, vinculo, valor };
      });
      // Cada pareja tiene exactamente un trabajador que sale y uno o varios que entran. Lo que entra debe sumar lo mismo que el valor de quien sale
      // (con un solo «entra», el mismo valor; con varios, el valor de quien sale repartido entre ellos). Se compara en centavos.
      const pares = new Map();
      detalles.filter((d) => d.vinculo !== null).forEach((d) => { const p = pares.get(d.vinculo) || { sale: [], entra: [] }; p[d.sentido].push(d); pares.set(d.vinculo, p); });
      pares.forEach((p) => {
        if (p.sale.length !== 1 || !p.entra.length) throw bad(`${etiqueta}: cada valor ligado necesita un trabajador que sale y al menos uno que entra.`);
        const centavos = (v) => Math.round(v * 100);
        if (p.entra.reduce((t, d) => t + centavos(d.valor), 0) !== centavos(p.sale[0].valor)) throw bad(`${etiqueta}: lo que entra debe sumar el mismo valor que el de quien sale.`);
      });
    } else {
      detalles = filas.map((x) => {
        const t = unico(trabajador(x.codigo), x);
        if (!UNIDADES.includes(x.unidad)) throw bad(`${etiqueta}: elige la unidad de pago de ${t.nombre}.`);
        const cantidad = x.unidad === 'No aplica' ? null : V.cantidad(x.cantidad, `${etiqueta}: la cantidad de ${t.nombre}`);
        const comentario = V.texto(x.comentario, { campo: `${etiqueta}: el comentario de ${t.nombre}`, max: 200, unaLinea: true });
        // «Cambiar valor» puede registrarse sin valor en pesos (null); en los demás tipos el valor es obligatorio y mayor que 0.
        const sinValor = g.tipo === 'cambio_valor' && (x.valor === null || x.valor === undefined || x.valor === '');
        if (sinValor && x.unidad === 'No aplica') throw bad(`${etiqueta}: ${t.nombre} no tiene valor, así que necesita una unidad de pago distinta de «No aplica».`);
        const valor = sinValor ? null : dinero(x.valor, 'El valor');
        return { servicio: servicioDe(x), t, unidad: x.unidad, cantidad, valor, comentario: comentario || null };
      });
    }
    const observacion = V.texto(g.observacion, { campo: `${etiqueta}: la observación`, max: 500 });
    return { tipo: g.tipo, servicios, detalles, observacion: observacion || null };
  });
  return { fecha: d.fecha, descripcion, grupos };
}

/**
 * Guarda o actualiza en servicios y trabajadores los que usa la novedad, con el nombre de Cargoplanner. Un nombre o una cédula vacíos no borran lo guardado.
 * Una sola sentencia por tabla y ordenada por código: dos guardados simultáneos bloquean en el mismo orden y no se traban entre sí.
 * @param {pg.PoolClient} c Conexión dentro de la transacción del llamador.
 * @param {{grupos: object[]}} n Resultado de normalizar().
 */
async function guardarCatalogos(c, n) {
  const serv = [...new Map(n.grupos.flatMap((g) => g.servicios).map((s) => [s.codigo, s])).values()];
  const trab = [...new Map(n.grupos.flatMap((g) => g.detalles).map((x) => [x.t.codigo, x.t])).values()];
  await c.query(
    `INSERT INTO servicios AS s (codigo, nombre)
     SELECT x.codigo, x.nombre FROM unnest($1::text[], $2::text[]) AS x(codigo, nombre) ORDER BY x.codigo
     ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre WHERE EXCLUDED.nombre <> '' AND s.nombre <> EXCLUDED.nombre`,
    [serv.map((s) => s.codigo), serv.map((s) => s.nombre)]);
  await c.query(
    `INSERT INTO trabajadores AS t (codigo, nombre, cedula)
     SELECT x.codigo, x.nombre, x.cedula FROM unnest($1::text[], $2::text[], $3::text[]) AS x(codigo, nombre, cedula) ORDER BY x.codigo
     ON CONFLICT (codigo) DO UPDATE SET nombre = COALESCE(NULLIF(EXCLUDED.nombre, ''), t.nombre), cedula = COALESCE(EXCLUDED.cedula, t.cedula)
      WHERE (t.nombre, t.cedula) IS DISTINCT FROM (COALESCE(NULLIF(EXCLUDED.nombre, ''), t.nombre), COALESCE(EXCLUDED.cedula, t.cedula))`,
    [trab.map((t) => t.codigo), trab.map((t) => t.nombre), trab.map((t) => t.cedula || null)]);
}

/**
 * Inserta los grupos de una novedad ya normalizada con sus servicios y detalles.
 * cambio -> cambios; los demás tipos -> saldos. El número de grupo es la posición + 1.
 * @param {pg.PoolClient} c Conexión dentro de la transacción del llamador.
 * @param {number} id Id de la novedad.
 * @param {{grupos: object[]}} n Resultado de normalizar().
 */
async function guardarGrupos(c, id, n) {
  await guardarCatalogos(c, n);
  for (const [i, g] of n.grupos.entries()) {
    const gid = (await c.query('INSERT INTO grupos (novedad_id, numero, tipo, observacion) VALUES ($1,$2,$3,$4) RETURNING id', [id, i + 1, g.tipo, g.observacion])).rows[0].id;
    for (const s of g.servicios) {
      await c.query('INSERT INTO grupo_servicios (grupo_id, servicio_codigo) VALUES ($1,$2)', [gid, s.codigo]);
    }
    for (const x of g.detalles) {
      if (g.tipo === 'cambio') {
        await c.query(
          `INSERT INTO cambios (grupo_id, sentido, servicio_codigo, trabajador_codigo, comentario, valor, vinculo)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [gid, x.sentido, x.servicio, x.t.codigo, x.comentario, x.valor, x.vinculo]);
      } else {
        await c.query(
          `INSERT INTO saldos (grupo_id, servicio_codigo, trabajador_codigo, unidad, cantidad, valor, comentario)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [gid, x.servicio, x.t.codigo, x.unidad, x.cantidad, x.valor, x.comentario]);
      }
    }
  }
}

/**
 * Servicios y trabajadores que una novedad ya tiene guardados (solo si es de la sede indicada), para poder editarla aunque
 * Cargoplanner ya no los ofrezca. Ver el parámetro `previos` de normalizar().
 * @param {number} id Novedad.
 * @param {number} sedeId Sede activa del usuario (si la novedad es de otra sede no se devuelve nada).
 * @returns {Promise<{trabajadores: Map<string,{codigo:string,nombre:string,cedula:?string}>, servicios: Map<string,{codigo:string,nombre:string}>}>}
 */
async function previosDe(id, sedeId) {
  const [s, t] = await Promise.all([
    db.query(`SELECT DISTINCT sv.codigo, sv.nombre
                FROM grupo_servicios gs JOIN servicios sv ON sv.codigo = gs.servicio_codigo JOIN grupos g ON g.id = gs.grupo_id
                JOIN novedades n ON n.id = g.novedad_id JOIN subzonas z ON z.id = n.subzona_id
               WHERE n.id = $1 AND z.sede_id = $2`, [id, sedeId]),
    db.query(`SELECT DISTINCT t.codigo, t.nombre, t.cedula
                FROM (SELECT grupo_id, trabajador_codigo FROM cambios UNION ALL SELECT grupo_id, trabajador_codigo FROM saldos) d
                JOIN trabajadores t ON t.codigo = d.trabajador_codigo JOIN grupos g ON g.id = d.grupo_id
                JOIN novedades n ON n.id = g.novedad_id JOIN subzonas z ON z.id = n.subzona_id
               WHERE n.id = $1 AND z.sede_id = $2`, [id, sedeId]),
  ]);
  return { servicios: new Map(s.rows.map((r) => [r.codigo, r])),
    trabajadores: new Map(t.rows.map((r) => [r.codigo, r])) };
}

/** ¿El usuario tiene el permiso `p`? (u.permisos es el arreglo de códigos asignados). */
const tiene = (u, p) => u.permisos.includes(p);

/**
 * Resuelve zona, subzona y coordinador (de la lista de coordinadores).
 *
 * Resuelve y valida zona específica (subzona) y coordinador de una novedad.
 * El coordinador debe estar activo, salvo que sea el que ya tenía la novedad que se edita.
 * Un usuario con rol coordinador solo puede usar su propia zona.
 * @param {pg.PoolClient} c
 * @param {object} usuario Quien registra/edita.
 * @param {{zona:string, subzona:string, coordinadorId:number}} d Datos crudos del formulario.
 * @param {number} [idActual] Novedad que se edita (para conservar su coordinador).
 * @returns {Promise<{subzonaId:number, coordinadorId:number}>}
 * @throws {ErrorApp} 400 si falta zona/coordinador; 403 si la zona no es la del coordinador.
 */
async function ubicacion(c, usuario, d, idActual) {
  const { rows } = await c.query(
    `SELECT s.id AS subzona_id, s.sede_id FROM subzonas s JOIN sedes z ON z.id = s.sede_id WHERE z.nombre = $1 AND s.nombre = $2`,
    [String(d.zona || ''), String(d.subzona || '')]);
  if (!rows[0]) throw bad('Selecciona la zona específica.');
  const { subzona_id: subzonaId, sede_id: zonaId } = rows[0]; // la zona de una novedad es su sede
  if (usuario.rolCodigo === 'coordinador') {
    if (zonaId !== usuario.zonaId) throw new ErrorApp(403, 'Solo puedes registrar novedades de tu zona.');
  }
  // La zona debe ser de la sede en la que se trabaja (la del usuario o la que eligió el administrador).
  if (zonaId !== usuario.sedeId) throw new ErrorApp(403, 'Solo puedes registrar novedades de tu sede.');
  const cid = Number(d.coordinadorId);
  if (!Number.isSafeInteger(cid) || cid < 1) throw bad('Selecciona el coordinador.');
  /** Al editar se conserva el coordinador original aunque ya esté inactivo. */
  const r = await c.query(
    `SELECT id FROM coordinadores WHERE id = $1 AND sede_id = $3 AND (activo OR id = (SELECT coordinador_id FROM novedades WHERE id = $2))`, [cid || 0, Number(idActual) || 0, usuario.sedeId]);
  if (!r.rows[0]) throw bad('Selecciona el coordinador.');
  return { subzonaId, coordinadorId: cid };
}

/**
 * Registra una entrada en el historial de la novedad (novedad_eventos).
 * @param {pg.PoolClient} c
 * @param {number} id Novedad.
 * @param {string} accion Código de acción (ver ACCIONES en novedades.repo.js).
 * @param {object} usuario Quien la ejecutó.
 * @param {string} [obs] Observación opcional.
 */
async function evento(c, id, accion, usuario, obs) {
  await c.query('INSERT INTO novedad_eventos (novedad_id, accion, usuario_id, resumen) VALUES ($1,$2,$3,$4)', [id, accion, usuario.id, obs || null]);
}

/**
 * Reparte los archivos recibidos entre los grupos según el nombre del campo ("archivos_0", "archivos_1"…).
 *
 * Reparte los archivos subidos por grupo según el nombre del campo multipart «archivos_<índice>» (0 = Grupo 1).
 * @param {object[]} archivos req.files de multer.
 * @param {number} cantidadGrupos Grupos de la novedad.
 * @returns {object[][]} Un arreglo de archivos por grupo.
 * @throws {ErrorApp} 400 si un archivo apunta a un grupo que no existe.
 */
function archivosPorGrupo(archivos, cantidadGrupos) {
  const por = Array.from({ length: cantidadGrupos }, () => []);
  for (const f of archivos || []) {
    const m = /^archivos_(\d{1,2})$/.exec(f.fieldname);
    if (!m || Number(m[1]) >= cantidadGrupos) throw bad('Los archivos adjuntos no corresponden a un grupo de la novedad.');
    por[Number(m[1])].push(f);
  }
  return por;
}
/**
 * Guarda en disco los archivos de cada grupo; si algo falla, deja el disco como estaba.
 *
 * Escribe en disco los archivos de cada grupo (validando tipo y tamaño en adjuntos.escribir).
 * Si falla uno, borra los ya escritos para no dejar huérfanos.
 * @returns {Promise<object[][]>} Por grupo, los archivos guardados {nombre, ruta, tamano} listos para registrar en BD.
 */
async function escribirPorGrupo(archivos, cantidadGrupos, ctx) {
  const por = archivosPorGrupo(archivos, cantidadGrupos);
  const hechos = [];
  try {
    for (const [i, lista] of por.entries()) hechos.push(await adjuntos.escribir(lista, ctx && { sede: ctx.sede, novedadId: ctx.novedadId, grupo: i + 1, desde: ctx.desde[i + 1] || 0 }));
  } catch (err) {
    await adjuntos.borrar(hechos.flat().map((x) => x.ruta));
    throw err;
  }
  return hechos;
}

/**
 * Contexto para nombrar los adjuntos en S3 (AÑO/<sede>/<id>-g<grupo>-<n>.<ext>). Con S3 apagado devuelve null y todo sigue como antes.
 * `desde` guarda, por número de grupo, el mayor <n> ya usado por esa novedad (incluye adjuntos que se van a quitar), para no repetir nombres al editar.
 * @param {object} usuario Quien guarda (sede activa en usuario.sedeId).
 * @param {number} novedadId Id de la novedad.
 * @param {boolean} [conPrevios] true al editar: lee los adjuntos que la novedad ya tiene.
 * @returns {Promise<{sede: string, novedadId: number, desde: Object<number, number>}|null>}
 */
async function contextoAdjuntos(usuario, novedadId, conPrevios) {
  if (!adjuntos.usaS3()) return null;
  const sede = (await db.query('SELECT nombre FROM sedes WHERE id = $1', [usuario.sedeId])).rows[0];
  const desde = {};
  if (conPrevios) {
    for (const r of (await db.query('SELECT ruta FROM adjuntos WHERE novedad_id = $1', [novedadId])).rows) {
      const m = /-g(\d+)-(\d+)\.[a-z0-9]+$/i.exec(r.ruta);
      if (m) desde[Number(m[1])] = Math.max(desde[Number(m[1])] || 0, Number(m[2]));
    }
  }
  return { sede: sede ? sede.nombre : '', novedadId, desde };
}

/**
 * Un adjunto cuenta como respaldo de los trabajadores: con adjunto no hay mínimo ni tope; sin adjunto
 * (y fuera de cambio de personal) se exige al menos 1 trabajador. No hay tope de trabajadores por grupo (solo el límite técnico de 200 filas).
 *
 * Regla de trabajadores por grupo. Con al menos un adjunto (nuevo o conservado) puede no haber trabajadores;
 * sin adjunto, y salvo cambio de personal, se exige al menos 1. No hay máximo.
 * @param {{tipo:string, detalles:object[]}} g Grupo normalizado.
 * @param {number} i Índice del grupo (para el mensaje «Grupo i+1»).
 * @param {number} cantidadAdjuntos Adjuntos que tendrá el grupo.
 * @throws {ErrorApp} 400 si no hay trabajadores ni adjunto.
 */
function validarPersonas(g, i, cantidadAdjuntos) {
  if (g.tipo === 'cambio' || cantidadAdjuntos) return;
  if (!g.detalles.length) throw bad(`Grupo ${i + 1}: si no hay trabajadores, el adjunto es obligatorio.`);
}

/**
 * Registra una novedad nueva (estado inicial pendiente_costos) con sus grupos y adjuntos, en una transacción.
 * Exige el permiso registrar_<tipo> por cada grupo. Si falla algo se borran los archivos ya escritos en disco.
 * @param {object} usuario Quien registra.
 * @param {object} datos JSON de la novedad (ver normalizar) más zona, subzona y coordinadorId.
 * @param {object[]} archivos req.files (campos archivos_N).
 * @returns {Promise<object>} La novedad creada en el formato de novedades.repo.listar.
 * @throws {ErrorApp} 400 validación; 403 sin permiso.
 */
async function crear(usuario, datos, archivos) {
  // Los tipos que ya no se ofrecen (config/permisos.js) no se pueden usar en novedades nuevas.
  if (((datos && datos.grupos) || []).some((g) => g && TIPOS_SIN_OFRECER.includes(g.tipo))) throw new ErrorApp(400, 'Alguno de los tipos de novedad elegidos ya no está disponible para nuevos registros.');
  const n = await normalizar(datos, usuario.sede);
  // Debe tener permiso para registrar el tipo de cada grupo.
  if (n.grupos.some((g) => !tiene(usuario, `registrar_${g.tipo}`))) throw new ErrorApp(403, 'No tienes permiso para registrar alguno de los tipos de novedad de esta novedad.');
  // Un grupo sin trabajadores solo es válido si lleva al menos un adjunto.
  archivosPorGrupo(archivos, n.grupos.length).forEach((lista, i) => validarPersonas(n.grupos[i], i, lista.length));
  // Con S3 y archivos nuevos se reserva el id de la novedad antes de subir, para nombrar el objeto con él; sin eso el INSERT toma el id de la secuencia como siempre.
  const idReservado = adjuntos.usaS3() && (archivos || []).length ? Number((await db.query("SELECT nextval(pg_get_serial_sequence('novedades', 'id')) AS id")).rows[0].id) : null;
  if (idReservado) console.log(`S3: id de novedad reservado ${idReservado} para nombrar ${archivos.length} archivo(s) nuevo(s) (sede ${usuario.sedeId}).`);
  const guardados = await escribirPorGrupo(archivos, n.grupos.length, idReservado && await contextoAdjuntos(usuario, idReservado));
  try {
    const id = await db.withTransaction(async (c) => {
      const u = await ubicacion(c, usuario, datos);
      const { rows } = await c.query(
        `INSERT INTO novedades (id, fecha_novedad, subzona_id, coordinador_id, registrado_por, descripcion) OVERRIDING SYSTEM VALUE
         VALUES (COALESCE($6::bigint, nextval(pg_get_serial_sequence('novedades', 'id'))), $1,$2,$3,$4,$5) RETURNING id`,
        [n.fecha, u.subzonaId, u.coordinadorId, usuario.id, n.descripcion || null, idReservado]);
      const nid = Number(rows[0].id);
      await guardarGrupos(c, nid, n);
      for (const [i, lista] of guardados.entries()) await adjuntos.registrar(c, nid, i + 1, lista);
      await evento(c, nid, 'registrada', usuario);
      return nid;
    });
    return repo.obtener(usuario, id);
  } catch (err) {
    await adjuntos.borrar(guardados.flat().map((g) => g.ruta));
    throw err;
  }
}

/**
 * Reemplaza el contenido de una novedad (cabecera, grupos y adjuntos) en una transacción con la fila bloqueada.
 * Solo se puede en pendiente_costos o devuelta (409 en otro estado). Los grupos se reescriben completos; cada grupo
 * indica en `adjuntos` los ids existentes que conserva y los demás se eliminan (de BD y, al final, del disco).
 * Registra el evento 'editada'.
 * @param {object} usuario Requiere el permiso 'editar'.
 * @param {number} id Novedad a editar.
 * @param {object} datos Igual que crear; cada grupo puede traer `adjuntos: [ids a conservar]`.
 * @param {object[]} archivos Archivos nuevos (campos archivos_N).
 * @returns {Promise<object>} La novedad actualizada.
 * @throws {ErrorApp} 400 validación; 403 sin permiso; 404 no existe/no visible; 409 estado no editable.
 */
async function editar(usuario, id, datos, archivos) {
  if (!tiene(usuario, 'editar')) throw new ErrorApp(403, 'No tienes permiso para editar novedades.');
  const n = await normalizar(datos, usuario.sede, await previosDe(id, usuario.sedeId));
  const ctxS3 = (archivos || []).length ? await contextoAdjuntos(usuario, id, true) : null;
  if (ctxS3) console.log(`S3: edición de la novedad ${id}: recibe ${archivos.length} archivo(s) nuevo(s); la numeración por grupo continúa después de (grupo: último n usado)`, JSON.stringify(ctxS3.desde));
  const guardados = await escribirPorGrupo(archivos, n.grupos.length, ctxS3);
  let rutasQuitadas = [];
  try {
    await db.withTransaction(async (c) => {
      const act = await bloquear(c, id);
      if (!act || act.sede_id !== usuario.sedeId || (usuario.rolCodigo === 'coordinador' && act.sede_id !== usuario.zonaId)) throw new ErrorApp(404, 'La novedad no existe.');
      versionVigente(act, datos.version);
      // Solo se edita mientras está en Costos o devuelta; si ya pasó a Nómina, primero se devuelve.
      if (!['pendiente_costos', 'devuelta'].includes(act.estado)) throw new ErrorApp(409, 'Esta novedad no se puede editar en su estado actual. Si requiere cambios, devuélvela primero.');
      const u = await ubicacion(c, usuario, datos, id);
      // La fecha (semana de pago), la zona y el coordinador valen para toda la novedad: con algo ya aprobado por Nómina no se cambian (igual que no se cambia una fila aprobada por Nómina).
      if ((n.fecha !== act.fecha || u.subzonaId !== act.subzona_id || u.coordinadorId !== act.coordinador_id)
        && (await leerAprobaciones(c, id)).some((a) => a.etapa === 'nomina')) {
        throw new ErrorApp(409, 'Nómina ya aprobó a algún trabajador de esta novedad: no se puede cambiar la fecha, la zona ni el coordinador. Devuelve primero la novedad.');
      }
      await c.query(
        `UPDATE novedades SET fecha_novedad=$2, subzona_id=$3, coordinador_id=$4, descripcion=$5 WHERE id=$1`,
        [id, n.fecha, u.subzonaId, u.coordinadorId, n.descripcion || null]);
      // Quien edita solo puede agregar tipos de grupo para los que tiene permiso de registro; los tipos que la novedad ya tenía se pueden seguir editando.
      const tiposPrevios = new Set((await c.query('SELECT tipo FROM grupos WHERE novedad_id = $1', [id])).rows.map((r) => r.tipo));
      if (n.grupos.some((g) => !tiposPrevios.has(g.tipo) && TIPOS_SIN_OFRECER.includes(g.tipo))) throw new ErrorApp(400, 'Alguno de los tipos de novedad elegidos ya no está disponible para nuevos registros.');
      if (n.grupos.some((g) => !tiposPrevios.has(g.tipo) && !tiene(usuario, `registrar_${g.tipo}`))) throw new ErrorApp(403, 'No tienes permiso para agregar alguno de los tipos de novedad de esta novedad.');
      // Los grupos se reemplazan completos (sus servicios y detalles se borran en cascada); las aprobaciones de lo que no cambió se conservan.
      /** Cada grupo indica qué adjuntos existentes conserva; los demás de la novedad se eliminan. */
      const conservar = n.grupos.map((_, k) => V.lista(datos.grupos[k].adjuntos, { campo: `Grupo ${k + 1}: adjuntos`, max: adjuntos.MAX_ARCHIVOS }).map((x) => V.id(x, 'El adjunto')));
      // Un grupo sin trabajadores se respalda solo con sus adjuntos: si sus adjuntos cambian (se agrega, quita o reemplaza uno), ese grupo pierde su aprobación.
      const adjAntes = new Map();
      (await c.query('SELECT id, grupo_numero FROM adjuntos WHERE novedad_id = $1 ORDER BY id', [id])).rows.forEach((a) => adjAntes.set(a.grupo_numero, [...(adjAntes.get(a.grupo_numero) || []), Number(a.id)]));
      /** ¿Cambiaron los adjuntos del grupo que antes era el número `viejo` y ahora es el `nuevo`? (hay archivos nuevos, o el conjunto de adjuntos conservados es otro). */
      const adjCambio = (viejo, nuevo) => guardados[nuevo - 1].length > 0 || [...conservar[nuevo - 1]].sort((a, b) => a - b).join() !== (adjAntes.get(viejo) || []).join();
      const aprobAntes = await aprobacionesPorClave(c, id);
      await c.query('DELETE FROM grupos WHERE novedad_id = $1', [id]);
      await guardarGrupos(c, id, n);
      await conservarAprobaciones(c, id, aprobAntes, adjCambio);
      const todos = conservar.flat();
      if (new Set(todos).size !== todos.length) throw bad('Un mismo adjunto no puede estar en dos grupos.');
      if (todos.length) {
        const ok = await c.query('SELECT count(*) FROM adjuntos WHERE novedad_id = $1 AND id = ANY($2::bigint[])', [id, todos]);
        if (Number(ok.rows[0].count) !== todos.length) throw bad('Algún adjunto no pertenece a esta novedad.');
      }
      for (const [k, ids] of conservar.entries()) {
        validarPersonas(n.grupos[k], k, ids.length + guardados[k].length);
        if (ids.length + guardados[k].length > adjuntos.MAX_ARCHIVOS) throw bad(`Grupo ${k + 1}: máximo ${adjuntos.MAX_ARCHIVOS} archivos adjuntos.`);
        if (ids.length) await c.query('UPDATE adjuntos SET grupo_numero = $3 WHERE novedad_id = $1 AND id = ANY($2::bigint[])', [id, ids, k + 1]);
      }
      rutasQuitadas = (await c.query('DELETE FROM adjuntos WHERE novedad_id = $1 AND NOT (id = ANY($2::bigint[])) RETURNING ruta', [id, todos])).rows.map((r) => r.ruta);
      for (const [k, lista] of guardados.entries()) await adjuntos.registrar(c, id, k + 1, lista);
      await evento(c, id, 'editada', usuario);
      if (act.estado === 'pendiente_costos') await recalcular(c, id, usuario, act.estado);
    });
  } catch (err) {
    await adjuntos.borrar(guardados.flat().map((g) => g.ruta));
    throw err;
  }
  if (rutasQuitadas.some(adjuntos.esS3)) console.log(`S3: edición de la novedad ${id}: se quitaron ${rutasQuitadas.length} adjunto(s); eliminando del bucket los que están en S3.`);
  await adjuntos.borrar(rutasQuitadas);
  return repo.obtener(usuario, id);
}

/**
 * Bloquea la novedad y devuelve sus datos con `version` = id de su último evento (toda modificación registra un evento).
 * El evento se lee en una sentencia posterior al bloqueo: dentro del mismo FOR UPDATE se podría ver el valor anterior al cambio que se estaba esperando.
 * @param {pg.PoolClient} c @param {number} id Novedad. @returns {Promise<object|undefined>}
 */
async function bloquear(c, id) {
  const act = (await c.query(`SELECT estado, subzona_id, coordinador_id, to_char(fecha_novedad, 'YYYY-MM-DD') AS fecha
                                FROM novedades WHERE id = $1 FOR UPDATE`, [id])).rows[0];
  if (act) {
    const x = (await c.query(`SELECT (SELECT COALESCE(max(id), 0) FROM novedad_eventos WHERE novedad_id = $1) AS version,
                                     (SELECT sede_id FROM subzonas WHERE id = $2) AS sede_id`, [id, act.subzona_id])).rows[0];
    act.version = Number(x.version);
    act.sede_id = x.sede_id; // la sede de la novedad es la de su subzona
  }
  return act;
}

/**
 * Control de cambios simultáneos: si el cliente envió la versión que vio y la novedad ya cambió, se rechaza con 409
 * para no pisar el trabajo de otra persona. Si no envía versión (clientes antiguos) no se comprueba.
 * La versión de una novedad es el id de su último evento (ver bloquear).
 * @param {{version:number}} act Fila bloqueada de la novedad.
 * @param {*} enviada Versión que tenía el cliente.
 * @throws {ErrorApp} 409 si la versión ya no es la vigente.
 */
function versionVigente(act, enviada) {
  if (enviada === undefined || enviada === null) return;
  if (Number(enviada) !== act.version) throw new ErrorApp(409, 'Otra persona modificó esta novedad mientras la tenías abierta. Recarga la página para ver los cambios.');
}


// ── Aprobación por trabajador, por grupo y por novedad ──
/** Condición que une una unidad x(t, f) con su fila de detalle_aprobacion (da): 'c' = cambios, 's' = saldos, 'g' = grupo sin trabajadores. */
const ES_UNIDAD = "((x.t = 'c' AND da.cambio_id = x.f) OR (x.t = 's' AND da.saldo_id = x.f) OR (x.t = 'g' AND da.grupo_id = x.f))";
/** Aprobaciones de una novedad: [{t, fid, etapa, usuario_id, creado_en}]. */
const leerAprobaciones = async (c, id) => (await c.query(
  `SELECT u.t, u.fid, a.etapa, a.usuario_id, a.creado_en
     FROM ${repo.UNIDADES_APROBADAS} u JOIN aprobaciones a ON a.detalle_aprobacion_id = u.da_id WHERE u.novedad_id = $1`, [id])).rows;
/** Guarda la aprobación de una etapa para varias unidades (tipos[i], ids[i]); lo ya aprobado no se toca. `creadoEn` conserva la fecha original al editar. */
async function guardarAprobaciones(c, etapa, usuarioId, tipos, ids, creadoEn = null) {
  await c.query(
    `INSERT INTO detalle_aprobacion (cambio_id, saldo_id, grupo_id)
     SELECT CASE WHEN x.t = 'c' THEN x.f END, CASE WHEN x.t = 's' THEN x.f END, CASE WHEN x.t = 'g' THEN x.f END
       FROM unnest($1::text[], $2::bigint[]) AS x(t, f) ON CONFLICT DO NOTHING`, [tipos, ids]);
  await c.query(
    `INSERT INTO aprobaciones (detalle_aprobacion_id, etapa, usuario_id, creado_en)
     SELECT da.id, $1::text, $2::integer, COALESCE($5::timestamptz, now())
       FROM unnest($3::text[], $4::bigint[]) AS x(t, f) JOIN detalle_aprobacion da ON ${ES_UNIDAD}
     ON CONFLICT DO NOTHING`, [etapa, usuarioId, tipos, ids, creadoEn]);
}

/**
 * Unidades aprobables de una novedad: cada trabajador (fila de detalle) y cada grupo que no tiene trabajadores.
 * @param {pg.PoolClient} c
 * @param {number} id Novedad.
 * @returns {Promise<Array<object>>} Objetos {t, fid, grupo, nombre, costos, nomina}; t = 'c' (cambio), 's' (saldos) o 'g' (grupo sin trabajadores).
 */
async function unidades(c, id) {
  const { rows } = await c.query(
    `SELECT 'c' AS t, d.id AS fid, g.numero AS grupo, t.nombre AS nombre FROM cambios d JOIN trabajadores t ON t.codigo = d.trabajador_codigo JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = $1
     UNION ALL SELECT 's', d.id, g.numero, t.nombre FROM saldos d JOIN trabajadores t ON t.codigo = d.trabajador_codigo JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = $1
     UNION ALL SELECT 'g', g.id, g.numero, 'Grupo ' || g.numero FROM grupos g WHERE g.novedad_id = $1
       AND NOT EXISTS (SELECT 1 FROM cambios d WHERE d.grupo_id = g.id) AND NOT EXISTS (SELECT 1 FROM saldos d WHERE d.grupo_id = g.id)`, [id]);
  const ap = await leerAprobaciones(c, id);
  const hechas = new Set(ap.map((a) => `${a.t}${a.fid}|${a.etapa}`));
  return rows.map((r) => ({ t: r.t, fid: Number(r.fid), grupo: r.grupo, nombre: r.nombre, costos: hechas.has(`${r.t}${r.fid}|costos`), nomina: hechas.has(`${r.t}${r.fid}|nomina`) }));
}

/**
 * Recalcula el estado de la novedad con las aprobaciones de sus unidades: todas aprobadas por Costos -> Pendiente Nómina;
 * todas por Nómina -> Completada; si falta alguna de Costos -> Pendiente Costos. Registra en el historial los saltos de etapa.
 * @param {pg.PoolClient} c
 * @param {number} id
 * @param {object} usuario Quien provocó el cambio.
 * @param {string} actual Estado que tiene la novedad ahora (pendiente_costos | pendiente_nomina).
 * @param {string} [obs] Observación para el historial del salto de etapa.
 * @returns {Promise<string>} Estado resultante.
 */
async function recalcular(c, id, usuario, actual, obs) {
  const u = await unidades(c, id);
  if (!u.length) return actual;
  const nuevo = u.every((x) => x.nomina) ? 'completada' : u.every((x) => x.costos) ? 'pendiente_nomina' : 'pendiente_costos';
  if (nuevo === actual) return actual;
  await c.query('UPDATE novedades SET estado = $2 WHERE id = $1', [id, nuevo]);
  if (actual === 'pendiente_costos' && nuevo !== 'pendiente_costos') await evento(c, id, 'aprobada_costos', usuario, nuevo === 'pendiente_nomina' ? obs : null);
  if (nuevo === 'completada') await evento(c, id, 'aprobada_nomina', usuario, obs);
  return nuevo;
}

/**
 * Texto corto de qué unidades se tocaron, para el historial: «Grupo 2: Ana, Luis» o «5 trabajadores».
 * @param {Array<object>} el Unidades {grupo, nombre, t}.
 * @returns {string}
 */
function describir(el) {
  const grupos = [...new Set(el.map((x) => x.grupo))];
  if (el.length > 4) return `${el.length} ${el.every((x) => x.t === 'g') ? 'grupos' : 'trabajadores'} (${grupos.length === 1 ? `Grupo ${grupos[0]}` : `Grupos ${grupos.join(', ')}`})`;
  return el.map((x) => (x.t === 'g' ? `Grupo ${x.grupo}` : `${x.nombre} (Grupo ${x.grupo})`)).join(', ');
}

/**
 * Aprueba o devuelve unidades de una novedad en una etapa.
 * Costos aprueba las unidades que aún no tienen su aprobación; Nómina, las que Costos ya aprobó y ella no. Devolver quita las
 * aprobaciones de esas unidades (las demás conservan las suyas) y deja la novedad «Devuelta» para que se corrija y se reenvíe.
 * @param {object} usuario Debe tener aprobar_costos o aprobar_nomina según la etapa.
 * @param {number} id Novedad.
 * @param {object} datos {accion: 'aprobar'|'devolver', etapa: 'costos'|'nomina'|'auto', alcance: 'novedad'|'grupo'|'filas', grupo (opcional), filas (opcional, lista de {t, id}), observacion (opcional), version (opcional)}.
 * @returns {Promise<object>} La novedad actualizada.
 * @throws {ErrorApp} 400 datos inválidos; 403 sin permiso; 404 no existe; 409 estado o unidades ya cambiaron.
 */
async function aprobacion(usuario, id, datos) {
  V.objeto(datos, 'Los datos');
  const { accion, alcance } = datos;
  if (!['aprobar', 'devolver'].includes(accion)) throw bad('Acción no válida.');
  if (!['novedad', 'grupo', 'filas'].includes(alcance)) throw bad('Alcance no válido.');
  if (!['costos', 'nomina', 'auto'].includes(datos.etapa)) throw bad('Etapa no válida.');
  const obs = V.texto(datos.observacion, { campo: 'La observación', max: 500 });
  if (accion === 'devolver' && !obs) throw bad('Escribe la observación.');
  await db.withTransaction(async (c) => {
    const act = await bloquear(c, id);
    if (!act || act.sede_id !== usuario.sedeId || (usuario.rolCodigo === 'coordinador' && act.sede_id !== usuario.zonaId)) throw new ErrorApp(404, 'La novedad no existe.');
    versionVigente(act, datos.version);
    if (!['pendiente_costos', 'pendiente_nomina'].includes(act.estado)) throw new ErrorApp(409, 'La novedad cambió de estado; recarga la página.');
    const todas = await unidades(c, id);
    // «auto» (devolver la novedad completa sin indicar etapa): la de Costos si algo falta por Costos; si no, la de Nómina.
    const etapa = datos.etapa === 'auto' ? (todas.some((x) => !x.costos) ? 'costos' : 'nomina') : datos.etapa;
    if (!tiene(usuario, etapa === 'costos' ? 'aprobar_costos' : 'aprobar_nomina')) throw new ErrorApp(403, 'No tienes permiso para esta acción.');
    let sel;
    if (alcance === 'novedad') sel = todas;
    else if (alcance === 'grupo') {
      const num = Number(datos.grupo);
      sel = todas.filter((x) => x.grupo === num);
      if (!sel.length) throw new ErrorApp(404, 'El grupo no existe.');
    } else {
      const filas = V.lista(datos.filas, { campo: 'Trabajadores', max: 500 });
      if (!filas.length) throw bad('Selecciona al menos un trabajador.');
      sel = filas.map((f) => {
        const u = todas.find((x) => x.t === String(f && f.t) && x.fid === Number(f && f.id));
        if (!u) throw new ErrorApp(409, 'Alguno de los trabajadores ya no está en la novedad; recarga la página.');
        return u;
      });
    }
    // Costos actúa sobre lo que le falta; Nómina, sobre lo que Costos ya aprobó y ella no.
    const pendiente = (x) => (etapa === 'costos' ? !x.costos : x.costos && !x.nomina);
    const el = sel.filter(pendiente);
    if (alcance === 'filas' && el.length !== sel.length) throw new ErrorApp(409, 'Alguno de los trabajadores ya no está pendiente en esta etapa; recarga la página.');
    if (!el.length) throw new ErrorApp(409, `No hay nada pendiente de ${etapa === 'costos' ? 'Costos' : 'Nómina'} para ${accion === 'aprobar' ? 'aprobar' : 'devolver'}.`);
    const tipos = el.map((x) => x.t), ids = el.map((x) => x.fid);
    const que = describir(el);
    if (accion === 'aprobar') {
      await guardarAprobaciones(c, etapa, usuario.id, tipos, ids);
      const nuevo = await recalcular(c, id, usuario, act.estado, que);
      // Siempre queda un evento (es la versión de la novedad): recalcular() no registra nada si el estado no cambia o si vuelve a Costos.
      if (nuevo === act.estado || nuevo === 'pendiente_costos') await evento(c, id, etapa === 'costos' ? 'aprobada_parcial_costos' : 'aprobada_parcial_nomina', usuario, que);
    } else {
      await c.query(`DELETE FROM detalle_aprobacion da USING unnest($1::text[], $2::bigint[]) AS x(t, f) WHERE ${ES_UNIDAD}`, [tipos, ids]);
      await c.query("UPDATE novedades SET estado = 'devuelta' WHERE id = $1", [id]);
      await evento(c, id, etapa === 'costos' ? 'devuelta_costos' : 'devuelta_nomina', usuario, (alcance === 'novedad' ? obs : `${que}: ${obs}`).slice(0, 500));
    }
  });
  return repo.obtener(usuario, id);
}

/**
 * Identifica cada unidad por su contenido (grupo, tipo, servicio, trabajador y valores) para conservar su aprobación al editar la novedad.
 * @param {pg.PoolClient} c
 * @param {number} id Novedad.
 * @returns {Promise<Map<string,{t:string, fid:number}>>} clave -> unidad.
 */
async function clavesUnidades(c, id) {
  const m = new Map();
  const ca = await c.query('SELECT d.id, g.numero, d.sentido, d.servicio_codigo, d.trabajador_codigo, d.comentario, d.valor FROM cambios d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = $1', [id]);
  // El valor ligado (si lo hay) va en la clave: si cambia, la fila ya no conserva su aprobación. Sin valor la clave queda igual que antes.
  ca.rows.forEach((d) => m.set(`${d.numero}|c|${d.sentido}|${d.servicio_codigo}|${d.trabajador_codigo}|${d.comentario || ''}${d.valor === null ? '' : `|${Number(d.valor)}`}`, { t: 'c', fid: Number(d.id) }));
  const sa = await c.query('SELECT d.id, g.numero, g.tipo, d.servicio_codigo, d.trabajador_codigo, d.unidad, d.cantidad, d.valor, d.comentario FROM saldos d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = $1', [id]);
  sa.rows.forEach((d) => m.set(`${d.numero}|s|${d.tipo}|${d.servicio_codigo}|${d.trabajador_codigo}|${d.unidad}|${Number(d.cantidad)}|${Number(d.valor)}|${d.comentario || ''}`, { t: 's', fid: Number(d.id) }));
  const va = await c.query(`SELECT g.id, g.numero, g.tipo FROM grupos g WHERE g.novedad_id = $1
    AND NOT EXISTS (SELECT 1 FROM cambios d WHERE d.grupo_id = g.id) AND NOT EXISTS (SELECT 1 FROM saldos d WHERE d.grupo_id = g.id)`, [id]);
  va.rows.forEach((g) => m.set(`${g.numero}|g|${g.tipo}`, { t: 'g', fid: Number(g.id) }));
  return m;
}
/** Aprobaciones vigentes con la clave de su unidad: [{clave, etapa, usuario_id, creado_en}]. Se toma antes de reemplazar los grupos al editar. */
async function aprobacionesPorClave(c, id) {
  const claves = await clavesUnidades(c, id), porId = new Map([...claves].map(([k, u]) => [`${u.t}${u.fid}`, k]));
  const ap = await leerAprobaciones(c, id);
  const res = ap.map((a) => ({ clave: porId.get(`${a.t}${a.fid}`), etapa: a.etapa, usuario_id: a.usuario_id, creado_en: a.creado_en })).filter((a) => a.clave);
  res.todas = new Set(claves.keys()); // todas las unidades que tenía la novedad (con o sin aprobación), para reconocerlas aunque cambie el número de su grupo
  return res;
}
/**
 * Después de reemplazar los grupos al editar: devuelve las aprobaciones a las unidades que no cambiaron (mismo contenido).
 * Una unidad que Nómina ya aprobó (ya se pagó) no se puede cambiar ni quitar: se rechaza la edición.
 * @throws {ErrorApp} 409 si se tocó una unidad aprobada por Nómina.
 */
async function conservarAprobaciones(c, id, antes, adjCambio = () => false) {
  const claves = await clavesUnidades(c, id);
  const sinNumero = (k) => k.slice(k.indexOf('|') + 1);
  // Quitar o reordenar grupos cambia su número y con él la clave de sus filas: si la clave exacta ya no existe, se busca la misma fila sin el
  // número de grupo, solo cuando es única antes y después (así nunca se le pasa la aprobación a una fila repetida equivocada).
  const antesPorSn = new Map(), despuesPorSn = new Map();
  [...(antes.todas || [])].forEach((k) => antesPorSn.set(sinNumero(k), (antesPorSn.get(sinNumero(k)) || 0) + 1));
  [...claves.keys()].forEach((k) => despuesPorSn.set(sinNumero(k), [...(despuesPorSn.get(sinNumero(k)) || []), k]));
  /** Clave que tiene ahora la unidad aprobada (null si cambió o se quitó). */
  const destino = (a) => {
    if (claves.has(a.clave)) return a.clave;
    const d = despuesPorSn.get(sinNumero(a.clave));
    return antesPorSn.get(sinNumero(a.clave)) === 1 && d && d.length === 1 ? d[0] : null;
  };
  // Un grupo sin trabajadores (clave «número|g|tipo») cuyos adjuntos cambiaron cuenta como cambiado: no conserva su aprobación.
  const nuevaClave = (a) => {
    const k = destino(a);
    if (!k) return null;
    if (/^\d+\|g\|/.test(a.clave) && adjCambio(Number(a.clave.split('|')[0]), Number(k.split('|')[0]))) return null;
    return k;
  };
  if (antes.some((a) => a.etapa === 'nomina' && !nuevaClave(a))) throw new ErrorApp(409, 'Nómina ya aprobó a algún trabajador que intentas cambiar o quitar. Devuelve primero la novedad.');
  for (const a of antes) {
    const k = nuevaClave(a), u = k && claves.get(k);
    if (u) await guardarAprobaciones(c, a.etapa, a.usuario_id, [u.t], [u.fid], a.creado_en);
  }
}

/**
 * Cada acción: permiso, estados de origen, estado destino y evento. Se aplica con el estado bloqueado en la transacción.
 * (ver comentario anterior) Claves = nombre de acción; `obs:true` exige observación; `desde` = estados desde los que se permite.
 */
const TRANSICIONES = {
  aprobarCostos: { permiso: 'aprobar_costos', desde: ['pendiente_costos'], a: 'pendiente_nomina', evento: 'aprobada_costos' },
  aprobarNomina: { permiso: 'aprobar_nomina', desde: ['pendiente_nomina'], a: 'completada', evento: 'aprobada_nomina' },
  devolverCostos: { permiso: 'aprobar_costos', desde: ['pendiente_costos'], a: 'devuelta', evento: 'devuelta_costos', obs: true },
  devolverNomina: { permiso: 'aprobar_nomina', desde: ['pendiente_nomina'], a: 'devuelta', evento: 'devuelta_nomina', obs: true },
  reenviar: { permiso: 'editar', desde: ['devuelta'], a: 'pendiente_costos', evento: 'reenviada' },
  anular: { permiso: 'eliminar', desde: ['pendiente_costos', 'devuelta'], a: 'anulada', evento: 'anulada', obs: true },
  reabrir: { permiso: 'reabrir', desde: ['completada'], a: 'pendiente_costos', evento: 'reabierta', obs: true },
};

/**
 * Cambia el estado de una novedad según TRANSICIONES y registra el evento en el historial (transacción con fila bloqueada).
 * La acción genérica 'devolver' se resuelve por el estado actual (Costos o Nómina).
 * @param {object} usuario Debe tener el permiso de la acción.
 * @param {number} id Novedad.
 * @param {string} accion aprobarCostos | aprobarNomina | devolver | reenviar | anular | reabrir.
 * @param {string} [observacion] Obligatoria para devolver, anular y reabrir (≤500).
 * @returns {Promise<object>} La novedad con su nuevo estado.
 * @throws {ErrorApp} 400 acción u observación inválida; 403 sin permiso; 404 no existe; 409 estado ya cambió.
 */
async function transicion(usuario, id, accion, observacion, version) {
  // Aprobar y devolver la novedad completa se resuelven con la aprobación por unidades (ver aprobacion).
  if (accion === 'aprobarCostos') return aprobacion(usuario, id, { accion: 'aprobar', etapa: 'costos', alcance: 'novedad', version });
  if (accion === 'aprobarNomina') return aprobacion(usuario, id, { accion: 'aprobar', etapa: 'nomina', alcance: 'novedad', version });
  if (accion === 'devolver') return aprobacion(usuario, id, { accion: 'devolver', etapa: 'auto', alcance: 'novedad', observacion, version });
  let nombre = accion;
  const obs = V.texto(observacion, { campo: 'La observación', max: 500 });
  await db.withTransaction(async (c) => {
    const act = await bloquear(c, id);
    if (!act || act.sede_id !== usuario.sedeId || (usuario.rolCodigo === 'coordinador' && act.sede_id !== usuario.zonaId)) throw new ErrorApp(404, 'La novedad no existe.');
    versionVigente(act, version);
    // "devolver" lo decide el estado actual: en Costos devuelve Costos; en Nómina, Nómina.
    if (accion === 'devolver') nombre = act.estado === 'pendiente_nomina' ? 'devolverNomina' : 'devolverCostos';
    const t = TRANSICIONES[nombre];
    if (!t) throw bad('Acción no válida.');
    if (!tiene(usuario, t.permiso)) throw new ErrorApp(403, 'No tienes permiso para esta acción.');
    if (!t.desde.includes(act.estado)) throw new ErrorApp(409, 'La novedad cambió de estado; recarga la página.');
    if (t.obs && !obs) throw bad('Escribe la observación.');
    // Con trabajadores ya aprobados por Nómina (se pagan) no se anula la novedad completa.
    if (nombre === 'anular' && (await unidades(c, id)).some((x) => x.nomina)) throw new ErrorApp(409, 'Nómina ya aprobó a algún trabajador de esta novedad, por eso no se puede anular.');
    await c.query('UPDATE novedades SET estado = $2 WHERE id = $1', [id, t.a]);
    await evento(c, id, t.evento, usuario, obs);
    // Reabrir empieza de nuevo las aprobaciones; al reenviar, lo ya aprobado se conserva y el estado sale de lo que falte.
    if (nombre === 'reabrir') await c.query(`DELETE FROM detalle_aprobacion WHERE id IN (SELECT u.da_id FROM ${repo.UNIDADES_APROBADAS} u WHERE u.novedad_id = $1)`, [id]);
    if (nombre === 'reenviar') await recalcular(c, id, usuario, t.a);
  });
  return repo.obtener(usuario, id);
}

module.exports = { crear, editar, transicion, aprobacion, normalizar };
