/**
 * @fileoverview Permisos y roles de la aplicación: catálogo de permisos asignables, plantillas por rol y permisos fijos que no se editan por usuario.
 */

/**
 * Catálogo de permisos de la aplicación y plantilla inicial de cada rol.
 * El permiso se asigna por usuario (tabla `usuario_permisos`); el rol solo sirve de plantilla al crear/editar un usuario.
 * Cada novedad se puede registrar según el permiso `registrar_<tipo>` del tipo de cada uno de sus grupos.
 * @typedef {{codigo: string, nombre: string, grupo: string}} Permiso  `grupo` es la sección donde se muestra en Usuarios.
 */
/**
 * Todos los permisos asignables. El orden es el de la pantalla de Usuarios.
 * @type {Permiso[]}
 */
const PERMISOS = [
  { codigo: 'registrar_cambio', nombre: 'Registrar cambio de personal', grupo: 'Registro' },
  { codigo: 'registrar_faltante', nombre: 'Registrar saldo faltante', grupo: 'Registro' },
  { codigo: 'registrar_sobrante', nombre: 'Registrar saldo sobrante', grupo: 'Registro' },
  { codigo: 'registrar_cambio_valor', nombre: 'Registrar cambio de valor', grupo: 'Registro' },
  { codigo: 'registrar_pagar_valor', nombre: 'Registrar pagar valor', grupo: 'Registro' },
  { codigo: 'registrar_servicios_pagar', nombre: 'Registrar servicios a pagar', grupo: 'Registro' },
  { codigo: 'aprobar_costos', nombre: 'Aprobar o devolver como Costos', grupo: 'Aprobación' },
  { codigo: 'aprobar_nomina', nombre: 'Aprobar o devolver como Nómina', grupo: 'Aprobación' },
  { codigo: 'editar', nombre: 'Editar novedades', grupo: 'Gestión' },
  { codigo: 'eliminar', nombre: 'Eliminar (anular) novedades', grupo: 'Gestión' },
  { codigo: 'reabrir', nombre: 'Reabrir novedades completadas', grupo: 'Gestión' },
  { codigo: 'exportar', nombre: 'Exportar a Excel', grupo: 'Gestión' },
  { codigo: 'gestionar_usuarios', nombre: 'Gestionar usuarios y permisos', grupo: 'Administración' },
  { codigo: 'gestionar_coordinadores', nombre: 'Gestionar la lista de coordinadores', grupo: 'Administración' },
  { codigo: 'sede_santa_marta', nombre: 'Acceso a la sede Santa Marta', grupo: 'Sedes' },
  { codigo: 'sede_uraba', nombre: 'Acceso a la sede Urabá', grupo: 'Sedes' },
];
/**
 * Solo los códigos de PERMISOS (p. ej. para dar «todos» al Administrador).
 * @type {string[]}
 */
const CODIGOS = PERMISOS.map((p) => p.codigo);
/**
 * Permisos de registrar cualquiera de los 6 tipos de novedad.
 * @type {string[]}
 */
const REGISTRO = ['registrar_cambio', 'registrar_faltante', 'registrar_sobrante', 'registrar_cambio_valor', 'registrar_pagar_valor', 'registrar_servicios_pagar'];

/**
 * Tipos de novedad que ya NO se ofrecen para registrar (ni como grupo nuevo en una novedad nueva ni al editar una existente).
 * Las novedades que ya los tienen se siguen viendo, exportando y editando. Para volver a ofrecerlos basta con vaciar esta lista.
 * @type {string[]}
 */
const TIPOS_SIN_OFRECER = ['pagar_valor', 'servicios_pagar'];
/**
 * PERMISOS sin los de registrar los tipos que no se ofrecen: es lo que se muestra en la pantalla de usuarios.
 * @type {Permiso[]}
 */
const PERMISOS_VISIBLES = PERMISOS.filter((p) => !TIPOS_SIN_OFRECER.some((t) => p.codigo === `registrar_${t}`));

/**
 * Roles y su plantilla de permisos. Clave = valor guardado en `usuarios.rol`; `nombre` es lo que se muestra.
 * - Administrador: todo. - Costos: registra, edita, anula, exporta y aprueba primero (no gestiona usuarios).
 * - Nómina: consulta, exporta y aprueba después de Costos (no registra ni gestiona usuarios). - Coordinador: registra los 6 tipos de novedad (no edita, anula ni reabre) y ve su zona.
 * @type {Record<string, {nombre: string, permisos: string[]}>}
 */
const ROLES = {
  administrador: { nombre: 'Administrador', permisos: CODIGOS },
  coordinador: { nombre: 'Coordinador', permisos: [...REGISTRO] },
  costos: { nombre: 'Costos', permisos: [...REGISTRO, 'aprobar_costos', 'editar', 'eliminar', 'exportar', 'gestionar_coordinadores'] },
  nomina: { nombre: 'Nómina', permisos: ['aprobar_nomina', 'exportar'] },
};

/**
 * Permisos de las secciones Aprobación y Administración: los define el rol y no se pueden editar por usuario.
 * @type {string[]}
 */
const FIJOS = PERMISOS.filter((p) => p.grupo === 'Aprobación' || p.grupo === 'Administración').map((p) => p.codigo);

/**
 * Permisos de acceso a cada sede (sección «Sedes»): solo el Administrador los asigna; el Administrador siempre tiene todos.
 * @type {string[]}
 */
const SEDE_PERMISOS = PERMISOS.filter((p) => p.grupo === 'Sedes').map((p) => p.codigo);

/**
 * Código del permiso de una sede según su nombre. Ej.: «Urabá» → «sede_uraba», «Santa Marta» → «sede_santa_marta».
 * @param {string} nombre Nombre de la sede.
 * @returns {string}
 */
const permisoDeSede = (nombre) => `sede_${String(nombre).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '_')}`;

module.exports = { PERMISOS, PERMISOS_VISIBLES, TIPOS_SIN_OFRECER, CODIGOS, ROLES, FIJOS, SEDE_PERMISOS, permisoDeSede };
