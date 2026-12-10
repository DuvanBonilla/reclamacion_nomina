# Novedades de nómina

Aplicación web para registrar, aprobar y consultar novedades de nómina. Cada novedad se aprueba en orden: primero Costos y luego Nómina. Los servicios y trabajadores se consultan, solo lectura, en Cargoplanner.
# build

## Tecnologías

- Node.js 22 o superior (probado con Node 24)
- Express 5, EJS y Tailwind CSS 4
- PostgreSQL con el driver `pg` (sin ORM); sesiones en la base de datos
- `bcryptjs`, `helmet`, `multer`, `exceljs`
- Pruebas con el ejecutor nativo `node --test`

## Requisitos

Node.js 22+ y PostgreSQL con una base de datos vacía y un usuario con permisos sobre ella.

## Instalación

1. Copia `.env.example` como `.env` y completa `DB_URL` y `SESSION_SECRET` (ver abajo).
2. Instala y prepara:
   ```
   npm install
   npm run migrate        # crea las tablas
   npm run css:build      # compila los estilos
   npm run crear-admin    # crea el primer administrador
   npm start
   ```
3. Abre http://localhost:3000 e ingresa con el administrador. `crear-admin` muestra una contraseña temporal una sola vez y el aplicativo pide cambiarla en el primer ingreso.
4. Los demás usuarios se crean en **Configuración > Usuarios**: el administrador escribe la contraseña y se la entrega a la persona.

`npm start` aplica solas las migraciones pendientes. `src/public/css/app.css` no está en git: sin `npm run css:build` la aplicación se ve sin estilos, y hay que volver a compilar cuando cambien los estilos.

## Variables de entorno

Plantilla `.env.example`:

```env
PORT=3000
NODE_ENV=development

# PostgreSQL (crea la base vacía antes con DBeaver o psql).
# Producción: una sola cadena de conexión.
DB_URL=postgresql://nomina_app:cambiar_esta_clave@localhost:5432/nomina_reclamo
# Alternativa (solo se usan si DB_URL está vacía o no existe):
#DB_HOST=localhost
#DB_PORT=5432
#DB_NAME=nomina_reclamo
#DB_USER=nomina_app
#DB_PASSWORD=cambiar_esta_clave

# Firma de las sesiones: una cadena larga y aleatoria (mínimo 32 caracteres).
# Genérala con: node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
SESSION_SECRET=
# Pon true cuando la app se sirva por HTTPS.
COOKIE_SEGURA=false

# Carpeta donde se guardan los adjuntos (por defecto ./uploads). Respáldala junto con la base de datos.
UPLOADS_DIR=

# API de Cargoplanner (solo lectura). Si CARGOPLANNER_URL queda vacío, las listas de servicios y trabajadores salen vacías.
# Para probar sin Cargoplanner: pon DATOS_PRUEBA=true (servicios y trabajadores inventados). Déjalo en false en producción.
DATOS_PRUEBA=false
# Dirección base de la API, hasta /api y sin / al final. Ej.: http://192.168.15.39:5173/api
CARGOPLANNER_URL=
# Usuario de servicio (solo lectura, no un SUPERADMIN). El aplicativo inicia sesión solo y renueva los tokens (duran 24 h; uno por sede).
CARGOPLANNER_USUARIO=
CARGOPLANNER_CLAVE=
# Token fijo: solo para una prueba rápida, caduca. Se ignora si hay usuario.
CARGOPLANNER_TOKEN=
# Rutas, campos, sedes y caché de la integración: ver src/config/cargoplanner.js (no van aquí).

# Pruebas automáticas (npm test las lee de este archivo; con el servidor encendido). Formato usuario:clave
TEST_BASE_URL=http://localhost:3000
TEST_COSTOS=usuario_costos:clave
TEST_NOMINA=usuario_nomina:clave
TEST_ADMIN=usuario_admin:clave
```

