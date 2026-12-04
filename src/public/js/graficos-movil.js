/**
 * @fileoverview Inicio en el celular: cada gráfica se pliega o se despliega tocando su título. Solo «Estado de las novedades» y
 * «Novedades por tipo» arrancan abiertas. En pantallas grandes (más de 640 px) todo se ve como siempre.
 */
(function () {
  const tarjetas = [...document.querySelectorAll('.graficos > .grafico')];
  if (!tarjetas.length) return;
  const ABIERTAS = ['g-estado', 'g-tipos'];
  const movil = window.matchMedia('(max-width: 640px)');
  const partes = tarjetas.map((card) => ({ card, titulo: card.querySelector('.card-title-group'), cuerpo: card.querySelector('[id^="g-"]') })).filter((p) => p.titulo && p.cuerpo);
  const fijar = (p, plegar) => { p.card.classList.toggle('plegado', plegar); p.titulo.setAttribute('aria-expanded', String(!plegar)); };
  partes.forEach((p) => {
    p.titulo.insertAdjacentHTML('beforeend', '<svg class="icon graf-chev" aria-hidden="true"><use href="#i-chevdown"/></svg>');
    p.titulo.setAttribute('aria-controls', p.cuerpo.id);
    const alternar = () => { if (movil.matches) fijar(p, !p.card.classList.contains('plegado')); };
    p.titulo.addEventListener('click', alternar);
    p.titulo.addEventListener('keydown', (ev) => { if (movil.matches && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); alternar(); } });
  });
  /** Activa o quita el comportamiento plegable según el ancho de pantalla. */
  const aplicar = () => partes.forEach((p) => {
    if (movil.matches) { p.titulo.setAttribute('role', 'button'); p.titulo.tabIndex = 0; fijar(p, !ABIERTAS.includes(p.cuerpo.id)); }
    else { p.titulo.removeAttribute('role'); p.titulo.removeAttribute('tabindex'); p.titulo.removeAttribute('aria-expanded'); p.card.classList.remove('plegado'); }
  });
  aplicar();
  movil.addEventListener('change', aplicar);
})();
