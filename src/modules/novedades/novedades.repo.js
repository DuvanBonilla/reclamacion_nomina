/**
 * @fileoverview Lectura de novedades con todos sus datos, en la forma que consume la interfaz.
 */
const db = require('../../config/db');

/** Etiqueta visible de cada acción del historial (novedad_eventos.accion). */
const ACCIONES = {
  registrada: 'Registrada', editada: 'Editada', aprobada_costos: 'Aprobada por Costos', aprobada_nomina: 'Aprobada por Nómina',
  devuelta_costos: 'Devuelta por Costos', devuelta_nomina: 'Devuelta por Nómina', reenviada: 'Reenviada a Costos',
  anulada: 'Anulada', reabierta: 'Reabierta',
  aprobada_parcial_costos: 'Aprobación parcial de Costos', aprobada_parcial_nomina: 'Aprobación parcial de Nómina',
};
/** Formato to_char de fecha y hora (hora de Bogotá) usado en las consultas: 'YYYY-MM-DDTHH:MI'. */
const FMT = `'YYYY-MM-DD"T"HH24:MI'`;
/**
 * Convierte un numeric de Postgres (llega como texto) a número JS.
 * @param {string|number|null|undefined} v
 * @returns {?number} null si no hay valor.
 */
const n2 = (v) => (v === null || v === undefined ? null : Number(v));

/**
 * Todos ven solo las novedades de su sede (el administrador, las de la sede que eligió); el coordinador, además, solo las de su zona.
 *
 * Condición SQL de visibilidad según la sede y el rol. Agrega los parámetros necesarios a `params` (efecto secundario).
 * @param {object} usuario req.usuario (rolCodigo, zonaId, sedeId).
 * @param {Array} params Arreglo de parámetros de la consulta en construcción.
 * @returns {string} Fragmento SQL para un WHERE (alias n = novedades), p. ej. 'n.zona_id IN (…) AND n.zona_id = $2'.
 */
function filtroVisible(usuario, params) {
  params.push(usuario.sedeId);
  const sede = `n.zona_id IN (SELECT id FROM zonas WHERE sede_id = $${params.length})`;
  if (usuario.rolCodigo !== 'coordinador') return sede;
  params.push(usuario.zonaId);
  return `${sede} AND n.zona_id = $${params.length}`;
}

/**
 * Devuelve las novedades visibles para el usuario con todo su detalle anidado:
 * grupos (tipo, servicios, archivos, detalles), adjuntos, historial y resúmenes (tipos, servicios).
 * Hace una consulta por la cabecera y seis en paralelo para el detalle (evita N+1).
 * @param {object} usuario Usuario en sesión (define la visibilidad).
 * @param {{ids: (number[]|undefined), desde: (string|undefined), hasta: (string|undefined), extraIds: (number[]|undefined)}} [filtro]
 *   `ids` limita a esas novedades. `desde`/`hasta` (AAAA-MM-DD, por fecha de la novedad) limitan el periodo, pero siempre se incluyen las
 *   pendientes o devueltas (aunque sean anteriores) y las de `extraIds` (la novedad que se abre o edita).
 * @param {object} [cliente=db] Pool o conexión de transacción (para leer dentro de una transacción).
 * @returns {Promise<object[]>} Ordenadas de la más reciente a la más antigua. Cada una:
 *   { id, estado, fechaNovedad, fechaRegistro, coordinador, coordinadorId, registradoPor, zona, subzona, observacion,
 *     grupos[{numero,tipo,servicios[],archivos[],detalles[]}], tipos[], servicios[], nombresServicio{codigo:nombre},
 *     archivos[], adjuntos, fechaCompletada, historial[{accion,usuario,fecha,obs}] }
 */