| Variable | Obligatoria | Descripción |
|---|---|---|
| `DB_URL` | Sí* | Cadena de conexión a PostgreSQL. Con `?sslmode=require` el aplicativo acepta certificados autofirmados. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Solo sin `DB_URL` | Alternativa a la cadena de conexión. |
| `SESSION_SECRET` | Sí | Cadena aleatoria de mínimo 32 caracteres. |
| `PORT` | No | Puerto del servidor (3000 por defecto). |
| `NODE_ENV` | No | `development` o `production`. |
| `BASE_PATH` | No | Subruta de publicación, por ejemplo `/reclamacion_nomina`. Vacío = raíz. No está en `.env.example`. |
| `COOKIE_SEGURA` | No | `true` cuando se sirve por HTTPS. |
| `UPLOADS_DIR` | No | Carpeta de adjuntos (`./uploads` por defecto). |
| `DATOS_PRUEBA` | No | `true` usa servicios y trabajadores inventados (solo desarrollo). |
| `CARGOPLANNER_URL`, `CARGOPLANNER_USUARIO`, `CARGOPLANNER_CLAVE` | No | API de Cargoplanner y usuario de servicio de solo lectura. |
| `CARGOPLANNER_TOKEN` | No | Token fijo para pruebas rápidas; se ignora si hay usuario. |
| `TEST_BASE_URL`, `TEST_COSTOS`, `TEST_NOMINA`, `TEST_ADMIN` | Solo pruebas de integración | Servidor y usuarios de prueba (`usuario:clave`). |

\* Obligatoria salvo que definas las cinco variables `DB_*`.

## Scripts

| Comando | Qué hace |
|---|---|
| `npm start` | Aplica las migraciones pendientes y arranca el servidor. |
| `npm run dev` | Arranca el servidor con recarga automática. |
| `npm run migrate` | Aplica las migraciones pendientes de `db/migrations`. |
| `npm run css:build` | Compila los estilos a `src/public/css/app.css`. |
| `npm run css:watch` | Recompila los estilos mientras se trabaja. |
| `npm run crear-admin` | Crea el primer administrador o restablece su clave. |
| `npm test` | Corre las pruebas. |
| `npm run docs` | Genera la documentación del código (JSDoc) en `docs/api`. |

## Estructura del proyecto

```
.
├── db/migrations/        Migraciones SQL numeradas (se aplican en orden)
├── docs/                 Descripción de la base de datos y JSDoc generado (docs/api)
├── docs-tema/            Plantilla de JSDoc
├── documentacion/        Informes y guía de pruebas manuales
├── scripts/              migrate.js y crear-admin.js
├── src/
│   ├── app.js            Configuración de Express: rutas, sesión y seguridad
│   ├── server.js         Punto de entrada: arranque y cierre ordenado
│   ├── config/           Entorno, base de datos, permisos y roles, Cargoplanner
│   ├── middlewares/      Sesión y permisos, manejo de errores
│   ├── modules/          Un módulo por área: novedades, exportar, usuarios, auth,
│   │                     adjuntos, cargoplanner, inicio y ayuda
│   ├── utils/            Validadores, errores e iconos
│   ├── views/            Plantillas EJS
│   └── public/           CSS, JS del navegador e imágenes
├── test/                 Pruebas automáticas
├── uploads/              Adjuntos subidos (no va a git)
├── .env.example          Plantilla de configuración
├── jsdoc.json            Configuración de la documentación del código
└── package.json
```

## Pruebas

`npm test` corre las pruebas de `test/`. Las que no necesitan servidor corren siempre. Las de integración necesitan el servidor encendido y las variables `TEST_*`; se omiten si faltan. Varias crean novedades de prueba: córrelas solo contra una base de desarrollo.

## Producción

- `NODE_ENV=production`, HTTPS delante de la app y `COOKIE_SEGURA=true` (el proxy debe enviar `X-Forwarded-Proto`).
- `DATOS_PRUEBA=false` y `SESSION_SECRET` propio.
- Un usuario de base de datos con permisos solo sobre esa base.
- Ejecutar `npm run css:build` en el servidor.
- Respaldar juntas la base de datos y `UPLOADS_DIR`.
- `GET /salud` responde `{"estado":"ok"}` si el servidor y la base funcionan.
