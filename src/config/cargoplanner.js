/**
 * @fileoverview Configuración de la integración con Cargoplanner: rutas, nombres de campos, sedes y caché.
 * No son secretos y solo cambian si cambia la integración, así que viven en el código (con control de versiones) y no en `.env`.
 * El `.env` solo guarda lo propio de cada instalación: CARGOPLANNER_URL, CARGOPLANNER_USUARIO, CARGOPLANNER_CLAVE y CARGOPLANNER_TOKEN.
 */
module.exports = {
  /** Número de sede (id_site) de Cargoplanner para cada sede del aplicativo, según el nombre de la sede sin tildes ni mayúsculas. */
  sedes: { 'santa marta': 1, uraba: 2 },
  /** Ruta (relativa a CARGOPLANNER_URL) de la lista de servicios (tareas con sus subtareas). */
  rutaServicios: '/task',
  /** Ruta de la lista global de trabajadores (arreglo plano con todas las sedes). Vacía = todavía sin conectar: la lista sale vacía sin consultar nada. */
  rutaTrabajadores: '/worker',
  /** Nombre del campo en la respuesta de la API para cada dato que usamos. */
  campos: {
    servicioCodigo: 'code',
    servicioNombre: 'name',
    tareaNombre: 'name', // la tarea que agrupa los servicios (subtareas) en la lista del buscador
    trabajadorCodigo: 'payroll_code',
    trabajadorNombre: 'name',
    trabajadorDNI: 'dni',       // cédula: solo para buscar al trabajador
    trabajadorSede: 'id_site',   // sede del trabajador: solo se ofrecen los de la sede del usuario
    trabajadorEstado: 'status',
  },
  /** Estados de un trabajador que se ofrecen en el buscador (los demás no salen; los de `estadosRetirado` solo en el caso descrito abajo). */
  estadosTrabajador: ['AVALIABLE', 'ASSIGNED'],
  /** Estados que se tratan como «retirado»: solo se ofrecen a quien puede registrar novedades, con la casilla marcada. */
  estadosRetirado: ['DEACTIVATED', 'DISABLE'],
  /** Minutos que se guardan en memoria las listas antes de volver a consultar la API. */
  minutosCache: 3,
};
