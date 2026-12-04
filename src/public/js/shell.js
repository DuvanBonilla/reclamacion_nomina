/**
 * @fileoverview Barra superior: menús desplegables, avisos entre páginas y campana de notificaciones.
 * También maneja el submenú «Configuración» de la barra lateral y la animación de iconos al hacer clic.
 */
(function () {
  const H = window.Datos;
  /** Menús desplegables de la barra superior (.menu-wrap con un botón [data-menu]): al abrir uno se cierran los demás y se actualiza aria-expanded. */
  document.querySelectorAll('.menu-wrap').forEach((w) => {
    const b = w.querySelector('[data-menu]');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const abrir = !w.classList.contains('abierto');
      document.querySelectorAll('.menu-wrap.abierto').forEach((x) => { x.classList.remove('abierto'); x.querySelector('[data-menu]').setAttribute('aria-expanded', 'false'); });
      w.classList.toggle('abierto', abrir); b.setAttribute('aria-expanded', String(abrir));
    });
  });
  /** Cierra todos los menús abiertos. Se ejecuta al hacer clic fuera de un .menu y con la tecla Escape. */
  const cerrarMenus = () => document.querySelectorAll('.menu-wrap.abierto').forEach((x) => { x.classList.remove('abierto'); x.querySelector('[data-menu]').setAttribute('aria-expanded', 'false'); });
  document.addEventListener('click', (e) => { if (!e.target.closest('.menu')) cerrarMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarMenus(); });

  /** Animación de iconos al hacer clic o tocar: pone la clase .anima en el botón o enlace pulsado hasta que termina la animación (la define el CSS). */
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.sb-item, .sb-sub-item, .icon-btn, .btn, .btn-acc, .sb-logo');
    if (!el) return;
    el.classList.remove('anima'); void el.offsetWidth; el.classList.add('anima');
    setTimeout(() => el.classList.remove('anima'), 800);
  });

  /** Submenú «Configuración» de la barra lateral (Usuarios y Ayuda): el botón lo abre o cierra, la tuerca gira y se cierra con clic fuera o Escape. */
  const grupo = document.querySelector('.sb-grupo');
  if (grupo) {
    const btn = grupo.querySelector('.sb-grupo-btn');
    const poner = (abrir) => {
      if (grupo.classList.contains('abierto') === abrir) return;
      grupo.classList.toggle('abierto', abrir); btn.setAttribute('aria-expanded', String(abrir));
    };
    btn.addEventListener('click', (e) => { e.stopPropagation(); poner(!grupo.classList.contains('abierto')); });
    document.addEventListener('click', (e) => { if (!grupo.contains(e.target)) poner(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') poner(false); });
  }

  // Muestra una sola vez el aviso que otra página dejó en sessionStorage ('nomina_aviso') antes de redirigir (p. ej. «Novedad registrada»).
  try { const av = sessionStorage.getItem('nomina_aviso'); if (av) { sessionStorage.removeItem('nomina_aviso'); UI.aviso(av, 'ok', 3800); } } catch (_) { /* ignorado */ }
  if (!H) return;

  /**
   * Notificaciones según los permisos: lo que espera una acción de esa persona.
   *
   * Dibuja la campana de notificaciones con las novedades que esperan una acción de la persona:
   * pendiente_costos (si puede aprobar Costos), pendiente_nomina (si puede aprobar Nómina) y devuelta
   * (si puede editar, o si es coordinador de ese nombre). Muestra el contador (99+ como tope) y todas, de la más antigua a la más reciente.
   * Se vuelve a ejecutar cada vez que cambian los datos (Datos.alCambiar).
   */
  function pintarCampana() {
    const pendientes = H.novedades.filter((n) => {
      if (!H.visible(n) || n.estado === 'anulada') return false;
      // Por unidad: cuenta si hay algo que esta persona puede aprobar (aunque otras filas ya estén aprobadas).
      if (n.estado === 'pendiente_costos' || n.estado === 'pendiente_nomina') return H.unidadesDe(n).some((u) => H.etapaUnidad(n, u.x));
      if (n.estado === 'devuelta') return H.tiene('editar') || (!H.tiene('aprobar_costos') && !H.tiene('aprobar_nomina') && n.coordinador === H.D.usuario.nombre);
      return false;
    }).sort((a, b) => a.fechaRegistro.localeCompare(b.fechaRegistro));
    const cuenta = document.getElementById('campana-n');
    cuenta.hidden = !pendientes.length; cuenta.textContent = pendientes.length > 99 ? '99+' : pendientes.length;
    /** Texto de la segunda línea de cada notificación según estado y permiso. */
    const msg = (n) => (n.estado === 'devuelta' ? (H.tiene('editar') ? 'devuelta, pendiente de corregir' : 'devuelta para revisión') : `esperando tu aprobación${(() => { const k = H.unidadesDe(n).filter((u) => H.etapaUnidad(n, u.x)).length; return k ? ` (${k} por aprobar)` : ''; })()}`);
    document.getElementById('campana-lista').innerHTML = pendientes.length
      ? pendientes.map((n) => `<li><a href="${RUTA('/novedades')}?ver=${n.id}"><strong>Novedad #${n.id}</strong><span>${n.tipos.map((t) => H.TIPOS[t]).join(" + ")} · ${msg(n)}</span><small>${H.fmtFecha(n.fechaRegistro)}</small></a></li>`).join('')
      : '<li class="menu-vacio">No tienes notificaciones.</li>';
  }
  pintarCampana();
  H.alCambiar(pintarCampana);
})();
