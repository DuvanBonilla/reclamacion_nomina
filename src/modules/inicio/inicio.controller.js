/**
 * @fileoverview Controlador de Inicio: renderiza el resumen con indicadores, gráficas y pendientes.
 */

/** Muestra la página de Inicio (resumen y gráficas) con un saludo con el nombre de quien inició sesión; los datos los pinta el navegador con graficos.js e inicio.js. */
function mostrarInicio(req, res) {
  res.render('inicio/index', { titulo: 'Inicio', encabezado: `Hola, ${req.usuario.nombre}`, subtitulo: '', activo: 'inicio', scripts: ['detalle.js', 'graficos.js', 'inicio.js', 'graficos-movil.js'] });
}

module.exports = { mostrarInicio };
