/**
 * @fileoverview Rutas de Configuración (usuarios y permisos) y de la lista de coordinadores. Cada grupo de rutas exige su propio permiso.
 */

const { Router } = require('express');
const db = require('../../config/db');
const { PERMISOS_VISIBLES, CODIGOS, ROLES, FIJOS, SEDE_PERMISOS } = require('../../config/permisos');
const { requerirPermiso } = require('../../middlewares/auth');
const { asyncH, ErrorApp } = require('../../utils/errores');
const { vistaDatos } = require('../datosApp');
const auth = require('../auth/auth.service');
const V = require('../../utils/validar');

const router = Router();
router.use(['/configuracion', '/usuarios', '/api/usuarios'], requerirPermiso('gestionar_usuarios'));
// La lista de coordinadores la administran también quienes tienen su propio permiso (p. ej. Nómina).
router.use(['/coordinadores', '/api/coordinadores'], requerirPermiso('gestionar_coordinadores'));

/** Atajo para crear errores 400 de validación (ver utils/validar.js). */
const bad = V.bad;
/**
 * Lee y valida el parámetro :id de la URL.
 * @param {express.Request} req
 * @returns {number} id numérico positivo
 * @throws {ErrorApp} 404 si el id no es un entero válido (para no revelar si existe).
 */
const idUrl = (req) => { try { return V.id(req.params.id); } catch (_) { throw new ErrorApp(404, 'El registro no existe.'); } };
/**
 * Traduce lo que envía el formulario (código del rol o su nombre visible) al código del rol.
 * @param {string} v Ej. 'costos' o 'Costos'
 * @returns {string|undefined} Código del rol (clave de ROLES) o undefined si no existe.
 */
const rolDe = (v) => Object.keys(ROLES).find((k) => k === v || ROLES[k].nombre === v);

/** Consulta base de usuarios: une la zona y agrega los permisos en un arreglo (permisos[]). Cada uso añade su WHERE y GROUP BY u.id, z.nombre. */
const SELECT = `SELECT u.id, u.nombre, u.usuario AS codigo, u.correo, u.rol, z.nombre AS zona, u.activo,
                       COALESCE(array_agg(p.permiso ORDER BY p.permiso) FILTER (WHERE p.permiso IS NOT NULL), '{}') AS permisos
                  FROM usuarios u LEFT JOIN zonas z ON z.id = u.zona_id LEFT JOIN usuario_permisos p ON p.usuario_id = u.id`;
/**
 * Convierte una fila de usuario al formato que consume la vista.
 * @param {object} u Fila de SELECT
 * @returns {object} Misma fila con rolCodigo (código), rol (nombre visible) y zona ('Todas' si no tiene).
 */
const mostrar = (u) => ({ ...u, rolCodigo: u.rol, rol: ROLES[u.rol].nombre, zona: u.zona || 'Todas' });

/** GET /usuarios — Dirección anterior de la pantalla; ahora se llama Configuración. */
router.get('/usuarios', (req, res) => res.redirect(301, '/configuracion'));

/** GET /configuracion — Gestión de usuarios con su rol/permisos y zonas. Requiere gestionar_usuarios. */
router.get('/configuracion', vistaDatos, asyncH(async (req, res) => {
  const { rows } = await db.query(`${SELECT} GROUP BY u.id, z.nombre ORDER BY u.activo DESC, u.nombre`);
  const { rows: zonas } = await db.query('SELECT nombre FROM zonas ORDER BY id');
  res.render('usuarios/index', {
    titulo: 'Configuración', subtitulo: '',
    activo: 'configuracion', usuarios: rows.map(mostrar), PERMISOS: PERMISOS_VISIBLES, ROLES, zonas: zonas.map((z) => z.nombre), scripts: ['usuarios.js'],
  });
}));

/** GET /coordinadores — Vista independiente con la lista de coordinadores (se eligen en el campo Coordinador de cada novedad). Requiere gestionar_coordinadores. */
router.get('/coordinadores', vistaDatos, asyncH(async (req, res) => {
  const { rows: coordinadores } = await db.query('SELECT id, nombre, activo FROM coordinadores WHERE sede_id = $1 ORDER BY activo DESC, nombre', [req.usuario.sedeId]);
  res.render('usuarios/coordinadores', {
    titulo: 'Coordinadores', subtitulo: '',
    activo: 'coordinadores', coordinadores, scripts: ['coordinadores.js'],
  });
}));

