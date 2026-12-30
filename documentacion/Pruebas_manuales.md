# Pruebas manuales del aplicativo de novedades

Hazlas en tu base de datos de **prueba**. Antes de empezar: `npm run css:build`, `npm start` y Ctrl+F5 en el navegador.

Necesitas 3 usuarios (puedes usar 3 navegadores o ventanas de incógnito): **Administrador**, **Costos** y **Nómina**.
Marca cada prueba con ✅ o ❌ y anota qué pasó si falla.

---

## 1. Registrar una novedad
1. Entra como **Costos** > Novedades > Registrar novedad.
2. Llena fecha, zona, coordinador. En el Grupo 1 elige **Pagar valor**, agrega 2 servicios y 3 trabajadores con valor.
3. Guarda.

Esperado: aparece en la lista como **Pendiente Costos**, con un ID nuevo. En el detalle ves los 3 trabajadores.

- [ ] Sin trabajadores y sin adjunto no deja guardar (grupo vacío exige adjunto).
- [ ] Un valor de 0 o negativo no se acepta (salvo en "Cambiar valor", que admite vacío).
- [ ] Un adjunto que no sea PDF/Excel o pese más de 1 MB se rechaza.

## 2. Formulario: ayudas de captura
- [ ] **Asignar a los N trabajadores:** pon un valor y pulsa "Aplicar a todos"; todos quedan con ese valor.
- [ ] Agrega un trabajador nuevo (sin valor), marca **"Solo a los que no tienen valor"**, aplica otro valor: solo el nuevo cambia.
- [ ] **Asignar a estos servicios** se abre y se cierra al hacer clic en su título; muestra cuántos marcaste.
- [ ] El buscador de trabajadores queda fijo en la barra verde y no tapa la lista de servicios.
- [ ] Al hacer scroll, la barra superior (header) queda siempre por encima de todo.
- [ ] **Copiar grupo** copia servicios y trabajadores, pero no los valores.

## 3. Aprobación por fila (Costos y Nómina)
Usa la novedad de la prueba 1.
1. Como **Costos**, vista **Individual**: aprueba solo la fila 1 con su botón.
2. Como **Nómina**: aprueba esa misma fila (aunque la novedad siga en Pendiente Costos).
3. Como **Costos**: aprueba el grupo completo (botón del grupo).
4. Como **Nómina**: aprueba lo que falta.

Esperado:
- [ ] Nómina **no puede** aprobar filas que Costos aún no aprobó.
- [ ] Las barras "Costos 1/3 · Nómina 1/3" suben conforme aprobas.
- [ ] La novedad pasa a **Pendiente Nómina** cuando Costos termina todo, y a **Aprobada** cuando Nómina termina todo.
- [ ] En Individual, cada fila muestra "Costos aprobado / Nómina pendiente", etc.
- [ ] Al pulsar **Ver** en una fila, el resumen muestra solo ese movimiento y sus botones grandes (Aprobar/Devolver) actúan solo sobre él.

## 4. Devolver
1. Crea otra novedad con 3 filas. Costos aprueba todo. Como **Nómina**, aprueba la fila 1.
2. Como **Nómina**, devuelve la fila 2 **sin escribir motivo**.

Esperado:
- [ ] Sin motivo, no deja devolver.
- [ ] Con motivo, la novedad pasa a **Devuelta** y muestra el motivo.
- [ ] La fila 1 conserva sus aprobaciones; la fila 2 pierde las suyas.
- [ ] Como **Costos** o Administrador: edita la fila devuelta y pulsa **Corregir y reenviar**. La novedad vuelve a Pendiente Costos y lo aprobado se conserva.

## 5. Editar
- [ ] Edita una novedad Pendiente Costos o Devuelta; las filas que no cambiaste conservan sus aprobaciones.
- [ ] Intenta cambiar el valor de una fila **ya aprobada por Nómina**: el sistema lo rechaza.
- [ ] Si la abres en dos pestañas y guardas en ambas, la segunda avisa que la novedad cambió (versión).
- [ ] Una novedad Aprobada no se puede editar.

## 6. Anular y reabrir
- [ ] **Anular** pide motivo y la novedad sale de los indicadores y del Excel.
- [ ] **No aparece** Anular (ni en el menú ⋮ ni en el detalle) si alguna fila ya fue aprobada por Nómina.
- [ ] Como Administrador, **Reabrir** una Aprobada: vuelve a Pendiente Costos y se borran todas las aprobaciones.