async function listar(usuario, { ids, desde, hasta, extraIds } = {}, cliente = db) {
  const params = [];
  const where = [filtroVisible(usuario, params)];
  if (ids) { params.push(ids); where.push(`n.id = ANY($${params.length}::bigint[])`); }
  if (desde || hasta) {
    const enPeriodo = [];
    if (desde) { params.push(desde); enPeriodo.push(`n.fecha_novedad >= $${params.length}::date`); }
    if (hasta) { params.push(hasta); enPeriodo.push(`n.fecha_novedad <= $${params.length}::date`); }
    const o = [`(${enPeriodo.join(' AND ')})`, "n.estado IN ('pendiente_costos', 'pendiente_nomina', 'devuelta')"];
    if (extraIds && extraIds.length) { params.push(extraIds); o.push(`n.id = ANY($${params.length}::bigint[])`); }
    where.push(`(${o.join(' OR ')})`);
  }
  const { rows } = await cliente.query(
    `SELECT n.id, n.estado, to_char(n.fecha_novedad, 'YYYY-MM-DD') AS fecha_novedad,
            to_char(n.registrado_en AT TIME ZONE 'America/Bogota', ${FMT}) AS registro,
            z.nombre AS zona, s.nombre AS subzona, c.nombre AS coordinador, n.coordinador_id,
            r.nombre AS registrado_por, n.descripcion, n.copia_de, n.version
       FROM novedades n
       JOIN zonas z ON z.id = n.zona_id JOIN subzonas s ON s.id = n.subzona_id
       JOIN coordinadores c ON c.id = n.coordinador_id JOIN usuarios r ON r.id = n.registrado_por
      WHERE ${where.join(' AND ')} ORDER BY n.id DESC`, params);
  if (!rows.length) return [];

  const idsN = rows.map((r) => r.id);
  /** Ejecuta una consulta de detalle con el arreglo de ids de novedades como $1 y devuelve solo las filas. */
  const q = (sql) => cliente.query(sql, [idsN]).then((x) => x.rows);
  const [grupos, servicios, cambios, saldos, adjuntos, eventos, aprobs] = await Promise.all([
    q('SELECT id, novedad_id, numero, tipo, observacion FROM grupos WHERE novedad_id = ANY($1::bigint[]) ORDER BY numero'),
    q('SELECT gs.grupo_id, gs.servicio_codigo, gs.servicio_nombre FROM grupo_servicios gs JOIN grupos g ON g.id = gs.grupo_id WHERE g.novedad_id = ANY($1::bigint[]) ORDER BY gs.servicio_codigo'),
    q('SELECT d.* FROM detalle_cambios d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[]) ORDER BY d.sentido DESC, d.id'),
    q('SELECT d.* FROM detalle_saldos d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[]) ORDER BY d.id'),
    q('SELECT id, novedad_id, grupo_numero, nombre, tamano_bytes FROM adjuntos WHERE novedad_id = ANY($1::bigint[]) ORDER BY id'),
    q(`SELECT e.novedad_id, e.accion, u.nombre AS usuario, e.observacion, to_char(e.creado_en AT TIME ZONE 'America/Bogota', ${FMT}) AS fecha, e.creado_en
         FROM novedad_eventos e JOIN usuarios u ON u.id = e.usuario_id WHERE e.novedad_id = ANY($1::bigint[]) ORDER BY e.creado_en, e.id`),
    q('SELECT novedad_id, fila_tipo, fila_id, etapa FROM aprobaciones WHERE novedad_id = ANY($1::bigint[])'),
  ]);
  /** Agrupa filas por una llave numérica: Map<llave, fila[]>. Por defecto agrupa por novedad_id (usar 'grupo_id' para detalles de grupo). */
  const por = (arr, k = 'novedad_id') => { const m = new Map(); arr.forEach((x) => { const key = Number(x[k]); (m.get(key) || m.set(key, []).get(key)).push(x); }); return m; };
  const mAp = por(aprobs), mG = por(grupos), mS = por(servicios, 'grupo_id'), mC = por(cambios, 'grupo_id'), mA = por(saldos, 'grupo_id'), mAd = por(adjuntos), mE = por(eventos);
  /** Fila de detalle_cambios -> { servicio, sentido ('sale'|'entra'), trabajador, cod } (cambio de personal). */
  const detalleCambio = (d) => ({
    id: Number(d.id), t: 'c', servicio: d.servicio_codigo, sentido: d.sentido, trabajador: d.trabajador_nombre, cod: d.trabajador_codigo, comentario: d.comentario || '',
    // Solo si está ligado a otro trabajador: par y valor (positivo; al que sale se le resta, al que entra se le suma). Sin ligar, el objeto queda igual que antes.
    ...(d.par === null || d.par === undefined ? {} : { par: Number(d.par), valor: Number(d.valor) }),
  });
  /** Fila de detalle_saldos -> { servicio, trabajador, doc, cod, cantidad, unidad, valor, comentario } (faltante, sobrante, cambio/pagar valor, servicios a pagar). */
  const detalleSaldo = (d) => ({
    id: Number(d.id), t: 's', servicio: d.servicio_codigo, trabajador: d.trabajador_nombre, cod: d.trabajador_codigo,
    cantidad: n2(d.cantidad), unidad: d.unidad, valor: n2(d.valor), comentario: d.comentario || '',
  });

  return rows.map((r) => {
    const id = Number(r.id);
    const ev = mE.get(id) || [];
    const hechas = new Set((mAp.get(id) || []).map((a) => `${a.fila_tipo}${a.fila_id}|${a.etapa}`));
    /** Marca cada unidad (trabajador, o el grupo si no tiene trabajadores) con sus aprobaciones: ac = Costos, an = Nómina. */
    const marcar = (x, t, fid) => ({ ...x, ac: hechas.has(`${t}${fid}|costos`), an: hechas.has(`${t}${fid}|nomina`) });
    const gs = (mG.get(id) || []).map((g) => ({
      id: Number(g.id), numero: g.numero, tipo: g.tipo, observacion: g.observacion || '', servicios: (mS.get(Number(g.id)) || []).map((x) => x.servicio_codigo),
      nombres: (mS.get(Number(g.id)) || []).map((x) => [x.servicio_codigo, x.servicio_nombre]),
      archivos: (mAd.get(id) || []).filter((a) => a.grupo_numero === g.numero).map((a) => ({ id: Number(a.id), nombre: a.nombre, tamano: a.tamano_bytes })),
      detalles: (g.tipo === 'cambio' ? (mC.get(Number(g.id)) || []).map((d) => marcar(detalleCambio(d), 'c', d.id)) : (mA.get(Number(g.id)) || []).map((d) => marcar(detalleSaldo(d), 's', d.id))),
    })).map((g) => (g.detalles.length ? g : { ...g, ...marcar({}, 'g', g.id) }));
    // Avance de aprobación: unidades = trabajadores (o el grupo si no tiene trabajadores) aprobadas por Costos y por Nómina.
    const unid = gs.flatMap((g) => (g.detalles.length ? g.detalles : [g]));
    const avance = { total: unid.length, costos: unid.filter((x) => x.ac).length, nomina: unid.filter((x) => x.an).length };
    const ultimaNomina = [...ev].reverse().find((e) => e.accion === 'aprobada_nomina');
    return {
      id, version: r.version, estado: r.estado, fechaNovedad: r.fecha_novedad, fechaRegistro: r.registro,
      coordinador: r.coordinador, coordinadorId: r.coordinador_id, registradoPor: r.registrado_por,
      zona: r.zona, subzona: r.subzona, observacion: r.descripcion || '', copiaDe: r.copia_de ? Number(r.copia_de) : null,
      avance, grupos: gs.map(({ nombres, ...g }) => g),
      // Resúmenes de todos los grupos, para filtros, tablas y gráficas.
      tipos: [...new Set(gs.map((g) => g.tipo))],
      servicios: [...new Set(gs.flatMap((g) => g.servicios))],
      nombresServicio: Object.fromEntries(gs.flatMap((g) => g.nombres)),
      archivos: (mAd.get(id) || []).map((a) => ({ id: Number(a.id), nombre: a.nombre, tamano: a.tamano_bytes })),
      adjuntos: (mAd.get(id) || []).length,
      fechaCompletada: r.estado === 'completada' && ultimaNomina ? ultimaNomina.fecha : null,
      historial: ev.map((e) => ({
        accion: e.accion === 'registrada' && r.copia_de ? `Registrada como copia de #${r.copia_de}` : ACCIONES[e.accion],
        usuario: e.usuario, fecha: e.fecha, obs: e.observacion || '',
      })),
    };
  });
}

/**
 * Obtiene una sola novedad con el mismo formato de listar().
 * @param {object} usuario Usuario en sesión (si no puede verla devuelve null).
 * @param {number} id Id de la novedad.
 * @param {object} [cliente=db]
 * @returns {Promise<?object>} La novedad o null si no existe o no es visible.
 */
const obtener = async (usuario, id, cliente = db) => (await listar(usuario, { ids: [id] }, cliente))[0] || null;

module.exports = { listar, obtener, filtroVisible };
