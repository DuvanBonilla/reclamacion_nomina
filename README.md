# Novedades de nómina

Aplicación para registrar, aprobar (Costos y luego Nómina) y consultar novedades de trabajadores.
Node 22 o superior, Express 5, EJS, Tailwind 4 y PostgreSQL.

## Puesta en marcha

1. Crea una base de datos vacía en PostgreSQL (por ejemplo `nomina_reclamo`) y un usuario con permisos sobre ella.
2. Copia `.env.example` como `.env` y completa los datos de la base. Genera `SESSION_SECRET` con:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
3. Instala y prepara:
   ```
   npm install
   npm run migrate        # crea las tablas
   npm run css:build      # compila los estilos
   npm run crear-admin    # crea el primer administrador (te muestra una clave temporal)
   npm start
   ```
4. Abre http://localhost:3000, ingresa con el administrador y cambia la clave temporal.
5. Desde **Usuarios** crea al resto de personas. Cada cuenta nueva recibe una clave temporal que se muestra una sola vez.

## Cargoplanner

Con `CARGOPLANNER_URL` vacío se usan servicios y trabajadores de ejemplo. Cuando tengas los endpoints, completa
`CARGOPLANNER_URL`, `CARGOPLANNER_TOKEN`, las rutas y los nombres de los campos en `.env`.

## Adjuntos y respaldos

Los adjuntos (PDF y .xlsx, máximo 1 MB) se guardan en `UPLOADS_DIR` (por defecto `./uploads`). Respáldala junto con la base de datos.

## Si publicas con HTTPS

Pon `COOKIE_SEGURA=true`. Si hay un proxy delante (nginx, IIS), debe enviar `X-Forwarded-Proto`.
