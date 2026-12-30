/**
 * @fileoverview Contenido de la guía de usuario (vista Ayuda). Es texto fijo escrito por el equipo (no viene del usuario),
 * por eso se inserta como HTML. Para cambiar la guía basta con editar este archivo; no hay lógica aquí.
 */
const REGISTRO = ['registrar_cambio', 'registrar_faltante', 'registrar_sobrante', 'registrar_cambio_valor', 'registrar_pagar_valor', 'registrar_servicios_pagar'];

/**
 * Secciones de la guía en el orden en que se muestran. Cada una: `id`, `titulo`, `icono` (nombre de icons.js), `ver` (opcional) y `html`.
 * `ver` = lista de permisos: la sección solo se muestra a quien tenga AL MENOS UNO (sin `ver`, la ven todos).
 * @type {Array<object>}
 */
const SECCIONES = [
  {
    id: 'primeros-pasos', titulo: 'Primeros pasos', icono: 'home',
    html: `
<p>El ingreso se realiza con el <strong>usuario</strong> y la <strong>clave</strong> que entrega el administrador. Para cambiarla o en caso de olvido, se solicita al administrador.</p>
<ul>
  <li><strong>Sede:</strong> el aplicativo opera con una sola sede a la vez (Santa Marta o Urabá). Solo se muestran las sedes que el administrador haya asignado; cuando hay más de una, se cambia desde el selector de la barra superior.</li>
  <li><strong>Inicio:</strong> presenta un resumen de la sede activa con indicadores, gráficas y los pendientes.</li>
  <li><strong>Notificaciones:</strong> la campana informa sobre las novedades que esperan aprobación o que fueron devueltas.</li>
  <li><strong>Seguridad:</strong> tras cinco intentos fallidos de ingreso, la cuenta se bloquea durante 15 minutos. En equipos compartidos, se recomienda cerrar la sesión con la opción «Salir».</li>
</ul>`,
  },
  {
    id: 'que-es-una-novedad', titulo: 'Qué es una novedad y cómo avanza', icono: 'file',
    html: `
<p>Una novedad es el registro de un ajuste de nómina. Consta de <strong>datos generales</strong> (fecha, semana, zona específica y coordinador) y de <strong>1 a 20 grupos</strong>. Cada grupo tiene su propio tipo, sus servicios, sus trabajadores, adjuntos opcionales y una observación opcional. En consecuencia, una misma novedad puede combinar tipos; por ejemplo, un cambio de personal y un saldo faltante.</p>
<p>Estados del flujo ordinario:</p>
<ol>
  <li><strong>Pendiente de Costos:</strong> novedad recién registrada, a la espera de revisión y aprobación por parte de Costos.</li>
  <li><strong>Pendiente de Nómina:</strong> Costos ya aprobó; corresponde la revisión y aprobación de Nómina.</li>
  <li><strong>Aprobada:</strong> el flujo ha concluido.</li>
</ol>
<p>Fuera del flujo ordinario existen dos estados: <strong>Devuelta</strong>, cuando se solicita una corrección (la novedad se edita y se reenvía), y <strong>Anulada</strong>. Una novedad solo puede editarse mientras esté pendiente de Costos o devuelta.</p>
<p>La aprobación se realiza por fila: puede aprobarse un trabajador, un grupo completo o la novedad entera. El estado de la novedad se determina a partir de lo aprobado.</p>`,
  },
  {
    id: 'registrar', titulo: 'Registrar una novedad', icono: 'plus', ver: REGISTRO,
    html: `
<ol>
  <li>En <strong>Novedades</strong>, seleccionar <strong>Registrar</strong>.</li>
  <li>Diligenciar los datos generales: fecha, zona específica y coordinador. Las zonas y los coordinadores corresponden a la sede activa.</li>
  <li>Agregar uno o más <strong>grupos</strong>. En cada uno se define el tipo, los servicios y los trabajadores (por nombre o por código).</li>
  <li>Para replicar un grupo similar, utilizar <strong>Copiar grupo</strong>: se copian los servicios y los trabajadores, pero no los valores.</li>
  <li>Cuando hay muchos trabajadores, <strong>Asignar a varios</strong> aplica la misma unidad, cantidad y valor a todos; la casilla «Solo a los que no tienen valor» conserva lo ya diligenciado.</li>
  <li>Adjuntar los soportes, si los hay, y guardar.</li>
</ol>
<p><strong>Reglas de registro:</strong></p>
<ul>
  <li>No existe un tope de trabajadores por grupo (el límite técnico es de 200 filas).</li>
  <li>Un trabajador puede repetirse en el mismo grupo cuando se asocia a servicios distintos; con el mismo servicio, no.</li>
  <li>Un grupo sin trabajadores solo se admite si incluye al menos un adjunto.</li>
  <li>Unidades de pago: Jornal, Hora, Caja o No aplica. Con «No aplica» no se registra cantidad. La cantidad admite hasta 4 decimales y el valor en pesos, hasta 2.</li>
  <li>Las novedades no se copian; los grupos, sí.</li>
</ul>
<p>Solo se muestran los tipos de novedad que el usuario tiene permiso de registrar.</p>
<p>Para casos particulares, quien puede registrar novedades ve bajo el buscador de trabajadores la casilla <strong>Incluir retirados</strong>; los retirados aparecen marcados como «Retirado».</p>`,
  },
  {
    id: 'tipos', titulo: 'Tipos de novedad', icono: 'swap',
    html: `
<dl class="ayuda-tipos">
  <dt>Cambio de personal</dt>
  <dd>Registra reemplazos y ajustes en el personal que trabajó en un servicio. Se diligencian dos listas independientes: el personal que <strong>sale</strong> y el que <strong>entra</strong>, las cuales no tienen que ser de igual cantidad. Cada trabajador se asocia a un servicio y puede llevar un comentario; este tipo no incluye unidad, cantidad ni valor. Cuando un trabajador sale de un servicio y entra a otro, se registra una vez en cada lista.</dd>
  <dt>Saldo faltante</dt>
  <dd>Corresponde a un valor que debe pagarse a un trabajador por no habérsele pagado o por haberse pagado de menos. Incluye servicio, unidad de pago, cantidad, valor (obligatorio y mayor que cero) y comentario opcional. Si el error se presentó en varias ocasiones, se registra al mismo trabajador una vez por cada servicio afectado.</dd>
  <dt>Saldo sobrante</dt>
  <dd>Es el caso opuesto al faltante: un valor que se pagó de más y debe descontarse al trabajador. Incluye los mismos campos, con valor obligatorio y mayor que cero.</dd>
  <dt>Cambiar valor</dt>
  <dd>Se utiliza cuando el valor registrado para un trabajador era diferente y debe sustituirse (por ejemplo, un jornal de $161.166 que debía ser de $128.059). Incluye servicio, unidad, cantidad y el nuevo valor. El valor es opcional, con el fin de registrar casos históricos que no lo contenían; si se deja vacío, la unidad no puede ser «No aplica».</dd>
</dl>`,
  },
  {
    id: 'adjuntos', titulo: 'Adjuntos', icono: 'paperclip',
    html: `
<ul>
  <li>Son opcionales, salvo en un grupo sin trabajadores, donde se requiere al menos uno.</li>
  <li>Solo se admiten archivos <strong>PDF</strong> o <strong>Excel (.xlsx)</strong>, de máximo <strong>1 MB</strong> cada uno y hasta 10 por novedad.</li>
  <li>El sistema verifica el contenido real del archivo; modificar la extensión de otro tipo de archivo no permite cargarlo.</li>
  <li>Cada adjunto pertenece a un grupo y puede abrirse desde el detalle de la novedad por quien tenga acceso a ella.</li>
</ul>`,
  },
  {
    id: 'aprobar', titulo: 'Aprobar, devolver, anular y reabrir', icono: 'shield', ver: ['aprobar_costos', 'aprobar_nomina', 'editar', 'eliminar', 'reabrir'],
    html: `
<p>Al abrir una novedad desde la lista se muestra su detalle y las acciones que el usuario tiene permitidas.</p>
<ul>
  <li><strong>Aprobar:</strong> aprueba un trabajador, un grupo o la novedad completa. Costos aprueba en primer lugar; Nómina solo puede aprobar lo que Costos ya aprobó.</li>
  <li><strong>Devolver:</strong> requiere una observación. Se conserva lo aprobado en las demás filas. Quien registró la novedad la corrige y la <strong>reenvía</strong>, con lo cual regresa a Costos.</li>
  <li><strong>Editar:</strong> solo es posible mientras la novedad esté pendiente de Costos o devuelta. Lo que no se modifica conserva su aprobación; no puede cambiarse lo que Nómina ya aprobó.</li>
  <li><strong>Anular:</strong> no es posible cuando existen filas aprobadas por Nómina.</li>
  <li><strong>Reabrir:</strong> reabre una novedad aprobada y elimina sus aprobaciones.</li>
</ul>
<p>Si dos personas editan la misma novedad de forma simultánea, a la segunda se le informa que la novedad cambió y debe recargarla antes de guardar.</p>`,
  },
  {
    id: 'buscar', titulo: 'Buscar, filtrar y periodo', icono: 'filter',
    html: `
<ul>
  <li>La búsqueda localiza por <strong>ID</strong> de la novedad, <strong>trabajador</strong>, <strong>código</strong> o <strong>nombre del servicio</strong>.</li>
  <li>Los filtros combinan estado, zona, coordinador, tipo, fechas y adjuntos, y pueden retirarse todos a la vez.</li>
  <li>El <strong>periodo</strong> (Este semestre, Este año o Todo) limita la información cargada para mantener la rapidez de la pantalla. Las novedades pendientes o devueltas siempre se muestran. Al buscar información antigua o seleccionar fechas fuera del periodo, el sistema carga lo que falta.</li>
  <li>La tabla ofrece dos vistas: <strong>Grupo</strong> (una fila por grupo) e <strong>Individual</strong> (una fila por trabajador).</li>
</ul>`,
  },
  {
    id: 'excel', titulo: 'Exportar a Excel', icono: 'sheet',
    html: `
<ul>
  <li>El archivo respeta los <strong>filtros activos</strong>: incluye exactamente lo que se visualiza en pantalla (hasta 100.000 novedades).</li>
  <li><strong>Individual:</strong> una fila por trabajador, con el estado de cada fila. Está disponible para todos los roles, excepto el administrador, que usa el grupal. El comentario corresponde siempre a la última columna.</li>
  <li><strong>Grupal:</strong> libro con las hojas <em>Datos</em> (una fila por grupo) y <em>RDT</em> (una fila por movimiento). Es de uso exclusivo del administrador.</li>
  <li>Las fechas se expresan en hora de Bogotá y solo se exportan las novedades de la sede activa.</li>
</ul>`,
  },
  {
    id: 'coordinadores', titulo: 'Coordinadores', icono: 'user', ver: ['gestionar_coordinadores'],
    html: `
<p>La vista <strong>Coordinadores</strong> contiene la lista de nombres que se seleccionan en el campo Coordinador al registrar una novedad. No requieren cuenta de usuario ni zona.</p>
<ul>
  <li>Cada sede mantiene su propia lista: se visualizan y agregan los coordinadores de la sede activa.</li>
  <li>El nombre admite únicamente letras y no puede repetirse dentro de la sede.</li>
  <li>Un coordinador no se elimina: se <strong>desactiva</strong>. Deja de aparecer al registrar novedades, pero conserva su historial.</li>
</ul>`,
  },
  {
    id: 'usuarios', titulo: 'Usuarios y permisos (Configuración)', icono: 'settings', ver: ['gestionar_usuarios'],
    html: `
<ul>
  <li><strong>Crear usuario:</strong> el administrador escribe la contraseña al crear la cuenta (mínimo 8 caracteres, con letras y números) y se la entrega a la persona. No se le pide cambiarla al ingresar.</li>
  <li><strong>Roles:</strong> Administrador (acceso total); Costos (registra, edita, anula, exporta y aprueba en primer lugar; gestiona coordinadores); Nómina (consulta, exporta y aprueba después de Costos; no registra); y Coordinador (reservado para uso futuro).</li>
  <li><strong>Permisos:</strong> el rol funciona como plantilla; los permisos de Registro y Gestión pueden ajustarse por usuario. Los de Aprobación y Administración los define el rol.</li>
  <li><strong>Sedes:</strong> solo el administrador define a qué sedes accede cada usuario; si no se asigna ninguna, la persona verá el mensaje «Sin sede asignada».</li>
  <li><strong>Cambiar la clave y desactivar:</strong> se realizan desde la lista de usuarios. Con el botón <em>Clave</em> el administrador escribe la contraseña nueva de la persona y se la entrega; no se le pide cambiarla al ingresar. El administrador no puede desactivarse a sí mismo ni retirarse el permiso de gestionar usuarios.</li>
  <li><strong>Cambio de contraseña:</strong> las personas no la cambian por su cuenta: la define el administrador. Al cambiarla se cierran las sesiones abiertas de esa cuenta.</li>
</ul>`,
  },
];

module.exports = { SECCIONES };
