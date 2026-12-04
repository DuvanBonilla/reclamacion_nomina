/**
 * @fileoverview Calendario de rango: un solo calendario para elegir fecha de inicio y de fin.
 */
(function () {
  const raiz = document.getElementById('rango');
  if (!raiz || !window.Datos) return;
  const H = window.Datos, { icon } = H;
  const form = raiz.closest('form');
  const btn = raiz.querySelector('.rango-btn'), txt = raiz.querySelector('[data-txt]'), cal = raiz.querySelector('.cal');
  const [inDesde, inHasta] = [form.desde, form.hasta];
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const hoy = H.iso(H.ahora());
  let vista = H.ahora(), a = '', b = '', hover = '';
  vista = new Date(vista.getFullYear(), vista.getMonth(), 1);

  /** Fecha ISO -> texto corto de la interfaz (Datos.fmtFecha). */
  const corto = (s) => H.fmtFecha(s);
  /** Muestra en el botón el rango elegido («dd/mm – dd/mm», o una sola fecha) o el texto guía si falta alguno de los extremos. */
  const pintarTexto = () => {
    const d = inDesde.value, h = inHasta.value;
    txt.textContent = d && h ? (d === h ? corto(d) : `${corto(d)} – ${corto(h)}`) : 'Selecciona inicio y fin';
    txt.classList.toggle('vacio', !(d && h));
  };

  /**
   * Dibuja el mes visible del calendario: encabezado con navegación, días (lunes primero) con las marcas de hoy, inicio, fin
   * y rango intermedio, línea de ayuda y atajos (Hoy, Esta semana, Este mes, Borrar).
   */
  function pintar() {
    const y = vista.getFullYear(), m = vista.getMonth();
    const primero = (new Date(y, m, 1).getDay() + 6) % 7, dias = new Date(y, m + 1, 0).getDate();
    const fin = b || (a && hover && hover >= a ? hover : '');
    let celdas = '';
    for (let i = 0; i < primero; i++) celdas += '<span></span>';
    for (let d = 1; d <= dias; d++) {
      const f = H.iso(new Date(y, m, d));
      const cls = ['dia', f === hoy ? 'hoy' : '', f === a ? 'ini' : '', f === (b || '') ? 'fin' : '', a && fin && f > a && f < fin ? 'medio' : '', a && fin && f === a && fin !== a ? 'con-rango' : ''].filter(Boolean).join(' ');
      celdas += `<button type="button" class="${cls}" data-f="${f}"${f === a || f === b ? ' aria-pressed="true"' : ''}>${d}</button>`;
    }
    cal.innerHTML = `<div class="cal-cab"><button type="button" data-mes="-1" aria-label="Mes anterior">${icon('chevron')}</button><strong>${MESES[m]} ${y}</strong><button type="button" data-mes="1" aria-label="Mes siguiente">${icon('chevron')}</button></div>
      <div class="cal-sem"><span>L</span><span>M</span><span>M</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
      <div class="cal-dias">${celdas}</div>
      <p class="cal-ayuda">${!a ? 'Elige la fecha de inicio' : !b ? 'Ahora elige la fecha de fin' : `${corto(a)} – ${corto(b)}`}</p>
      <div class="cal-pie"><div class="cal-atajos"><button type="button" data-atajo="hoy">Hoy</button><button type="button" data-atajo="semana">Esta semana</button><button type="button" data-atajo="mes">Este mes</button></div><button type="button" class="cal-borrar" data-atajo="borrar">Borrar</button></div>`;
  }

  /**
   * Resalta el rango tentativo sin volver a dibujar el calendario (evita parpadeo).
   * Resalta el rango tentativo (inicio -> fecha bajo el cursor) sin redibujar el calendario.
   */
  function marcar() {
    const fin = b || (a && hover && hover >= a ? hover : '');
    cal.querySelectorAll('[data-f]').forEach((el) => {
      const f = el.dataset.f;
      el.classList.toggle('medio', !!(a && fin && f > a && f < fin));
      el.classList.toggle('con-rango', !!(a && fin && f === a && fin !== a));
    });
  }

  /**
   * Guarda el rango en los inputs ocultos desde/hasta, actualiza el texto y avisa con un evento 'change' para que los filtros se apliquen.
   * @param {string} d Inicio ISO ('' para borrar).
   * @param {string} h Fin ISO ('' para borrar).
   */
  const aplicar = (d, h) => {
    inDesde.value = d; inHasta.value = h; pintarTexto();
    inDesde.dispatchEvent(new Event('change', { bubbles: true }));
  };
  /** Abre el calendario tomando el rango actual de los inputs y mostrando el mes de la fecha de inicio. */
  const abrir = () => { a = inDesde.value; b = inHasta.value; hover = ''; if (a) { const d = H.aFecha(a); vista = new Date(d.getFullYear(), d.getMonth(), 1); } pintar(); cal.hidden = false; raiz.classList.add('abierto'); btn.setAttribute('aria-expanded', 'true'); };
  /** Cierra el calendario y actualiza aria-expanded. */
  const cerrar = () => { cal.hidden = true; raiz.classList.remove('abierto'); btn.setAttribute('aria-expanded', 'false'); };

  btn.addEventListener('click', () => (cal.hidden ? abrir() : cerrar()));
  document.addEventListener('click', (ev) => { if (!cal.hidden && !ev.composedPath().includes(raiz)) cerrar(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !cal.hidden) { cerrar(); btn.focus(); } });
  cal.addEventListener('mouseover', (ev) => { const d = ev.target.closest('[data-f]'); if (d && a && !b && hover !== d.dataset.f) { hover = d.dataset.f; marcar(); } });
  // Clics dentro del calendario: cambiar de mes, elegir día (primer clic = inicio, segundo = fin; si es anterior se invierten y se cierra) o usar un atajo.
  cal.addEventListener('click', (ev) => {
    const mes = ev.target.closest('[data-mes]'), dia = ev.target.closest('[data-f]'), at = ev.target.closest('[data-atajo]');
    if (mes) { vista = new Date(vista.getFullYear(), vista.getMonth() + Number(mes.dataset.mes), 1); pintar(); return; }
    if (dia) {
      const f = dia.dataset.f;
      if (!a || (a && b)) { a = f; b = ''; hover = ''; pintar(); return; }
      if (f < a) { b = a; a = f; } else b = f;
      aplicar(a, b); pintar(); setTimeout(cerrar, 160); return;
    }
    if (at) {
      const t = H.ahora(), k = at.dataset.atajo;
      if (k === 'borrar') { a = b = ''; aplicar('', ''); pintar(); return; }
      if (k === 'hoy') { a = b = hoy; }
      if (k === 'semana') { const s = H.semanaISO(t); [a, b] = H.rangoSemana(s.anio, s.semana); }
      if (k === 'mes') { a = H.iso(new Date(t.getFullYear(), t.getMonth(), 1)); b = H.iso(new Date(t.getFullYear(), t.getMonth() + 1, 0)); }
      aplicar(a, b); pintar(); setTimeout(cerrar, 160);
    }
  });
  /** El formulario puede pedir repintar el texto (rango:sync) después de limpiar los filtros por código. */
  form.addEventListener('rango:sync', pintarTexto);
  pintarTexto();
})();
