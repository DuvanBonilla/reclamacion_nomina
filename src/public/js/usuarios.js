/**
 * @fileoverview Pantalla de Configuración (usuarios): búsqueda, filtro por rol y alta o edición contra el servidor.
 */
(function () {
  const cuerpo = document.getElementById('tabla-usuarios');
  if (!cuerpo) return;
  const dlg = document.getElementById('modal-usuario'), form = document.getElementById('form-usuario');
  const buscar = document.getElementById('buscar-usuario'), rolSel = document.getElementById('filtro-rol');
  /** Fila <tr> del usuario que se edita; null cuando se está creando uno nuevo. */
  let editando = null;
  const H = window.Datos, D = H.D;
  /**
   * Plantillas de permisos por rol (las mismas que usa el servidor para sugerir al crear).
   * (ver comentario anterior) JSON embebido por el servidor: { 'Rol': ['permiso', ...] }.
   */
  const PLANTILLAS = JSON.parse(document.getElementById('plantillas-roles').textContent);
  /** Casillas de permisos del formulario. */
  const checks = () => [...form.querySelectorAll('input[name="permiso"]')];
  /** Marca solo las casillas cuyo valor está en `lista` (y desmarca el resto). */
  const marcarPermisos = (lista) => checks().forEach((c) => { c.checked = lista.includes(c.value); });
  /** Marca los permisos del rol elegido y ajusta la zona; no hace nada si no hay rol. */
  const aplicarPlantilla = () => { const pl = PLANTILLAS[form.elements.rol.value]; if (!pl) return; marcarPermisos(pl); sincronizarZona(); };
  /** Aprobación y Administración (casillas bloqueadas): siempre reflejan la plantilla del rol elegido. */
  const fijarPorRol = () => { const pl = PLANTILLAS[form.elements.rol.value] || []; checks().filter((c) => c.hasAttribute('data-fijo')).forEach((c) => { c.checked = pl.includes(c.value); }); };

  /** Minúsculas y sin tildes, para buscar sin distinguir acentos. */
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  /**
   * Filtra las filas de la tabla por texto (nombre, código o correo) y por rol; oculta las que no coinciden
   * y muestra «No hay usuarios con ese criterio.» si no queda ninguna.
   */
  function filtrar() {
    const q = norm(buscar.value), r = rolSel.value;
    let n = 0;
    cuerpo.querySelectorAll('tr').forEach((tr) => {
      const texto = norm(`${tr.dataset.nombre} ${tr.dataset.codigo} ${tr.dataset.correo}`);
      const ok = (!q || texto.includes(q)) && (!r || tr.dataset.rol === r);
      tr.hidden = !ok; if (ok) n++;
    });
    let vacio = cuerpo.querySelector('.fila-vacia');
    if (!n && !vacio) { vacio = document.createElement('tr'); vacio.className = 'fila-vacia'; vacio.innerHTML = '<td colspan="7">No hay usuarios con ese criterio.</td>'; cuerpo.appendChild(vacio); }
    if (vacio) vacio.hidden = n > 0;
  }
  buscar.addEventListener('input', filtrar); rolSel.addEventListener('change', filtrar);

  /** ¿Se está creando un coordinador marcado «sin acceso»? (solo figura en la lista, sin cuenta ni correo real). */
  const sinAcceso = () => necesitaZona() && !editando && form.elements.sinacceso.checked;
  /** Contenedor del selector de zona. */
  const zonaWrap = document.getElementById('usr-zona-wrap');
  /**
   * La zona solo aplica a coordinadores; los demás roles consultan todas las zonas.
   * La zona solo aplica al rol Coordinador.
   */
  const necesitaZona = () => form.elements.rol.value === 'Coordinador';
  /** Muestra u oculta zona y «sin acceso» según el rol (sin acceso solo al crear) y limpia la zona si no aplica. */
  function sincronizarZona() {
    const c = necesitaZona(); zonaWrap.hidden = !c; if (!c) form.elements.zona.value = '';
    document.getElementById('usr-sinacceso-wrap').hidden = !c || !!editando;
    sincronizarClave();
  }
  /** Los campos de contraseña solo se piden al crear una cuenta con acceso (no al editar ni a un coordinador «sin acceso»). */
  function sincronizarClave() {
    form.querySelectorAll('[data-solo-crear]').forEach((x) => { x.hidden = !!editando || sinAcceso(); });
  }
  form.elements.sinacceso.addEventListener('change', sincronizarClave);
  /**
   * Cambiar el rol carga su plantilla de permisos; después se puede ajustar uno por uno.
   * Cambiar el rol carga su plantilla de permisos y lo avisa; luego se puede ajustar uno por uno.
   */
  form.elements.rol.addEventListener('change', () => { aplicarPlantilla(); if (form.elements.rol.value) UI.aviso(`Se cargaron los permisos de ${form.elements.rol.value}.`, 'info', 2600); });
  /** Botón «restablecer según rol»: vuelve a cargar la plantilla del rol elegido. */
  document.getElementById('usr-plantilla').addEventListener('click', () => { if (!form.elements.rol.value) return UI.aviso('Elige primero el rol.', 'error'); aplicarPlantilla(); UI.aviso('Permisos restablecidos según el rol.', 'ok'); });

  /**
   * Abre el modal de usuario.
   * @param {?HTMLTableRowElement} tr Fila a editar, o null para crear. Al editar rellena el formulario desde los data-* de la fila.
   */
  function abrir(tr) {
    editando = tr || null;
    form.reset(); form.querySelectorAll('.has-error').forEach((x) => x.classList.remove('has-error'));
    document.getElementById('usr-titulo').textContent = tr ? 'Editar usuario' : 'Nuevo usuario';
    document.getElementById('usr-eyebrow').textContent = tr ? tr.dataset.codigo : 'Cuenta';
    if (tr) {
      form.elements.nombre.value = tr.dataset.nombre; form.elements.codigo.value = tr.dataset.codigo; form.elements.correo.value = tr.dataset.correo;
      form.elements.rol.value = tr.dataset.rol; form.elements.zona.value = ['Todas', ''].includes(tr.dataset.zona) ? '' : tr.dataset.zona;
      form.elements.activo.checked = tr.dataset.activo === 'true';
      marcarPermisos(tr.dataset.permisos.split(','));
    } else marcarPermisos([]);
    fijarPorRol();
    sincronizarZona(); UI.abrirModal(dlg);
  }
  document.getElementById('nuevo-usuario').addEventListener('click', () => abrir(null));

  /**
   * Llama a la API enviando JSON.
   * @param {string} url
   * @param {'POST'|'PUT'} metodo
   * @param {object} [cuerpo]
   * @returns {Promise<object>} Respuesta JSON (lanza Error con el mensaje del servidor si falla).
   */
  const enviar = H.enviarJSON, avisoYRecargar = H.avisoYRecargar;
  const modalClave = document.getElementById('modal-clave');
  /**
   * Muestra el modal con la contraseña temporal.
   * @param {string} nombre Usuario al que pertenece.
   * @param {string} clave Clave temporal (solo se ve esta vez).
   * @param {Function} despues Se ejecuta una vez al cerrar el modal.
   */
  function mostrarClave(nombre, clave, despues) {
    document.getElementById('clave-eyebrow').textContent = nombre;
    document.getElementById('clave-valor').textContent = clave;
    modalClave.addEventListener('close', despues, { once: true });
    UI.abrirModal(modalClave);
  }
  /** Copia la contraseña temporal al portapapeles (si el navegador no lo permite, pide copiarla a mano). */
  document.getElementById('clave-copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(document.getElementById('clave-valor').textContent); UI.aviso('Contraseña copiada.', 'ok', 2000); } catch (_) { UI.aviso('Selecciona el texto y cópialo manualmente.', 'info'); }
  });

  /** Modal donde el administrador escribe la contraseña de un usuario. `claveDe` es la fila <tr> a la que se le cambia. */
  const modalClaveNueva = document.getElementById('modal-clave-nueva'), formClaveNueva = document.getElementById('form-clave-nueva');
  let claveDe = null;
  /** Abre el modal limpio para la fila indicada. */
  function abrirClaveNueva(tr) {
    claveDe = tr;
    formClaveNueva.reset();
    formClaveNueva.querySelectorAll('.has-error').forEach((e) => e.classList.remove('has-error'));
    document.getElementById('clave-nueva-eyebrow').textContent = tr.dataset.nombre;
    UI.abrirModal(modalClaveNueva);
    formClaveNueva.elements.clave.focus();
  }
  /** Guarda la contraseña: valida igual que el servidor (8-72, letras y números, sin espacios) y que la confirmación coincida. */
  formClaveNueva.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const clave = formClaveNueva.elements.clave.value, confirmar = formClaveNueva.elements.confirmar.value;
    const malaClave = clave.length < 8 || clave.length > 72 || !/[A-Za-z]/.test(clave) || !/[0-9]/.test(clave) || /\s/.test(clave);
    formClaveNueva.querySelector('[data-campo="clave"]').classList.toggle('has-error', malaClave);
    formClaveNueva.querySelector('[data-campo="confirmar"]').classList.toggle('has-error', !malaClave && clave !== confirmar);
    if (malaClave) return UI.aviso('La contraseña debe tener de 8 a 72 caracteres, con letras y números, sin espacios.', 'error', 4500);
    if (clave !== confirmar) return UI.aviso('La confirmación no coincide con la contraseña.', 'error');
    const boton = modalClaveNueva.querySelector('[type="submit"]');
    boton.disabled = true;
    try {
      await enviar(`/api/usuarios/${claveDe.dataset.id}/clave`, 'POST', { clave, cambiarAlIngresar: formClaveNueva.elements.cambiar.checked });
      UI.cerrarModal(modalClaveNueva);
      UI.aviso(`Contraseña de ${claveDe.dataset.nombre} actualizada.`, 'ok', 3500);
    } catch (err) { UI.aviso(err.message, 'error', 4500); } finally { boton.disabled = false; }
  });

  /** Datos de una fila de usuario (data-*) en el formato que espera PUT /api/usuarios/:id. */
  const datosFila = (tr) => ({ nombre: tr.dataset.nombre, codigo: tr.dataset.codigo, correo: tr.dataset.correo, rol: tr.dataset.rol, zona: tr.dataset.zona, permisos: tr.dataset.permisos ? tr.dataset.permisos.split(',') : [] });
  /** Acciones de cada fila: editar, cambiar la contraseña (modal) y activar/desactivar la cuenta. */
  cuerpo.addEventListener('click', async (ev) => {
    const tr = ev.target.closest('tr[data-id]'); if (!tr) return;
    try {
      if (ev.target.closest('[data-editar]')) abrir(tr);
      else if (ev.target.closest('[data-clave]')) {
        abrirClaveNueva(tr);
      } else if (ev.target.closest('[data-alternar]')) {
        const activo = tr.dataset.activo !== 'true';
        await enviar(`/api/usuarios/${tr.dataset.id}`, 'PUT', { ...datosFila(tr), zona: tr.dataset.zona, activo });
        avisoYRecargar(activo ? 'Cuenta activada.' : 'Cuenta desactivada.');
      }
    } catch (err) { UI.aviso(err.message, 'error', 4500); }
  });

  // Guardar usuario: valida nombre, usuario, correo y rol en el cliente (el servidor vuelve a validar y revisa el nombre repetido),
    /** y crea (POST, con la contraseña que escribe el administrador) o edita (PUT). */
  /** ¿Este formulario pide contraseña? Sí al crear una cuenta con acceso. */
  const pideClave = () => !editando && !sinAcceso();
  /** Misma regla del servidor: 8 a 72 caracteres, con letras y números, sin espacios. */
  const claveMala = (c) => c.length < 8 || c.length > 72 || !/[A-Za-z]/.test(c) || !/[0-9]/.test(c) || /\s/.test(c);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = (n) => form.elements[n].value.trim(), marca = (n, malo) => { if (malo) form.querySelector(`[data-campo="${n}"]`).classList.add('has-error'); return !malo; };
    const ok = [marca('nombre', !/^[\p{L}][\p{L}\p{M}.'’ -]{2,119}$/u.test(v('nombre').replace(/\s+/g, ' '))), marca('codigo', !/^[A-Za-z0-9._-]{3,40}$/.test(v('codigo'))), marca('correo', !sinAcceso() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('correo'))), marca('rol', !v('rol')), marca('zona', necesitaZona() && !v('zona')), marca('clave', pideClave() && claveMala(form.elements.clave.value)), marca('confirmar', pideClave() && !claveMala(form.elements.clave.value) && form.elements.clave.value !== form.elements.confirmar.value)].every(Boolean);
    if (!ok) return UI.aviso('Revisa los campos marcados.', 'error');
    const datos = { nombre: v('nombre'), codigo: v('codigo'), correo: v('correo') || (sinAcceso() ? `${v('codigo').toLowerCase()}@sin-acceso.local` : ''), rol: v('rol'), zona: necesitaZona() ? v('zona') : '', activo: form.elements.activo.checked, permisos: checks().filter((c) => c.checked).map((c) => c.value), sinAcceso: necesitaZona() && form.elements.sinacceso.checked, clave: pideClave() ? form.elements.clave.value : undefined };
    const boton = form.closest('.modal-panel').querySelector('[type="submit"]');
    boton.disabled = true;
    try {
      if (editando) {
        await enviar(`/api/usuarios/${editando.dataset.id}`, 'PUT', datos);
        UI.cerrarModal(dlg); avisoYRecargar('Usuario actualizado.');
      } else {
        await enviar('/api/usuarios', 'POST', datos);
        UI.cerrarModal(dlg);
        avisoYRecargar(datos.sinAcceso ? 'Coordinador agregado a la lista.' : 'Usuario creado.');
      }
    } catch (err) { UI.aviso(err.message, 'error', 4500); } finally { boton.disabled = false; }
  });
})();
