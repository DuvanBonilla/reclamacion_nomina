# Auditoría para mejora continua (2026-12-03)

Revisión **solo de lectura** del código en `D:\Nomina_reclamo`. No se modificó nada. Se leyó todo el servidor (`src/modules`, `src/config`, `src/middlewares`, `src/utils`), las 23 migraciones, `scripts/`, `test/` y el JS del navegador de Novedades, Detalle y Formulario. Para no repetir, se cruzó con las revisiones anteriores (estructural 2026-11-20, seguridad 2026-11-30, exportar Excel, interfaz y accesibilidad). Quedan fuera, a propósito, lo que ya rechazaste: respaldos automáticos, el rediseño «Corporativo sobrio», el Excel por tandas (I5), la cédula y la navegación por teclado.

Todas las propuestas son **arreglos locales o capas añadidas**: ninguna reescribe la lógica actual.

## Estado base verificado hoy

| Comprobación | Resultado |
|---|---|
| `npm test` | Código 0. **41 pruebas: 23 pasan, 0 fallan, 18 omitidas.** Las 18 omitidas son todas las de integración (aprobaciones, editar, anular, Excel, sedes, adjuntos…), porque el `.env` ya no tiene `TEST_BASE_URL`, `TEST_COSTOS`, `TEST_NOMINA` ni `TEST_ADMIN`. |
| `npm audit --omit=dev` | 0 vulnerabilidades. |
| Node | v24.22.1 (el proyecto pide ≥ 22). |
| Base de prueba | 103 novedades. |

**Veredicto:** el núcleo es sólido. Las transacciones bloquean la fila, el control de versión funciona, la visibilidad por sede y zona se aplica en SQL y el servidor no confía en el navegador. Los hallazgos nuevos están en **casos de borde del flujo de negocio** (editar con datos que ya no existen en Cargoplanner y qué aprobaciones se conservan al editar) y en que **las pruebas importantes no están corriendo**.

---

## Crítico

### C1. Una novedad no se puede corregir si alguno de sus trabajadores o servicios ya no está activo en Cargoplanner
- **Evidencia:** `novedades.service.js:285`. `editar` vuelve a validar todos los grupos con `normalizar`, que busca cada código en el catálogo **actual** de Cargoplanner (`:44` trabajador, `:61` servicio). El catálogo descarta a los trabajadores que no están en `AVALIABLE`/`ASSIGNED` (`config/cargoplanner.js`, `cargoplanner.service.js:188`) y los servicios `INACTIVE` (`:206-208`).
- **Qué pasa:** Nómina devuelve una novedad para corregir un valor. Mientras tanto, uno de sus trabajadores queda `DEACTIVATED` (retiro o rotación) o el servicio se inactiva. Al guardar, Costos recibe «El trabajador con código X no existe en Cargoplanner» y **no puede guardar ningún cambio**, ni siquiera en otra fila.
- **Por qué es crítico:** pasa en el flujo diario (los trabajadores rotan seguido). Si además Nómina ya aprobó alguna fila, la novedad tampoco se puede anular (`:542`), así que queda trabada: solo se puede reenviar sin corregir.
- **Propuesta (capa añadida, sin tocar las reglas):** al editar, aceptar los códigos de trabajador y de servicio que **ya estaban guardados en esa misma novedad** aunque no salgan en el catálogo, usando el nombre guardado. Las filas nuevas se siguen validando contra Cargoplanner como hoy. Son unas 15 líneas: `editar` lee los códigos y nombres que ya tenía la novedad y se los pasa a `normalizar` como respaldo opcional. Además, una prueba de integración que lo cubra.

---

## Importantes

### I1. Al editar se conservan aprobaciones aunque cambie lo que se aprobó
- **Evidencia:** `novedades.service.js:468-497` (`clavesUnidades` y `conservarAprobaciones`) y `:296-298` (UPDATE de la cabecera).
- **Qué pasa:**
  1. Un grupo **sin trabajadores** (solo adjunto) se identifica solo por número y tipo (`:476`). Si Costos lo aprobó y luego alguien **reemplaza el PDF** que lo respalda, la aprobación se conserva, también la de Nómina si existía.
  2. La fecha (y por tanto la **semana de pago**), la zona, el coordinador y la observación del grupo **no forman parte de la clave**. En una novedad devuelta con filas ya aprobadas por Nómina, Costos puede cambiar la fecha y esas filas siguen «aprobadas por Nómina» con la semana nueva.
