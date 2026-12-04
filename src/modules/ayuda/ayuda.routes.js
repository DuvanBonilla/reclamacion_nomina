const fs = require('fs');
const path = require('path');
const { Router } = require('express');
const express = require('express');
const { requerirPermiso } = require('../../middlewares/auth');
const { vistaDatos } = require('../datosApp');
const { SECCIONES } = require('./guia');

/**
 * @fileoverview Rutas de Ayuda: GET /ayuda (guía de usuario, filtrada por permisos) y /ayuda/tecnica (documentación JSDoc
 * generada con `npm run docs`, solo para quien gestiona usuarios, es decir el administrador).
 */
const router = Router();

/** Carpeta donde `npm run docs` genera la documentación técnica. */
const DOCS = path.join(__dirname, '..', '..', '..', 'docs', 'api');

/** GET /ayuda — guía de usuario: cada persona ve solo las secciones que le corresponden según sus permisos. */
router.get('/ayuda', vistaDatos, (req, res) => {
  const permisos = req.usuario.permisos;
  res.render('ayuda/index', {
    titulo: 'Ayuda', subtitulo: '', activo: 'ayuda', scripts: ['ayuda.js'],
    secciones: SECCIONES.filter((s) => !s.ver || s.ver.some((p) => permisos.includes(p))),
    tecnica: permisos.includes('gestionar_usuarios') ? { lista: fs.existsSync(path.join(DOCS, 'index.html')) } : null,
  });
});

/** /ayuda/tecnica — sirve la documentación JSDoc ya generada. Sin generar, vuelve a la guía. Su CSP permite los scripts y estilos propios de JSDoc. */
router.use('/ayuda/tecnica', requerirPermiso('gestionar_usuarios'), (req, res, next) => {
  if (!fs.existsSync(path.join(DOCS, 'index.html'))) return res.redirect('/ayuda');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
  next();
}, express.static(DOCS));

module.exports = router;
