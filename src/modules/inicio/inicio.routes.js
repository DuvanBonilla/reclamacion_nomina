const { Router } = require('express');
const controller = require('./inicio.controller');
const { vistaDatos } = require('../datosApp');

/** @fileoverview Rutas de Inicio: GET / (carga primero los datos comunes de la app con `vistaDatos`). */
const router = Router();
/** GET / — Página de Inicio (después de cargar los datos comunes de la aplicación). */
router.get('/', vistaDatos, controller.mostrarInicio);

module.exports = router;