/**
 * Valida el cuerpo y aplica las reglas de quién puede asignar qué.
 *
 * Valida el cuerpo de crear/editar un usuario y aplica las reglas de quién puede asignar qué.
 * Reglas: solo un administrador gestiona administradores; nadie otorga permisos que no tiene
 * (se permiten los que el usuario editado ya tenía); el rol coordinador exige una zona existente;
 * el nombre completo no puede repetirse.
 * @param {pg.PoolClient} c Conexión de la transacción en curso.
 * @param {object} actor req.usuario (quien hace el cambio) con rolCodigo y permisos.
 * @param {object} b Cuerpo: nombre, codigo, correo, rol, zona, permisos[], activo.
 * @param {object} [actual] Usuario existente (solo al editar).
 * @returns {Promise<{nombre:string,usuario:string,correo:string,rol:string,zonaId:?number,permisos:string[],activo:boolean}>}
 * @throws {ErrorApp} 400 por datos inválidos; 403 por permisos insuficientes.
 */
async function leer(c, actor, b, actual) {
  V.objeto(b, 'Los datos');
  const nombre = V.nombrePersona(b.nombre), usuario = V.usuario(b.codigo), correo = V.correo(b.correo);
  const rol = rolDe(b.rol);
  if (!rol) throw bad('Selecciona el rol.');
  // Aprobación y Administración no se editan: salen siempre de la plantilla del rol (se ignora lo que envíe el cliente).
  let permisos = [...new Set(V.lista(b.permisos, { campo: 'Permisos', max: 50 }))].filter((p) => !FIJOS.includes(p));
  if (permisos.some((p) => !CODIGOS.includes(p))) throw bad('Hay permisos que no existen.');
  // Acceso a sedes: solo el Administrador lo asigna (el rol Administrador siempre tiene todas); si otro usuario edita, se conserva lo que ya tenía.
  const deSede = permisos.filter((p) => SEDE_PERMISOS.includes(p));
  permisos = permisos.filter((p) => !SEDE_PERMISOS.includes(p));
  const sedesFinal = rol === 'administrador' ? SEDE_PERMISOS
    : actor.rolCodigo === 'administrador' ? deSede : (actual ? actual.permisos.filter((p) => SEDE_PERMISOS.includes(p)) : []);
  // Quien no es administrador no puede crear ni modificar administradores, ni dar permisos que no tiene.
  if (actor.rolCodigo !== 'administrador') {
    if (rol === 'administrador' || (actual && actual.rol === 'administrador')) throw new ErrorApp(403, 'Solo un administrador puede gestionar cuentas de administrador.');
    const permitidos = new Set([...actor.permisos, ...(actual ? actual.permisos : [])]);
    if (permisos.some((p) => !permitidos.has(p))) throw new ErrorApp(403, 'No puedes asignar permisos que tú no tienes.');
  }
  permisos = [...permisos, ...ROLES[rol].permisos.filter((p) => FIJOS.includes(p)), ...sedesFinal];
  let zonaId = null;
  if (rol === 'coordinador') {
    const z = await c.query('SELECT id FROM zonas WHERE nombre = $1', [String(b.zona || '')]);
    if (!z.rows[0]) throw bad('El coordinador necesita una zona.');
    zonaId = z.rows[0].id;
  }
  await nombreUnico(c, nombre, actual && actual.id);
  return { nombre, usuario, correo, rol, zonaId, permisos, activo: b.activo !== false };
}

/**
 * El nombre completo no puede repetirse entre usuarios (sin importar mayúsculas, tildes ni espacios de más).
 *
 * Normaliza un nombre para compararlo: sin tildes, minúsculas y espacios simples.
 * @param {string} n
 * @returns {string} Ej. 'José  Pérez' -> 'jose perez'
 */
const claveNombre = (n) => String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * Verifica que ningún otro usuario tenga el mismo nombre completo.
 * @param {pg.PoolClient} c
 * @param {string} nombre Nombre ya validado.
 * @param {number} [idActual] Id del usuario que se edita (se excluye de la comparación).
 * @throws {ErrorApp} 400 con el nombre existente si hay repetido.
 */
async function nombreUnico(c, nombre, idActual) {
  const { rows } = await c.query('SELECT id, nombre FROM usuarios WHERE id <> $1', [Number(idActual) || 0]);
  const igual = rows.find((u) => claveNombre(u.nombre) === claveNombre(nombre));
  if (igual) throw bad(`Ya existe un usuario con el nombre «${igual.nombre}». El nombre completo no se puede repetir.`);
}