## 7. Vistas y filtros
- [ ] Cambiar entre **Grupo** e **Individual** anima solo las tarjetas y la tabla; los filtros no se mueven.
- [ ] En **Individual**, las tarjetas cuentan **filas**; en **Grupo**, novedades.
- [ ] En Individual, pulsa "Pendientes de Nómina": solo salen filas aprobadas por Costos y no por Nómina.
- [ ] La tarjeta dice **Aprobadas** (no "Completadas"), también en Inicio y en las gráficas.
- [ ] El buscador encuentra por ID, trabajador, código de servicio y nombre de servicio (con y sin tildes).
- [ ] Rango de fechas y Semana se enlazan entre sí.

## 8. Campana de notificaciones
- [ ] Como **Costos**: lista las novedades con filas por aprobar, con "(N por aprobar)", y las devueltas.
- [ ] Como **Nómina**: aparecen las novedades con filas ya aprobadas por Costos.
- [ ] Al aprobar todo lo tuyo, la novedad sale de tu campana.
- [ ] Muestra máximo 6 novedades (con scroll) y el contador llega a "9+".
- [ ] Al hacer clic en una, abre su detalle.

## 9. Exportar a Excel
1. En **Grupo**, filtra por un tipo y pulsa **Exportar excel grupal**.
2. En **Individual**, filtra por estado "Pendientes de Nómina" y pulsa **Exportar excel individual**.

Esperado:
- [ ] El archivo se descarga (lo genera el servidor). Excel Datos tiene una fila por grupo; RDT, una por movimiento.
- [ ] Solo salen los registros que coinciden con los filtros, no solo la página visible.
- [ ] El Excel por trabajador trae **solo las filas** con ese estado, y la columna "Estado" muestra el de cada fila.
- [ ] Las novedades anuladas solo salen si filtras por estado Anulada.

## 10. Permisos y roles
- [ ] **Nómina** no puede registrar, editar ni eliminar; sí aprobar Nómina y exportar.
- [ ] **Costos** registra, edita, elimina, aprueba Costos y gestiona **Coordinadores**; no ve Configuración.
- [ ] Un usuario nuevo con rol **Coordinador** trae marcados los 6 permisos de registrar y ninguno de editar, anular o reabrir.
- [ ] Solo el **Administrador** ve **Configuración** (usuarios, permisos, restablecer claves).
- [ ] Costos y Nómina ven las mismas vistas (Grupo / Individual) en Novedades.
- [ ] En Configuración, los permisos de Aprobación y Administración no se muestran ni se editan; se asignan por rol.
- [ ] Un usuario sin permiso que abre una dirección protegida ve "Acceso restringido".
- [ ] Un usuario sin ningún permiso de registrar recibe `trabajadoresRetirados: []` en `#datos-app`; la casilla solo aparece si hay retirados.
- [ ] Con algún permiso de registrar, la casilla **Incluir retirados** sale apagada; al marcarla aparecen los retirados con la marca «Retirado» en la lista y en la fila. En «Cambio de personal» las dos casillas se sincronizan.
- [ ] En celular, revisar la altura del encabezado del panel y el contraste del texto de la casilla.

## 11. Sesión y seguridad básica
- [ ] Iniciar y cerrar sesión funciona; tras cerrar, el botón "atrás" no muestra datos.
- [ ] Un usuario nuevo debe cambiar su clave en el primer ingreso.
- [ ] Con 5 claves incorrectas seguidas, el sistema bloquea el ingreso 15 minutos ("Demasiados intentos").

## 12. Sedes (Santa Marta y Urabá)
- [ ] Todos los usuarios, incluido el Administrador, entran a **Santa Marta**; el botón de sede de la barra superior (junto al de usuario) muestra la sede activa.
- [ ] Con ese botón cambias a Urabá (y de vuelta) sin cerrar sesión, y la página se recarga con los datos de esa sede.
- [ ] Inicio, Novedades, Coordinadores, la campana y el Excel muestran solo la sede activa.
- [ ] En el formulario solo salen las zonas específicas de la sede activa, y los coordinadores son los de esa sede.
- [ ] Un coordinador creado en una sede no aparece en la otra (el mismo nombre se puede repetir en las dos).
- [ ] Una novedad de Urabá no se abre ni se aprueba estando en Santa Marta (da "La novedad no existe").
- [ ] En Configuración, al crear o editar un usuario, la sección **Sedes** permite darle acceso a Santa Marta, a Urabá o a ambas. El Administrador siempre tiene las dos.
- [ ] Un usuario con una sola sede ve su sede como etiqueta (sin menú) y no puede cambiar de sede; con las dos, el botón de sede abre el menú.
- [ ] Un usuario sin ninguna sede ve "Sin sede asignada" y solo puede cerrar sesión.

---

### Pruebas automáticas (opcional)
`npm test` corre las pruebas unitarias. Con el servidor encendido y las variables `TEST_BASE_URL`, `TEST_COSTOS`, `TEST_NOMINA` y `TEST_ADMIN` (formato `usuario:clave`) corre también las 9 de aprobación y exportación.
