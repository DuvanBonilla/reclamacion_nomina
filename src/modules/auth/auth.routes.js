const { Router } = require('express');
const db = require('../../config/db');
const svc = require('./auth.service');
const { requerirLogin } = require('../../middlewares/auth');
const { asyncH } = require('../../utils/errores');

/** @fileoverview Rutas públicas de autenticación: GET/POST /login, POST /salir y GET/POST /cambiar-clave. */
const router = Router();

/**
 * Pinta la página de ingreso; con `error` responde 401, sin error 200.
 * @param {express.Response} res
 * @param {string|null} error Mensaje a mostrar.
 * @param {string} [usuario] Usuario escrito, para no obligar a reescribirlo.
 */
const vistaLogin = (res, error, usuario = '') =>
  res.status(error ? 401 : 200).render('auth/login', { titulo: 'Ingresar', sinNav: true, error, usuarioIngresado: usuario, scripts: ['login.js'] });

/** GET /login: si ya hay sesión manda a Inicio; si no, muestra el formulario. */
router.get('/login', (req, res) => {
  if (req.usuario) return res.redirect('/');
  vistaLogin(res, null);
});

/**
 * POST /login: valida usuario y contraseña. Descarta entradas desproporcionadas, aplica el bloqueo por intentos (5 en 15 min
 * por IP+usuario), verifica la contraseña (siempre con costo de hash para no revelar si el usuario existe) y exige cuenta activa.
 * Si todo va bien regenera la sesión (evita fijación de sesión) y redirige a Inicio. El mensaje de error es el mismo para
 * usuario inexistente, clave errónea o cuenta inactiva.
 */
router.post('/login', asyncH(async (req, res, next) => {
  const usuario = String(req.body.usuario || '').trim();
  const clave = String(req.body.clave || '');
  // Entradas desproporcionadas se descartan antes de consultar la base o calcular el hash.
  if (usuario.length > 40 || clave.length > 200) return vistaLogin(res, 'Usuario o contraseña incorrectos.', usuario.slice(0, 40));
  const llave = `${req.ip}|${usuario.toLowerCase()}`;
  const espera = svc.bloqueado(llave);
  if (espera) return vistaLogin(res, `Demasiados intentos. Espera ${espera} minuto${espera === 1 ? '' : 's'} e intenta de nuevo.`, usuario);

  const { rows } = await db.query('SELECT id, clave_hash, activo, rol FROM usuarios WHERE lower(usuario) = lower($1)', [usuario]);
  const u = rows[0];
  const ok = await svc.verificar(clave, u && u.clave_hash);
  if (!u || !ok || !u.activo) {
    svc.fallo(llave);
    return vistaLogin(res, 'Usuario o contraseña incorrectos.', usuario);
  }
  svc.limpiar(llave);
  // Se renueva el identificador de sesión al ingresar para evitar fijación de sesión.
  // Los administradores arrancan en la sede Urabá (pueden cambiarla luego con el selector); si no existe, se usa la primera permitida.
  const sedeUraba = u.rol === 'administrador' ? (await db.query("SELECT id FROM sedes WHERE nombre = 'Urabá'")).rows[0] : null;
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.uid = u.id;
    if (sedeUraba) req.session.sedeId = sedeUraba.id;
    req.session.save(() => res.redirect('/'));
  });
}));

/** POST /salir: destruye la sesión en el servidor, borra la cookie y pide al navegador limpiar su caché de páginas. */
router.post('/salir', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('nomina.sid');
    res.setHeader('Clear-Site-Data', '"cache"'); // borra las páginas guardadas: «atrás» no muestra la sesión cerrada
    res.redirect('/login');
  });
});

/** Página a la que volver tras cambiar de sede: la desde la que se pidió el cambio (solo rutas internas), o Inicio. */
const volverA = (req) => { const v = String(req.body.volver || ''); return /^\/[A-Za-z0-9/_-]*$/.test(v) && !v.startsWith('//') ? v : '/'; };

/** POST /sede: cambia la sede activa (selector de la barra superior; cuerpo: sedeId, volver) y vuelve a la página de origen. 400 si no existe. */
router.post('/sede', requerirLogin, asyncH(async (req, res) => {
  const id = Number(req.body.sedeId);
  const sede = req.usuario.sedesPermitidas.find((s) => s.id === id);
  if (!sede) return res.status(403).send('No tienes acceso a esa sede.');
  req.session.sedeId = sede.id;
  req.session.save(() => res.redirect(volverA(req)));
}));

/**
 * GET /cambiar-clave: formulario solo para estrenar una clave temporal (cambio obligatorio). La persona ya no cambia su clave por su cuenta:
 * la define un administrador en Configuración > Usuarios, así que sin cambio pendiente se vuelve al inicio.
 */
router.get('/cambiar-clave', requerirLogin, (req, res) => {
  if (!req.usuario.debeCambiarClave) return res.redirect('/');
  res.render('auth/cambiar-clave', { titulo: 'Cambiar contraseña', sinNav: true, error: null, forzado: true });
});

/**
 * POST /cambiar-clave: exige la contraseña actual, que la nueva cumpla la regla (8-72, letras y números, sin espacios),
 * que coincida con su confirmación y que sea distinta de la actual. Al guardar quita la marca de «debe cambiar clave» y cierra las demás sesiones abiertas de esa cuenta.
 */
router.post('/cambiar-clave', requerirLogin, asyncH(async (req, res) => {
  if (!req.usuario.debeCambiarClave) return res.status(403).send('El cambio de contraseña lo realiza un administrador desde Configuración.');
  const { actual = '', nueva = '', confirmar = '' } = req.body;
  /**
   * Vuelve a mostrar el formulario de cambio de clave con un mensaje de error (400).
   * @param {string} error Texto que ve la persona.
   */
  const fallar = (error) => res.status(400).render('auth/cambiar-clave', { titulo: 'Cambiar contraseña', sinNav: true, error, forzado: req.usuario.debeCambiarClave });
  if ([actual, nueva, confirmar].some((c) => typeof c !== 'string' || c.length > 200)) return fallar('Datos inválidos.');
  const { rows } = await db.query('SELECT clave_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
  if (!(await svc.verificar(String(actual), rows[0].clave_hash))) return fallar('La contraseña actual no es correcta.');
  const problema = svc.validarClave(String(nueva));
  if (problema) return fallar(problema);
  if (nueva !== confirmar) return fallar('La confirmación no coincide con la nueva contraseña.');
  if (nueva === actual) return fallar('La nueva contraseña debe ser distinta de la actual.');
  await db.query('UPDATE usuarios SET clave_hash = $1, debe_cambiar_clave = false WHERE id = $2', [await svc.hashear(nueva), req.usuario.id]);
  // Seguridad: cualquier otra sesión abierta de esta cuenta (otro equipo, otro navegador) se cierra; solo queda la actual.
  await db.query(`DELETE FROM sesiones WHERE (sess->>'uid')::int = $1 AND sid <> $2`, [req.usuario.id, req.sessionID]);
  res.redirect('/');
}));

module.exports = router;