- **Riesgo:** Nómina queda con una aprobación sobre algo distinto de lo que revisó. Es un tema de control, no de seguridad.
- **Propuesta (necesita tu decisión de negocio):**
  - (a) Para los grupos sin trabajadores, incluir en la clave los ids de sus adjuntos: si cambian, se pierde esa aprobación y se vuelve a revisar.
  - (b) Si hay filas aprobadas por Nómina, rechazar con 409 el cambio de fecha, zona o coordinador, igual que hoy se rechaza cambiar una fila pagada.
  Ambas se añaden dentro de `conservarAprobaciones` sin cambiar el resto.

### I2. Las pruebas de integración no se están ejecutando y `npm test` sale en verde
- **Evidencia:** `test/ayuda.js:9` omite las pruebas si falta alguna variable `TEST_*`. Hoy faltan en el `.env`, así que se omiten 18 de 41. Además, las pruebas usan por defecto los servicios `4463`/`4464` y los trabajadores `7001-7003` (`ayuda.js:15-16`), que solo existen con `DATOS_PRUEBA=true`. Ahora que Cargoplanner real está conectado, esos códigos ya no existen.
- **Riesgo:** cualquier cambio (incluidos los de esta auditoría) podría romper aprobar, editar o el Excel sin que nada avise.
- **Propuesta:** volver a poner `TEST_BASE_URL`, `TEST_COSTOS`, `TEST_NOMINA` y `TEST_ADMIN` en el `.env` de prueba, más `TEST_SERV_A`, `TEST_SERV_B` y `TEST_TRAB` con códigos reales de la sede de prueba. Agregar un script `npm run test:todo` que **falle** si faltan esas variables, para que el verde signifique algo. No se tocan las pruebas ni el aplicativo. Nunca correrlas contra la base de producción, porque crean novedades.

### I3. Al borrar un grupo se pierden las aprobaciones de los grupos siguientes
- **Evidencia:** las claves de `clavesUnidades` empiezan por el número de grupo (`:471`, `:473`, `:476`), y al guardar los grupos se renumeran por posición (`guardarGrupos`, `:112`).
- **Qué pasa:** una novedad tiene 3 grupos y Costos ya aprobó los grupos 2 y 3. Si se quita el grupo 1, los grupos 2 y 3 pasan a ser 1 y 2, y **pierden su aprobación sin aviso**. Si alguno tenía filas aprobadas por Nómina, la edición se rechaza con «Nómina ya aprobó a algún trabajador que intentas cambiar o quitar», que confunde porque no se tocó esa fila.
- **Propuesta:** cuando la clave con número no coincide, buscar una segunda vez la misma fila sin el número de grupo, solo si el resultado es único. No cambia el caso normal.

### I4. El historial atribuye una «Aprobación de Costos» a quien solo editó
- **Evidencia:** `editar` llama a `recalcular` (`:325`), y `recalcular` registra el evento `aprobada_costos` a nombre de quien editó (`:382`).
- **Qué pasa:** si al editar se quitan las únicas filas que faltaban por aprobar, la novedad pasa sola a «Pendiente Nómina» y el historial dice «Aprobada por Costos — <quien editó>», aunque nadie pulsó Aprobar.
- **Propuesta:** en ese caso, escribir en la observación del evento «Automático: al editar ya no quedaban filas pendientes de Costos». Es una línea y no cambia estados ni permisos.

### I5. Las migraciones cargan datos fijos que llegarán a la base de producción
- **Evidencia:** `002_lista_coordinadores.sql` inserta coordinadores como «Costos Logistica», «Nomina» y «Yordi Jimenez». `001` y `017` crean zonas y zonas específicas, y `019` crea 14 coordinadores con nombre propio.
- **Qué pasa:** la base real se crea con `npm run migrate`, así que todo eso entra en producción. Dijiste que no quieres llevar datos de prueba y que lo revisaríamos juntos.
- **Propuesta:** hacer esa revisión antes del despliegue. Las zonas y los coordinadores reales se quedan. Lo que no corresponda se desactiva con una migración nueva (`activo = false`), sin editar las migraciones ya aplicadas.

---

## Menores

