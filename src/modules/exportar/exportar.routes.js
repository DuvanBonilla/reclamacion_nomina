/**
 * @fileoverview Exporta a Excel las novedades que la persona tiene filtradas en pantalla (hojas Datos y RDT).
 */
const { Router } = require('express');
const ExcelJS = require('exceljs');
const db = require('../../config/db');
const { asyncH } = require('../../utils/errores');
const repo = require('../novedades/novedades.repo');
const cargoplanner = require('../cargoplanner/cargoplanner.service');
const { hoyBogota } = require('../../utils/validar');

const router = Router();
/** Minúsculas y sin tildes para comparar texto. @param {any} x @returns {string} */
const sinTilde = (x) => String(x ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/**
 * Búsqueda de la vista por trabajador aplicada a una fila de RDT: ID de la novedad, trabajador (nombre, código o cédula) o servicio (código o nombre).
 * Igual que la tabla Individual: una fila «solo adjunto» (sin trabajador) solo coincide por ID.
 * @param {object} r Fila de v_excel_rdt. @param {any} texto Texto buscado (vacío = todas).
 * @param {Map<string,string>} [cedulas] Cédula de cada código de trabajador (de Cargoplanner).
 * @returns {boolean}
 */
const coincideTexto = (r, texto, cedulas = new Map()) => {
  const q = sinTilde(String(texto || '').slice(0, 100)).trim().replace(/^#/, '');
  if (!q) return true;
  return String(r.id_novedad).startsWith(q) || [r.trabajador_nombre, r.trabajador_codigo, cedulas.get(r.trabajador_codigo), r.trabajador_cedula, r.servicio_codigo, r.servicio_nombre].some((v) => sinTilde(v).includes(q));
};
/** Etiquetas de tipo de novedad tal como salen en el Excel. */
const TIPOS = { cambio: 'Cambio de personal', faltante: 'Saldo faltante', sobrante: 'Saldo sobrante', cambio_valor: 'Cambiar valor', pagar_valor: 'Pagar valor', servicios_pagar: 'Servicios a pagar' };
/** Etiquetas de estado tal como salen en el Excel. */
const ESTADOS = { pendiente_costos: 'Pendiente Costos', pendiente_nomina: 'Pendiente Nómina', completada: 'Aprobada', devuelta: 'Devuelta', anulada: 'Anulada' };
/** Formato numérico de Excel para pesos colombianos. */
const COP = '"$"#,##0.00';
/** Formato de Excel para fecha y hora (las celdas son fechas reales, así ordenan y filtran por fecha). */
const FH = 'dd/mm/yyyy hh:mm';
/** Máximo de novedades por archivo (la pantalla avisa si lo filtrado pasa de este número). Debe coincidir con MAX_EXPORTAR de novedades.js. */
const MAX_IDS = 100000;
/** Movimiento con que sale en el Excel una fila de un grupo sin trabajadores (solo adjunto). */
const SOLO_ADJ = 'Solo adjunto';
/**
 * Convierte un instante a fecha y hora de Bogotá como fecha real de Excel.
 * Excel no guarda zona horaria: se escribe la hora de pared de Bogotá (UTC-5 todo el año, sin horario de verano).
 * @param {?Date} d
 * @returns {?Date}
 */
const fecha = (d) => (d ? new Date(new Date(d).getTime() - 5 * 3600e3) : null);
/**
 * Convierte una fecha local (columna DATE) a medianoche UTC para que Excel no la desplace un día.
 * @param {?Date} d
 * @returns {?Date}
 */
const soloFecha = (d) => (d ? new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) : null);
/**
 * Convierte un numeric de Postgres (texto) a número para que Excel lo trate como número.
 * @param {string|number|null|undefined} v
 * @returns {?number}
 */
const num = (v) => (v === null || v === undefined ? null : Number(v));
/** Compara como la tabla de la pantalla (operadores > y <). @returns {number} */
const cmp = (a, b) => (a > b ? 1 : a < b ? -1 : 0);

/**
 * Crea una hoja con encabezado fijo, filtros automáticos y estilo del Excel de referencia
 * (encabezado azul con texto blanco; la columna del valor en verde).
 * @param {ExcelJS.Workbook} wb
 * @param {string} nombre Nombre de la hoja.
 * @param {Array<{header:string,key:string,width:number,style: (object|undefined)}>} columnas Definición de columnas de ExcelJS.
 * @param {object[]} filas Objetos con las llaves de `columnas`.
 * @param {string} columnaVerde `key` de la columna con encabezado verde.
 * @returns {ExcelJS.Worksheet}
 */
function hoja(wb, nombre, columnas, filas, columnaVerde) {
  const ws = wb.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columnas;
  ws.addRows(filas);
  const cab = ws.getRow(1);
  // Encabezado como el del Excel de referencia: azul con texto blanco, y la columna del valor a pagar en verde.
  cab.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  cab.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  cab.height = 32;
  columnas.forEach((c, i) => {
    cab.getCell(i + 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: c.key === columnaVerde ? 'FF70AD47' : 'FF4472C4' } };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };
  return ws;
}

/**
 * Agrega debajo de los datos (separado por una fila en blanco, para que no entre en el filtro ni al ordenar) un total del valor por tipo.
 * Cada tipo va por separado porque no todos suman igual: el saldo sobrante es un descuento y «Cambiar valor» es un valor nuevo, no un pago.
 * Las celdas usan SUMIFS/COUNTIFS (se recalculan si se edita la hoja) y llevan el resultado ya calculado.
 * @param {ExcelJS.Worksheet} ws Hoja ya llena. @param {object[]} filas Las mismas filas que se escribieron.
 * @param {string} kTipo `key` de la columna Tipo. @param {string} kValor `key` de la columna del valor. @param {string} kEtiqueta `key` de la columna donde va el rótulo.
 */
function totalesPorTipo(ws, filas, kTipo, kValor, kEtiqueta) {
  const tipos = Object.values(TIPOS).filter((t) => filas.some((f) => f[kTipo] === t));
  if (!tipos.length) return;
  const ult = filas.length + 1, cT = ws.getColumn(kTipo).letter, cV = ws.getColumn(kValor).letter;
  const rT = `$${cT}$2:$${cT}$${ult}`, rV = `$${cV}$2:$${cV}$${ult}`;
  let n = ult + 2;
  const titulo = ws.getRow(n);
  titulo.getCell(kEtiqueta).value = 'Totales por tipo';
  titulo.getCell(kTipo).value = 'Tipo';
  titulo.getCell(kValor).value = 'Valor total';
  titulo.font = { bold: true };
  tipos.forEach((t) => {
    const r = ws.getRow(++n), del = filas.filter((f) => f[kTipo] === t);
    r.getCell(kEtiqueta).value = { formula: `"Filas: "&COUNTIFS(${rT},"${t}")`, result: `Filas: ${del.length}` };
    r.getCell(kTipo).value = t;
    r.getCell(kValor).value = { formula: `SUMIFS(${rV},${rT},"${t}")`, result: del.reduce((s, f) => s + (f[kValor] || 0), 0) };
    r.getCell(kValor).numFmt = COP;
  });
}

/**
 * POST /exportar — Genera y descarga el .xlsx de las novedades indicadas (las que el usuario tiene filtradas).
 * No requiere permiso: cualquier persona con sesión puede exportar (el Excel grupal solo el administrador). Cuerpo:
 * - ids: lista separada por comas (máx. 100000, ver MAX_IDS), en el orden de la tabla de la pantalla (el Excel sale en ese orden).
 * - tipo (opcional): solo los grupos de ese tipo, en ambos modos.
 * - modo = 'trabajadores' (opcional): una sola hoja con una fila por trabajador; con q, estado y adjunto se filtra fila por fila
 *   y con ordenCol/ordenDir se repite el orden por columna de la tabla Individual.
 * Se vuelve a aplicar la visibilidad por rol, así que nunca salen novedades que la persona no puede ver.
 * Hoja «Datos»: una fila por grupo (v_excel_datos). Hoja «RDT»: una fila por movimiento/trabajador (v_excel_rdt), más una fila
 * «Solo adjunto» por cada grupo sin trabajadores. Respuesta: archivo novedades_AAAA-MM-DD.xlsx.
 */
router.post('/exportar', asyncH(async (req, res) => {
  // El Excel grupal (hojas Datos y RDT) es solo del Administrador; los demás roles solo exportan el individual.
  if (req.body.modo !== 'trabajadores' && req.usuario.rolCodigo !== 'administrador') return res.status(403).send('El Excel grupal es solo para el administrador.');
  const pedidos = String(req.body.ids || '').split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, MAX_IDS);
  /**
   * La visibilidad se vuelve a aplicar aquí: solo salen novedades que esta persona puede ver. Se usa la misma regla de visibilidad
   * de la tabla (repo.filtroVisible) pero solo se leen los ids, sin cargar grupos, trabajadores, adjuntos ni historial.
   */
  const pv = [pedidos];
  const visibles = pedidos.length
    ? (await db.query(`SELECT n.id FROM novedades n WHERE n.id = ANY($1::bigint[]) AND ${repo.filtroVisible(req.usuario, pv)}`, pv)).rows.map((r) => Number(r.id))
    : [];
  const [datos, rdt, adj, apr, filasId] = visibles.length ? await Promise.all([
    db.query('SELECT * FROM v_excel_datos WHERE id_novedad = ANY($1::bigint[]) ORDER BY id_novedad DESC, grupo', [visibles]),
    db.query('SELECT * FROM v_excel_rdt WHERE id_novedad = ANY($1::bigint[]) ORDER BY id_novedad DESC, grupo, movimiento DESC, servicio_codigo, trabajador_nombre', [visibles]),
    db.query('SELECT novedad_id, grupo_numero, string_agg(nombre, \', \' ORDER BY id) AS nombres, count(*)::int AS n FROM adjuntos WHERE novedad_id = ANY($1::bigint[]) GROUP BY novedad_id, grupo_numero', [visibles]),
    // Aprobaciones por trabajador (fecha de Costos y de Nómina de cada fila), identificadas por novedad, grupo, servicio, trabajador y sentido;
    // y las de los grupos sin trabajadores (t = 'g'), identificadas por novedad y grupo.
    db.query(`SELECT g.novedad_id, g.numero, d.servicio_codigo, d.trabajador_codigo, d.sentido AS sentido, a.etapa, a.creado_en, 'c' AS t
                FROM aprobaciones a JOIN detalle_aprobacion da ON da.id = a.detalle_aprobacion_id JOIN cambios d ON d.id = da.cambio_id JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[])
              UNION ALL
              SELECT g.novedad_id, g.numero, d.servicio_codigo, d.trabajador_codigo, NULL, a.etapa, a.creado_en, 's'
                FROM aprobaciones a JOIN detalle_aprobacion da ON da.id = a.detalle_aprobacion_id JOIN saldos d ON d.id = da.saldo_id JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[])
              UNION ALL
              SELECT g.novedad_id, g.numero, NULL, NULL, NULL, a.etapa, a.creado_en, 'g'
                FROM aprobaciones a JOIN detalle_aprobacion da ON da.id = a.detalle_aprobacion_id JOIN grupos g ON g.id = da.grupo_id WHERE g.novedad_id = ANY($1::bigint[])`, [visibles]),
    // Id de cada trabajador dentro de su grupo: con él las filas salen en el mismo orden en que se registraron (igual que en la pantalla).
    db.query(`SELECT g.novedad_id, g.numero, d.servicio_codigo, d.trabajador_codigo, d.sentido, d.id FROM cambios d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[])
              UNION ALL
              SELECT g.novedad_id, g.numero, d.servicio_codigo, d.trabajador_codigo, NULL, d.id FROM saldos d JOIN grupos g ON g.id = d.grupo_id WHERE g.novedad_id = ANY($1::bigint[])`, [visibles]),
  ]) : [{ rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }, { rows: [] }];

  /** Clave de un trabajador (o de un grupo sin trabajadores) dentro de la novedad: «novedad-grupo-servicio-trabajador-sentido» o «novedad-grupo-g». */
  const clave = (nov, grupo, serv, trab, sentido, soloAdj) => (soloAdj ? `${nov}-${grupo}-g` : `${nov}-${grupo}-${serv}-${trab}-${sentido || ''}`);
  /** Fecha de aprobación de cada trabajador (o grupo sin trabajadores) por etapa: «clave|etapa». */
  const aprDe = new Map(apr.rows.map((a) => [`${clave(a.novedad_id, a.numero, a.servicio_codigo, a.trabajador_codigo, a.sentido, a.t === 'g')}|${a.etapa}`, a.creado_en]));
  /** Clave de una fila del RDT. */
  const claveFila = (r) => clave(r.id_novedad, r.grupo, r.servicio_codigo, r.trabajador_codigo, r.tipo === 'cambio' ? (r.movimiento === 'Sale' ? 'sale' : 'entra') : '', r.soloAdj);
  /** Fechas de aprobación de Costos y Nómina de una fila del RDT (vacías si aún está pendiente). */
  const aprFila = (r) => { const k = claveFila(r); return { ac: fecha(aprDe.get(`${k}|costos`)), an: fecha(aprDe.get(`${k}|nomina`)) }; };
  /** Estado de una fila (igual que la vista Individual): anulada y devuelta mandan; si no, depende de sus aprobaciones. @param {object} r Fila de RDT. @param {string} estadoNovedad */
  const estadoFila = (r, estadoNovedad) => {
    if (estadoNovedad === 'anulada' || estadoNovedad === 'devuelta') return estadoNovedad;
    const k = claveFila(r);
    return !aprDe.has(`${k}|costos`) ? 'pendiente_costos' : !aprDe.has(`${k}|nomina`) ? 'pendiente_nomina' : 'completada';
  };
  /** Nombres y cantidad de adjuntos de cada grupo, por «novedad-grupo». */
  const adjDe = new Map(adj.rows.map((a) => [`${a.novedad_id}-${a.grupo_numero}`, a]));
  /** Datos generales de cada grupo (hoja Datos), por «novedad-grupo». */
  const gen = new Map(datos.rows.map((r) => [`${r.id_novedad}-${r.grupo}`, r]));
  /** Id de registro de cada trabajador, por su clave. */
  const idDe = new Map(filasId.rows.map((f) => [clave(f.novedad_id, f.numero, f.servicio_codigo, f.trabajador_codigo, f.sentido), Number(f.id)]));
  /** Posición de cada novedad en la tabla de la pantalla (orden de `ids`). */
  const pos = new Map(pedidos.map((id, i) => [id, i]));

  // Grupos sin trabajadores (solo adjunto): una fila con el trabajador vacío, como en la tabla Individual.
  const vacias = datos.rows.filter((g) => Number(g.cantidad_hombres) === 0).map((g) => ({
    id_novedad: g.id_novedad, grupo: g.grupo, tipo: g.tipo, movimiento: SOLO_ADJ, soloAdj: true, serviciosGrupo: g.servicios,
    servicio_codigo: null, servicio_nombre: null, trabajador_codigo: null, trabajador_nombre: null, trabajador_cedula: null, unidad: null, cantidad: null, valor: null, comentario: null,
  }));
  /** Todas las filas (trabajadores y grupos sin trabajadores) en el orden de la pantalla: novedad, grupo y orden de registro (en cambio de personal, primero los que salen). */
  const filasRdt = [...rdt.rows, ...vacias].sort((a, b) => (pos.get(Number(a.id_novedad)) ?? 1e9) - (pos.get(Number(b.id_novedad)) ?? 1e9) || Number(b.id_novedad) - Number(a.id_novedad)
    || a.grupo - b.grupo || (a.tipo === 'cambio' ? cmp(b.movimiento, a.movimiento) : 0) || (idDe.get(claveFila(a)) || 0) - (idDe.get(claveFila(b)) || 0));
  /** Grupos en el orden de la pantalla. */
  const filasDatos = [...datos.rows].sort((a, b) => (pos.get(Number(a.id_novedad)) ?? 1e9) - (pos.get(Number(b.id_novedad)) ?? 1e9) || Number(b.id_novedad) - Number(a.id_novedad) || a.grupo - b.grupo);
  /** Filtro de tipo de la pantalla: solo los grupos de ese tipo (en ambos modos). */
  const tipoOk = (r) => !TIPOS[req.body.tipo] || r.tipo === req.body.tipo;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Novedades de nómina';
  wb.created = new Date();
  // Excel recalcula las fórmulas de totales al abrir el archivo.
  wb.calcProperties.fullCalcOnLoad = true;
  const hoy = hoyBogota();

  // Modo «trabajadores»: una sola hoja, una fila por trabajador/movimiento con los datos generales de su novedad y grupo.
  if (req.body.modo === 'trabajadores') {
    // La cédula se busca en la guardada en la base (incluye retirados) y en la de Cargoplanner; si este no responde, queda la guardada.
    const catalogo = req.body.q ? await cargoplanner.trabajadores(req.usuario.sede).catch(() => []) : [];
    const cedulas = new Map(catalogo.map((t) => [t.codigo, t.cedula]));
    const lista = filasRdt.filter((r) => tipoOk(r) && coincideTexto(r, req.body.q, cedulas)
      // Filtros por fila de la vista Individual: estado de la fila y «con adjunto» (del grupo de la fila).
      && (!ESTADOS[req.body.estado] || estadoFila(r, (gen.get(`${r.id_novedad}-${r.grupo}`) || {}).estado) === req.body.estado)
      && (req.body.adjunto !== '1' || adjDe.get(`${r.id_novedad}-${r.grupo}`)));
    // Orden por columna de la tabla Individual (tipo, trabajador, servicio o adjunto); el empate conserva el orden por novedad, igual que la pantalla.
    const porCol = {
      tipo: (r) => TIPOS[r.tipo], trabajadores: (r) => r.trabajador_nombre || '',
      servicio: (r) => (r.soloAdj ? String(r.serviciosGrupo || '').split(' · ')[0] : r.servicio_codigo), adjunto: (r) => (adjDe.get(`${r.id_novedad}-${r.grupo}`) || { n: 0 }).n,
    }[req.body.ordenCol];
    const dir = req.body.ordenDir === '1' ? 1 : -1;
    if (porCol) lista.sort((a, b) => cmp(porCol(a), porCol(b)) * dir || Number(b.id_novedad) - Number(a.id_novedad));
    const filas = lista.map((r) => {
      const g = gen.get(`${r.id_novedad}-${r.grupo}`) || {};
      return {
        id: Number(r.id_novedad), grupo: r.grupo, fecha: soloFecha(g.fecha_novedad), semana: g.semana, zona: g.zona, sub: g.zona_especifica, coord: g.coordinador,
        tipo: TIPOS[r.tipo], sc: r.servicio_codigo, sn: r.soloAdj ? r.serviciosGrupo : r.servicio_nombre, tc: r.trabajador_codigo, tn: r.soloAdj ? `— ${SOLO_ADJ} —` : r.trabajador_nombre,
        un: r.unidad === 'No aplica' ? null : r.unidad, ca: num(r.cantidad), va: num(r.valor), co: r.comentario,
        estado: ESTADOS[estadoFila(r, g.estado)], ...aprFila(r), reg: fecha(g.registrado_en),
      };
    });
    const ws = hoja(wb, 'Trabajadores', [
      { header: 'ID novedad', key: 'id', width: 11 }, { header: 'Grupo', key: 'grupo', width: 8 }, { header: 'Fecha novedad', key: 'fecha', width: 14, style: { numFmt: 'dd/mm/yyyy' } },
      { header: 'Semana', key: 'semana', width: 9 }, { header: 'Zona', key: 'zona', width: 16 }, { header: 'Zona específica', key: 'sub', width: 20 }, { header: 'Coordinador', key: 'coord', width: 24 },
      { header: 'Tipo', key: 'tipo', width: 20 },
      { header: 'Código servicio', key: 'sc', width: 14 }, { header: 'Servicio', key: 'sn', width: 30 },
      { header: 'Código trabajador', key: 'tc', width: 14 }, { header: 'Trabajador', key: 'tn', width: 26 },
      { header: 'Unidad de pago', key: 'un', width: 14 }, { header: 'Cantidad', key: 'ca', width: 10, style: { numFmt: 'General' } },
      { header: 'Valor (COP)', key: 'va', width: 16, style: { numFmt: COP } },
      // Aprobación del trabajador justo después de sus datos.
      { header: 'Estado del trabajador', key: 'estado', width: 18 }, { header: 'Aprobada Costos', key: 'ac', width: 17, style: { numFmt: FH } }, { header: 'Aprobada Nómina', key: 'an', width: 17, style: { numFmt: FH } },
      { header: 'Registrada', key: 'reg', width: 17, style: { numFmt: FH } },
      { header: 'Comentario', key: 'co', width: 40 }, // siempre la última columna
    ], filas, 'va');
    totalesPorTipo(ws, filas, 'tipo', 'va', 'id');
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.set('Content-Disposition', `attachment; filename="novedades_por_trabajador_${hoy}.xlsx"`);
    return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  const rdtOk = filasRdt.filter(tipoOk);
  /**
   * Estado y fechas de aprobación de cada grupo, calculados con las aprobaciones de sus trabajadores (o del grupo si no tiene trabajadores):
   * el grupo queda aprobado por una etapa cuando todos sus trabajadores lo están, y la fecha es la de la última aprobación.
   */
  const aprGrupo = new Map();
  rdtOk.forEach((r) => {
    const k = `${r.id_novedad}-${r.grupo}`, a = aprDe.get(`${claveFila(r)}|costos`), n = aprDe.get(`${claveFila(r)}|nomina`);
    const x = aprGrupo.get(k) || { total: 0, c: 0, n: 0, fc: null, fn: null };
    x.total += 1;
    if (a) { x.c += 1; if (!x.fc || a > x.fc) x.fc = a; }
    if (n) { x.n += 1; if (!x.fn || n > x.fn) x.fn = n; }
    aprGrupo.set(k, x);
  });
  /**
   * Estado de un grupo para el Excel: anulada o devuelta se respetan; si no, depende de cuántos de sus trabajadores aprobó Costos y luego Nómina.
   * @param {object} r Fila del RDT.
   * @returns {string}
   */
  const estadoGrupo = (r) => {
    if (r.estado === 'anulada' || r.estado === 'devuelta') return r.estado;
    const x = aprGrupo.get(`${r.id_novedad}-${r.grupo}`) || { total: 0 };
    return !x.total || x.c < x.total ? 'pendiente_costos' : x.n < x.total ? 'pendiente_nomina' : 'completada';
  };
  const filasD = filasDatos.filter(tipoOk).map((r) => {
    const x = aprGrupo.get(`${r.id_novedad}-${r.grupo}`) || { total: 0 };
    return {
      id: Number(r.id_novedad), grupo: r.grupo, fecha: soloFecha(r.fecha_novedad), anio: r.anio, semana: r.semana, zona: r.zona, sub: r.zona_especifica, coord: r.coordinador,
      tipo: TIPOS[r.tipo], serv: r.servicios, cs: Number(r.cantidad_servicios), ch: Number(r.cantidad_hombres),
      valor: num(r.valor_total), estado: ESTADOS[estadoGrupo(r)],
      ac: x.total && x.c === x.total ? fecha(x.fc) : null, an: x.total && x.n === x.total ? fecha(x.fn) : null,
      reg: fecha(r.registrado_en), obs: r.observacion,
    };
  });
  const wsD = hoja(wb, 'Datos', [
    { header: 'ID novedad', key: 'id', width: 11 }, { header: 'Grupo', key: 'grupo', width: 8 }, { header: 'Fecha novedad', key: 'fecha', width: 14, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Año', key: 'anio', width: 7 }, { header: 'Semana', key: 'semana', width: 9 },
    { header: 'Zona', key: 'zona', width: 16 }, { header: 'Zona específica', key: 'sub', width: 20 }, { header: 'Coordinador', key: 'coord', width: 24 },
    { header: 'Tipo', key: 'tipo', width: 20 }, { header: 'Servicios', key: 'serv', width: 44 }, { header: 'Cant. servicios', key: 'cs', width: 10 },
    { header: 'Cantidad de hombres', key: 'ch', width: 12 },
    { header: 'Valor total', key: 'valor', width: 16, style: { numFmt: COP } },
    // Aprobación del grupo (todos sus trabajadores), justo después de sus datos.
    { header: 'Estado del grupo', key: 'estado', width: 18 }, { header: 'Aprobada Costos', key: 'ac', width: 17, style: { numFmt: FH } }, { header: 'Aprobada Nómina', key: 'an', width: 17, style: { numFmt: FH } },
    { header: 'Registrada', key: 'reg', width: 17, style: { numFmt: FH } },
    { header: 'Observación del grupo', key: 'obs', width: 44 },
  ], filasD, 'valor');
  totalesPorTipo(wsD, filasD, 'tipo', 'valor', 'id');

  const filasR = rdtOk.map((r) => {
    const g = gen.get(`${r.id_novedad}-${r.grupo}`) || {};
    return {
      id: Number(r.id_novedad), grupo: r.grupo, fecha: soloFecha(g.fecha_novedad), semana: g.semana, zona: g.zona, sub: g.zona_especifica, coord: g.coordinador,
      tipo: TIPOS[r.tipo], sc: r.servicio_codigo, sn: r.soloAdj ? r.serviciosGrupo : r.servicio_nombre,
      tc: r.trabajador_codigo, tn: r.soloAdj ? `— ${SOLO_ADJ} —` : r.trabajador_nombre, un: r.unidad === 'No aplica' ? null : r.unidad, ca: num(r.cantidad), va: num(r.valor),
      estado: ESTADOS[estadoFila(r, g.estado)], ...aprFila(r), reg: fecha(g.registrado_en), co: r.comentario,
    };
  });
  const wsR = hoja(wb, 'RDT', [
    { header: 'ID novedad', key: 'id', width: 11 }, { header: 'Grupo', key: 'grupo', width: 8 }, { header: 'Fecha novedad', key: 'fecha', width: 14, style: { numFmt: 'dd/mm/yyyy' } },
    { header: 'Semana', key: 'semana', width: 9 }, { header: 'Zona', key: 'zona', width: 16 }, { header: 'Zona específica', key: 'sub', width: 20 }, { header: 'Coordinador', key: 'coord', width: 24 },
    { header: 'Tipo', key: 'tipo', width: 20 },
    { header: 'Código servicio', key: 'sc', width: 14 }, { header: 'Servicio', key: 'sn', width: 30 },
    { header: 'Código trabajador', key: 'tc', width: 14 }, { header: 'Trabajador', key: 'tn', width: 26 },
    { header: 'Unidad de pago', key: 'un', width: 14 }, { header: 'Cantidad', key: 'ca', width: 10, style: { numFmt: 'General' } },
    { header: 'Valor (COP)', key: 'va', width: 16, style: { numFmt: COP } },
    // Aprobación del trabajador justo después de sus datos (estado y fechas son de la misma fila, no de la novedad).
    { header: 'Estado del trabajador', key: 'estado', width: 18 }, { header: 'Aprobada Costos', key: 'ac', width: 17, style: { numFmt: FH } }, { header: 'Aprobada Nómina', key: 'an', width: 17, style: { numFmt: FH } },
    { header: 'Registrada', key: 'reg', width: 17, style: { numFmt: FH } },
    { header: 'Comentario', key: 'co', width: 40 }, // siempre la última columna
  ], filasR, 'va');
  totalesPorTipo(wsR, filasR, 'tipo', 'va', 'id');

  res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.set('Content-Disposition', `attachment; filename="novedades_${hoy}.xlsx"`);
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}));

module.exports = router;
