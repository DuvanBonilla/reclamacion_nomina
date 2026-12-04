/**
 * @fileoverview Utilidades de interfaz: modales, avisos y menú de cuenta.
 * También anima los selectores segmentados (`.vista-sel`) y pide confirmación antes de cerrar sesión.
 */

/**
 * Antepone la subruta de la aplicación (BASE_PATH, en `<html data-base>`) a una ruta absoluta del servidor.
 * Ej.: con BASE_PATH=/reclamacion_nomina, RUTA('/novedades') → '/reclamacion_nomina/novedades'. Sin subruta la deja igual.
 * @param {string} p Ruta que empieza con «/».
 * @returns {string}
 */
window.RUTA = (p) => (document.documentElement.dataset.base || '') + p;

(function () {
  /** ¿La persona pidió reducir animaciones? Si sí, los modales se cierran sin transición. */
  const reducido = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /**
   * Abre un <dialog> como modal (si ya está abierto no hace nada).
   * @param {HTMLDialogElement} dialog
   */
  function abrirModal(dialog) {
    if (!dialog.open) dialog.showModal();
  }

  /**
   * Cierra un <dialog> con una animación de salida de 150 ms (clase is-closing); sin animación si hay preferencia de movimiento reducido.
   * Ignora diálogos nulos, cerrados o ya cerrándose.
   * @param {?HTMLDialogElement} dialog
   */
  function cerrarModal(dialog) {
    if (!dialog || !dialog.open || dialog.classList.contains('is-closing')) return;
    if (reducido()) return dialog.close();
    dialog.classList.add('is-closing');
    setTimeout(() => { dialog.classList.remove('is-closing'); dialog.close(); }, 150);
  }

  document.addEventListener('click', (e) => {
    /** Cierre por clic: cualquier elemento [data-cerrar] cierra su diálogo y un clic en el fondo (backdrop) del dialog.modal también. */
    const cierre = e.target.closest('[data-cerrar]');
    if (cierre) return cerrarModal(cierre.closest('dialog'));
    if (e.target.matches && e.target.matches('dialog.modal')) cerrarModal(e.target);
  });
  document.addEventListener('cancel', (e) => {
    if (e.target.matches && e.target.matches('dialog.modal')) { e.preventDefault(); cerrarModal(e.target); }
  }, true);

  /** Icono del sprite que acompaña a cada tipo de aviso. */
  const iconos = { ok: 'check', error: 'alert', info: 'info' };
  /**
   * Muestra un aviso emergente (toast) en #toasts. Un aviso con el mismo texto reemplaza al anterior en vez de apilarse.
   * Se muestra en la capa superior del navegador (popover) para quedar por encima de cualquier modal abierto.
   * @param {string} texto Mensaje (se inserta como texto, no como HTML).
   * @param {'ok'|'error'|'info'} [tipo='ok'] Estilo e icono.
   * @param {number} [ms=3200] Tiempo visible antes de la animación de salida.
   */
  function aviso(texto, tipo = 'ok', ms = 3200) {
    const caja = document.getElementById('toasts');
    if (!caja) return;
    // Un aviso idéntico no se apila: reemplaza al anterior.
    caja.querySelectorAll('.toast').forEach((x) => { const sp = x.querySelector('span'); if (sp && sp.textContent === texto) x.remove(); });
    const t = document.createElement('div');
    t.className = `toast toast--${tipo}`;
    t.setAttribute('role', 'status');
    t.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${iconos[tipo] || 'info'}"/></svg><span></span>`;
    t.querySelector('span').textContent = texto;
    caja.appendChild(t);
    // Los avisos viven en la capa superior del navegador (popover) para verse por encima de un modal abierto.
    try { if (caja.showPopover) { if (caja.matches(':popover-open')) caja.hidePopover(); caja.showPopover(); } } catch (_) { /* sin soporte: queda como antes */ }
    setTimeout(() => { t.classList.add('saliendo'); setTimeout(() => t.remove(), 180); }, ms);
  }


  /**
   * Marca los campos con error y los limpia al editar.
   *
   * Activa o quita la clase 'has-error' (borde rojo) de un contenedor de campo.
   * @param {?Element} contenedor
   * @param {boolean} hayError
   */
  function marcarError(contenedor, hayError) {
    if (contenedor) contenedor.classList.toggle('has-error', !!hayError);
  }
  /** El error de un campo desaparece apenas la persona lo edita (eventos input y change). */
  document.addEventListener('input', (e) => {
    const c = e.target.closest('.has-error');
    if (c) c.classList.remove('has-error');
  });
  document.addEventListener('change', (e) => {
    const c = e.target.closest('.has-error');
    if (c) c.classList.remove('has-error');
  });

  /**
   * Confirmación con el estilo del aplicativo (reemplaza a window.confirm). Devuelve una promesa: true si se confirma, false si se cancela
   * (botón Cancelar, clic en el fondo o Esc). Crea su propio <dialog> la primera vez, así que sirve en cualquier pantalla.
   * @param {object} o {titulo (opcional), texto, ok (opcional), cancelar (opcional), tipo (opcional: 'peligro' o 'info')}.
   * @returns {Promise<boolean>}
   */
  function confirmar(o) {
    return new Promise((resolver) => {
      let dlg = document.getElementById('modal-conf-ui');
      if (!dlg) {
        dlg = document.createElement('dialog');
        dlg.className = 'modal'; dlg.id = 'modal-conf-ui'; dlg.setAttribute('aria-labelledby', 'conf-ui-titulo');
        dlg.innerHTML = '<div class="modal-panel modal-panel--sm"><div class="conf"><span class="conf-icono" data-ic></span><h2 id="conf-ui-titulo"></h2><p data-tx></p><div class="conf-acciones"><button class="btn btn-light" type="button" data-no>Cancelar</button><button class="btn" type="button" data-si></button></div></div></div>';
        document.body.appendChild(dlg);
      }
      const peligro = (o.tipo || 'peligro') === 'peligro';
      dlg.querySelector('[data-ic]').className = `conf-icono conf-icono--${peligro ? 'back' : 'wait'}`;
      dlg.querySelector('[data-ic]').innerHTML = `<svg class="icon"><use href="#i-${peligro ? 'ban' : 'shield'}"/></svg>`;
      dlg.querySelector('h2').textContent = o.titulo || (peligro ? 'Confirma esta acción' : 'Confirmar');
      dlg.querySelector('[data-tx]').textContent = o.texto;
      const si = dlg.querySelector('[data-si]'), no = dlg.querySelector('[data-no]');
      si.textContent = o.ok || 'Aceptar'; si.className = `btn ${peligro ? 'btn-danger' : 'btn-primary'}`; no.textContent = o.cancelar || 'Cancelar';
      let resultado = false;
      const fin = () => { dlg.removeEventListener('close', fin); si.onclick = null; no.onclick = null; resolver(resultado); };
      si.onclick = () => { resultado = true; cerrarModal(dlg); };
      no.onclick = () => cerrarModal(dlg);
      dlg.addEventListener('close', fin);
      abrirModal(dlg);
    });
  }

  /**
   * Selectores segmentados (.vista-sel: Periodo, Vista de la tabla): la «píldora» blanca de la opción activa se desliza hasta la nueva opción
   * en vez de cambiar de golpe. Sigue a la clase `activa` que ponen datos.js y novedades.js, así que no depende de quién la cambie.
   */
  document.querySelectorAll('.vista-sel').forEach((sel) => {
    const pastilla = document.createElement('span');
    pastilla.className = 'vista-pill'; pastilla.setAttribute('aria-hidden', 'true');
    sel.prepend(pastilla);
    let primera = true;
    const colocar = () => {
      const b = sel.querySelector('button.activa');
      if (!b || !b.offsetWidth) { pastilla.style.opacity = '0'; return; }
      if (primera) pastilla.style.transition = 'none';
      pastilla.style.width = `${b.offsetWidth}px`; pastilla.style.height = `${b.offsetHeight}px`;
      pastilla.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`; pastilla.style.opacity = '1';
      if (primera) { void pastilla.offsetWidth; pastilla.style.transition = ''; primera = false; sel.classList.add('con-pastilla'); }
    };
    // Al hacer clic la píldora ya se mueve (el periodo tarda en cargar antes de marcar la opción como activa); si el cambio falla, vuelve sola a la opción activa.
    sel.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || b.classList.contains('activa') || !b.offsetWidth) return;
      pastilla.style.width = `${b.offsetWidth}px`; pastilla.style.height = `${b.offsetHeight}px`; pastilla.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
      setTimeout(colocar, 2500);
    });
    new MutationObserver(colocar).observe(sel, { attributes: true, attributeFilter: ['class'], subtree: true });
    if ('ResizeObserver' in window) new ResizeObserver(() => { const t = pastilla.style.transition; pastilla.style.transition = 'none'; colocar(); void pastilla.offsetWidth; pastilla.style.transition = t; }).observe(sel);
    colocar();
  });

  /** Cerrar sesión pide confirmación en todos los botones «Salir» / «Cerrar sesión» (formularios que envían a /salir). */
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (!(f instanceof HTMLFormElement) || f.getAttribute('action') !== RUTA('/salir')) return;
    e.preventDefault();
    confirmar({ titulo: 'Cerrar sesión', texto: '¿Quieres cerrar tu sesión? Tendrás que ingresar de nuevo con tu usuario y clave.', ok: 'Cerrar sesión', cancelar: 'Quedarme', tipo: 'info' })
      .then((ok) => { if (ok) f.submit(); });
  });

  /** API pública de este archivo: UI.abrirModal, UI.cerrarModal, UI.aviso, UI.marcarError, UI.confirmar. */
  window.UI = { abrirModal, cerrarModal, aviso, marcarError, confirmar };
})();

/**
 * Textos más cortos en el celular: un campo con `data-ph-movil="…"` usa ese texto (placeholder, o el texto de una opción) cuando la pantalla mide
 * 640 px o menos, y el original en pantallas grandes. También se aplica a los campos que se dibujan después de cargar la página.
 */
(function () {
  const mq = window.matchMedia('(max-width: 640px)');
  /** Pone el texto corto o el original en cada elemento marcado dentro de `raiz`. */
  const aplicar = (raiz) => {
    (raiz || document).querySelectorAll('[data-ph-movil]').forEach((el) => {
      const op = el.tagName === 'OPTION';
      if (!el.dataset.phOrig) el.dataset.phOrig = op ? el.textContent : el.getAttribute('placeholder') || '';
      const txt = mq.matches ? el.dataset.phMovil : el.dataset.phOrig;
      // Solo se escribe si cambia (cambiar el texto de una opción dispara el observador de abajo).
      if (op) { if (el.textContent !== txt) el.textContent = txt; } else if (el.getAttribute('placeholder') !== txt) el.setAttribute('placeholder', txt);
    });
  };
  aplicar();
  mq.addEventListener('change', () => aplicar());
  let pend = false;
  new MutationObserver(() => { if (!pend) { pend = true; requestAnimationFrame(() => { pend = false; aplicar(); }); } }).observe(document.body, { childList: true, subtree: true });
})();

/**
 * Si el navegador restaura la página desde su memoria (botón «atrás»), se recarga para revalidar la sesión.
 * Si el navegador restaura la página desde su caché (botón «atrás»), se recarga para revalidar la sesión (evita ver datos tras cerrar sesión).
 */
window.addEventListener('pageshow', (ev) => { if (ev.persisted) location.reload(); });