| # | Hallazgo | Evidencia | Propuesta |
|---|---|---|---|
| M1 | **El formulario no avisa al salir sin guardar.** Si se cierra la pestaña o se da «atrás» se pierde todo lo digitado (pueden ser decenas de filas). | `formulario-pagina.js` no tiene `beforeunload` | Avisar solo si hubo cambios, y quitar el aviso al guardar (unas 5 líneas). |
| M2 | **Buscar por código de trabajador en pantalla depende del catálogo actual.** Un trabajador retirado no aparece al buscar su código, pero el Excel individual sí lo trae (busca por el código guardado). | `datos.js:153` y `:166` frente a `exportar.routes.js:24` | Usar también el `cod` guardado en cada fila (`d.cod`), que ya viaja al navegador. |
| M3 | **La base no impide repetir trabajador y servicio en un mismo grupo de saldos.** La regla está solo en el código, y el Excel identifica las aprobaciones con esa combinación. | `detalle_saldos` no tiene UNIQUE (la de cambio sí, migración 008) | Primero revisar con una consulta que no haya repetidos. Si no hay, agregar un índice único en una migración nueva. |
| M4 | **Aprobar por filas acepta máximo 500 a la vez**, pero una novedad puede tener hasta 4.000 (20 grupos × 200). | `novedades.service.js:432` | Subir el tope a 4.000 (el grupo o la novedad completa no tienen ese límite). |
| M5 | **Si Cargoplanner responde 200 con algo que no es JSON** (por ejemplo una página de un proxy), sale un error 500 genérico en vez del aviso «No se pudo consultar Cargoplanner». | `cargoplanner.service.js:63` | Envolver `res.json()` y convertir el fallo en el mismo error 502. |
| M6 | **Código sin uso** del registro de actividad que se revirtió y de una pantalla de sede que ya no se usa. | `src/utils/actividad.js`, `src/public/js/actividad.js`, `src/views/usuarios/actividad.ejs`, `src/views/auth/sede.ejs` (ninguno se carga) | Borrarlos a mano junto con `src/modules/mock/` (punto B2 de seguridad). |

## Para decidir (política, no son fallas)
- **Reabrir una novedad aprobada** borra todas las aprobaciones, incluidas las de filas ya pagadas (`novedades.service.js:546`), y después se pueden editar valores. Hoy solo lo puede hacer el Administrador y exige observación. Si prefieres, se puede conservar la aprobación de Nómina en las filas que no cambien.

---

## Pendientes de revisiones anteriores que siguen vigentes (verificado hoy en el código)

| Origen | Punto | Sigue igual en |
|---|---|---|
| Estructural M4 | Si el archivo de un adjunto desaparece mientras se descarga, el stream no maneja el error | `novedades.routes.js:142` |
| Estructural M11 | Si falla el `ROLLBACK`, se pierde el error original | `config/db.js:35` |
| Estructural M1 | `version` es opcional en el servidor | `novedades.service.js:343` |
| Estructural M3 | Un `coordinadorId` mayor de 32767 da error 500 al registrar (en Coordinadores ya se corrigió, al registrar no) | `novedades.service.js:159-163` |
| Estructural I7 | Logs sin ruta, usuario ni hora; los 409 y 403 no dejan rastro | `errorHandler.js` |
| Seguridad B3 | Multer acepta hasta 100 archivos por petición | `novedades.routes.js:18` |
| Seguridad B2 | La carpeta `src/modules/mock/` sigue existiendo | — |
| Seguridad A1, A2, M1 | HTTPS, rol propio de BD y `NODE_ENV=production` | Configuración del despliegue |

---

## Orden sugerido

1. **C1** (desbloquear la corrección de novedades) e **I2** (poner a correr las 18 pruebas antes de tocar nada más).
2. **I1** (decide (a) y/o (b)), **I3** e **I4**: los tres viven en el mismo bloque de `conservarAprobaciones`/`recalcular` y se prueban juntos.
3. Rápidos de bajo riesgo: **M1, M2, M4, M5**, y los vigentes **M4, M11 y M3** estructurales.
4. Antes del despliegue: **I5**, **M6** y la lista corta de seguridad.
5. **M3** (índice único) cuando confirmes que la consulta no encuentra repetidos.

Para cada punto aprobado: primero la prueba que reproduce el caso, después el arreglo y al final `npm test` con las 41 pruebas activas.