/**
 * Reemplaza todos los permisos individuales del usuario por la lista dada (borra y vuelve a insertar).
 * @param {pg.PoolClient} c Debe ir dentro de la transacción del llamador.
 * @param {number} id Usuario.
 * @param {string[]} permisos Códigos ya validados contra CODIGOS.
 */
const guardarPermisos = async (c, id, permisos) => {
  await c.query('DELETE FROM usuario_permisos WHERE usuario_id = $1', [id]);
  if (permisos.length) await c.query('INSERT INTO usuario_permisos (usuario_id, permiso) SELECT $1, unnest($2::text[])', [id, permisos]);
};
/**
 * Convierte la violación de unicidad de Postgres (23505) en un error 400 legible.
 * @param {Error} err
 * @returns {Error} 400 'correo' o 'nombre de acceso' repetido; cualquier otro error sin cambios.
 */
const duplicado = (err) => {
  if (err.code !== '23505') return err;
  return bad(/correo/.test(err.constraint) ? 'Ya existe un usuario con ese correo.' : 'Ya existe un usuario con ese nombre de acceso.');
};

/**
 * POST /api/usuarios — Crea un usuario con la contraseña que escribe el administrador (8 a 72 caracteres, letras y números, sin espacios).
 * No se le pide a la persona cambiarla al ingresar.
 * Cuerpo: ver leer() + clave + sinAcceso (solo coordinador: queda sin clave válida, solo para la lista; en ese caso no lleva clave).
 * Respuesta 201: { usuario: id }.
 */
router.post('/api/usuarios', asyncH(async (req, res) => {
  V.objeto(req.body, 'Los datos');
  const hash = typeof req.body.clave === 'string' && req.body.clave.length <= 200 ? await auth.hashear(req.body.clave) : null;
  let sinAcceso = false;
  try {
    const id = await db.withTransaction(async (c) => {
      const d = await leer(c, req.usuario, req.body);
      // Coordinador sin acceso: solo figura en la lista de coordinadores. '!' no es un hash válido, así que nadie puede ingresar con esa cuenta.
      sinAcceso = d.rol === 'coordinador' && req.body.sinAcceso === true;
      if (!sinAcceso) {
        const problema = auth.validarClave(req.body.clave);
        if (problema) throw new ErrorApp(400, problema);
      }
      const { rows } = await c.query(
        `INSERT INTO usuarios (nombre, usuario, correo, clave_hash, rol, zona_id, activo, debe_cambiar_clave) VALUES ($1,$2,$3,$4,$5,$6,$7,false) RETURNING id`,
        [d.nombre, d.usuario, d.correo, sinAcceso ? '!' : hash, d.rol, d.zonaId, d.activo]);
      await guardarPermisos(c, rows[0].id, d.permisos);
      return rows[0].id;
    });
    res.status(201).json({ usuario: id });
  } catch (err) { throw duplicado(err); }
}));

/**
 * PUT /api/usuarios/:id — Edita datos, rol, zona, estado y permisos (transacción con bloqueo de fila).
 * Protecciones: no puedes desactivarte, cambiar tu rol ni quitarte gestionar_usuarios;
 * siempre debe quedar al menos un administrador activo.
 */
router.put('/api/usuarios/:id', asyncH(async (req, res) => {
  const id = idUrl(req);
  try {
    await db.withTransaction(async (c) => {
      await c.query('SELECT 1 FROM usuarios WHERE id = $1 FOR UPDATE', [id]);
      const actual = (await c.query(`${SELECT} WHERE u.id = $1 GROUP BY u.id, z.nombre`, [id])).rows[0];
      if (!actual) throw new ErrorApp(404, 'El usuario no existe.');
      const d = await leer(c, req.usuario, req.body, actual);
      const quedaAdmin = d.rol === 'administrador' && d.activo;
      if (id === req.usuario.id && (!d.activo || d.rol !== actual.rol || !d.permisos.includes('gestionar_usuarios'))) {
        throw bad('No puedes desactivar tu cuenta, cambiar tu rol ni quitarte la gestión de usuarios.');
      }
      if (actual.rol === 'administrador' && actual.activo && !quedaAdmin) {
        const otros = await c.query(`SELECT 1 FROM usuarios WHERE rol = 'administrador' AND activo AND id <> $1`, [id]);
        if (!otros.rows[0]) throw bad('Debe quedar al menos un administrador activo.');
      }
      await c.query('UPDATE usuarios SET nombre=$2, usuario=$3, correo=$4, rol=$5, zona_id=$6, activo=$7 WHERE id=$1',
        [id, d.nombre, d.usuario, d.correo, d.rol, d.zonaId, d.activo]);
      await guardarPermisos(c, id, d.permisos);
    });
    res.json({ ok: true });
  } catch (err) { throw duplicado(err); }
}));

