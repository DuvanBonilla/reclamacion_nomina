/**
 * @fileoverview Vista Ayuda: buscador que oculta las secciones de la guía sin coincidencias y marca en el índice la sección que se está leyendo; la marca azul se desliza de una sección a otra.
 */
(function () {
  const q = document.getElementById('ayuda-q');
  const secciones = [...document.querySelectorAll('.ayuda-sec')];
  const vacio = document.getElementById('ayuda-vacio');
  const links = [...document.querySelectorAll('.ayuda-indice [data-ir]')];
  if (!q) return;

  /** Quita tildes y mayúsculas para comparar. @param {string} t @returns {string} */
  const norm = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const textos = new Map(secciones.map((s) => [s, norm(s.textContent)]));

  q.addEventListener('input', () => {
    const buscado = norm(q.value.trim());
    let visibles = 0;
    secciones.forEach((s) => {
      const ok = !buscado || textos.get(s).includes(buscado);
      s.hidden = !ok;
      if (ok) visibles += 1;
    });
    links.forEach((a) => { const s = document.getElementById(a.dataset.ir); a.hidden = Boolean(s && s.hidden); });
    if (vacio) vacio.hidden = visibles > 0;
    deslizar(false);
  });

  // Marca azul del índice: una sola píldora que se desliza hasta el enlace activo (en vez de aparecer y desaparecer en cada enlace).
  const nav = document.querySelector('.ayuda-indice nav');
  const pastilla = document.createElement('span');
  pastilla.className = 'ayuda-pill'; pastilla.setAttribute('aria-hidden', 'true');
  if (nav) nav.prepend(pastilla);
  let primera = true;
  /**
   * Coloca la píldora sobre el enlace activo. @param {boolean} [animar=true] false = sin transición (al buscar, redimensionar o la primera vez).
   */
  const deslizar = (animar = true) => {
    const a = links.find((x) => x.classList.contains('activo') && !x.hidden);
    if (!nav || !a || !a.offsetWidth) { pastilla.style.opacity = '0'; return; }
    const sinAnimar = !animar || primera;
    if (sinAnimar) pastilla.style.transition = 'none';
    pastilla.style.width = `${a.offsetWidth}px`; pastilla.style.height = `${a.offsetHeight}px`;
    pastilla.style.transform = `translate(${a.offsetLeft}px, ${a.offsetTop}px)`; pastilla.style.opacity = '1';
    if (sinAnimar) { void pastilla.offsetWidth; pastilla.style.transition = ''; }
    if (primera) { primera = false; nav.classList.add('con-pastilla'); }
    // En el celular el índice es una tira horizontal: se mantiene a la vista el enlace activo.
    if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2, behavior: animar ? 'smooth' : 'auto' });
  };

  // Índice: resalta la sección que se está leyendo (la última cuyo inicio ya pasó el 30 % de la pantalla).
  // Al llegar al final de la página se marca la última sección visible, aunque sea corta y nunca alcance esa línea.
  let esperando = false;
  /** Marca en el índice la sección que se está leyendo. */
  const marcar = () => {
    esperando = false;
    const visibles = secciones.filter((s) => !s.hidden);
    if (!visibles.length) return;
    const alFinal = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
    let actual = visibles[0];
    if (alFinal) actual = visibles[visibles.length - 1];
    else visibles.forEach((s) => { if (s.getBoundingClientRect().top <= window.innerHeight * 0.3) actual = s; });
    links.forEach((a) => a.classList.toggle('activo', a.dataset.ir === actual.id));
    deslizar();
  };
  /** Pide recalcular el índice una sola vez por cuadro de animación (evita trabajo repetido al hacer scroll). */
  const pedir = () => { if (!esperando) { esperando = true; requestAnimationFrame(marcar); } };
  window.addEventListener('scroll', pedir, { passive: true });
  window.addEventListener('resize', () => { pedir(); deslizar(false); });
  q.addEventListener('input', pedir);
  links.forEach((a) => a.addEventListener('click', () => { links.forEach((x) => x.classList.toggle('activo', x === a)); deslizar(); }));
  marcar();
})();