/**
 * POST /api/usuarios/:id/clave — Cambia la clave y cierra las sesiones abiertas de esa cuenta (salvo la propia). Solo un administrador puede hacerlo a otro administrador.
 * - Con `clave` en el cuerpo: fija esa contraseña (8 a 72 caracteres, letras y números, sin espacios). Solo obliga a cambiarla al ingresar si `cambiarAlIngresar` es true.
 *   Respuesta: { definida: true }.
 * - Sin `clave`: genera una temporal y obliga a cambiarla. Respuesta: { claveTemporal }.
 */
router.post('/api/usuarios/:id/clave', asyncH(async (req, res) => {
  const id = idUrl(req);
  const definida = req.body && req.body.clave !== undefined;
  if (definida) {
    const problema = auth.validarClave(req.body.clave);
    if (problema) throw new ErrorApp(400, problema);
  }
  const actual = (await db.query(`SELECT u.rol, COALESCE(array_agg(p.permiso) FILTER (WHERE p.permiso IS NOT NULL), '{}') AS permisos
                                    FROM usuarios u LEFT JOIN usuario_permisos p ON p.usuario_id = u.id WHERE u.id = $1 GROUP BY u.id`, [id])).rows[0];
  if (!actual) throw new ErrorApp(404, 'El usuario no existe.');
  if (actual.rol === 'administrador' && req.usuario.rolCodigo !== 'administrador') throw new ErrorApp(403, 'Solo un administrador puede restablecer esa clave.');
  // Quien no es administrador no puede restablecer la clave de una cuenta con permisos que él no tiene (así no se queda con ellos).
  if (req.usuario.rolCodigo !== 'administrador' && id !== req.usuario.id && actual.permisos.some((p) => !req.usuario.permisos.includes(p))) throw new ErrorApp(403, 'No puedes restablecer la clave de una cuenta con más permisos que los tuyos.');
  const clave = definida ? req.body.clave : auth.claveTemporal();
  await db.query('UPDATE usuarios SET clave_hash = $2, debe_cambiar_clave = $3 WHERE id = $1', [id, await auth.hashear(clave), definida ? req.body.cambiarAlIngresar === true : true]);
  // Las sesiones abiertas de esa cuenta se cierran para que entre con la clave nueva.
  await db.query(`DELETE FROM sesiones WHERE (sess->>'uid')::int = $1 AND $1 <> $2`, [id, req.usuario.id]);
  res.json(definida ? { definida: true } : { claveTemporal: clave });
}));

/**
 * Lista de coordinadores que se elige al registrar una novedad (no requiere cuenta de usuario).
 * POST /api/coordinadores — Agrega un nombre a la lista libre de coordinadores. 400 si ya existe. Respuesta 201: { id }.
 */
router.post('/api/coordinadores', asyncH(async (req, res) => {
  const nombre = V.nombrePersona((req.body || {}).nombre, 'El nombre del coordinador');
  try {
    const { rows } = await db.query('INSERT INTO coordinadores (nombre, sede_id) VALUES ($1, $2) RETURNING id', [nombre, req.usuario.sedeId]);
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    throw err.code === '23505' ? bad('Ese coordinador ya está en la lista.') : err;
  }
}));
/** PUT /api/coordinadores/:id — Activa/desactiva un coordinador de la lista (cuerpo: { activo: boolean }). Los inactivos no se ofrecen al registrar. */
router.put('/api/coordinadores/:id', asyncH(async (req, res) => {
  if (typeof (req.body || {}).activo !== 'boolean') throw bad('Indica si el coordinador queda activo o inactivo.');
  const id = idUrl(req);
  if (id > 32767) throw new ErrorApp(404, 'El coordinador no existe.'); // el id es smallint: un número mayor no existe (y evita un error 500 de la base)
  const { rowCount } = await db.query('UPDATE coordinadores SET activo = $2 WHERE id = $1 AND sede_id = $3', [id, req.body.activo, req.usuario.sedeId]);
  if (!rowCount) throw new ErrorApp(404, 'El coordinador no existe.');
  res.json({ ok: true });
}));

module.exports = router;
