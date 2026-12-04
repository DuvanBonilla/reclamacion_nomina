/* Índice lateral: resalta en azul el elemento que se está leyendo y lo mantiene a la vista en la barra lateral (igual que la guía de Ayuda del aplicativo). */
(function () {
  var pagina = location.pathname.split('/').pop() || 'index.html';
  var enlaces = [].slice.call(document.querySelectorAll('.sidebar li a[href*="#"]')).map(function (a) {
    var partes = a.getAttribute('href').split('#');
    if ((partes[0] || pagina) !== pagina) return null;
    var el = document.getElementById(decodeURIComponent(partes[1]));
    return el ? { a: a, el: el } : null;
  }).filter(Boolean);
  if (!enlaces.length) return;
  // El orden del índice es alfabético, pero la página muestra primero los miembros y luego los métodos: se ordena por posición real en la página.
  enlaces.sort(function (x, y) { return (x.el.compareDocumentPosition(y.el) & Node.DOCUMENT_POSITION_FOLLOWING) ? -1 : 1; });

  // Marca azul: una sola píldora que se desliza hasta el enlace activo.
  var sb = document.querySelector('.sidebar');
  var pastilla = document.createElement('span');
  pastilla.className = 'indice-pill';
  sb.appendChild(pastilla);
  var primera = true;
  function deslizar(animar) {
    var a = document.querySelector('.sidebar a.activo');
    if (!a) { pastilla.style.opacity = '0'; return; }
    var sin = animar === false || primera;
    if (sin) pastilla.style.transition = 'none';
    var r = a.getBoundingClientRect(), s = sb.getBoundingClientRect();
    pastilla.style.width = r.width + 'px'; pastilla.style.height = r.height + 'px';
    pastilla.style.transform = 'translate(' + (r.left - s.left + sb.scrollLeft) + 'px,' + (r.top - s.top + sb.scrollTop) + 'px)';
    pastilla.style.opacity = '1';
    if (sin) { void pastilla.offsetWidth; pastilla.style.transition = ''; }
    if (primera) { primera = false; sb.classList.add('con-pastilla'); }
  }

  // `fijo`: elemento elegido con un clic. Se respeta aunque la página no alcance a subirlo hasta arriba (los últimos de la lista), hasta que la persona vuelva a desplazarse.
  var espera = false, bloqueo = false, reposo = null, fijo = null;
  function marcar() {
    espera = false;
    if (bloqueo) return;
    var actual = enlaces[0];
    enlaces.forEach(function (e) { if (e.el.getBoundingClientRect().top <= 110) actual = e; });
    // Al llegar al final de la página, el último elemento no puede subir hasta la línea de lectura: se marca el último.
    if (window.innerHeight + window.pageYOffset >= document.documentElement.scrollHeight - 2) actual = enlaces[enlaces.length - 1];
    if (fijo) actual = fijo;
    var antes = document.querySelector('.sidebar a.activo');
    if (antes === actual.a) return;
    if (antes) antes.classList.remove('activo');
    actual.a.classList.add('activo');
    deslizar();
    var sb = document.querySelector('.sidebar'), r = actual.a.getBoundingClientRect(), s = sb.getBoundingClientRect();
    if (r.top < s.top + 60 || r.bottom > s.bottom - 20) sb.scrollTo({ top: sb.scrollTop + r.top - s.top - s.height / 2, behavior: 'smooth' });
  }
  // Al hacer clic en el índice se marca ese elemento y se deja de seguir el scroll hasta que termine el desplazamiento (si no, saltaba al siguiente).
  function activar(a) {
    var antes = document.querySelector('.sidebar a.activo');
    if (antes) antes.classList.remove('activo');
    a.classList.add('activo');
    deslizar();
  }
  enlaces.forEach(function (e) {
    e.a.addEventListener('click', function () {
      activar(e.a); bloqueo = true; fijo = e;
      clearTimeout(reposo); reposo = setTimeout(function () { bloqueo = false; pedir(); }, 700);
    });
  });
  function alScroll() {
    if (bloqueo) { clearTimeout(reposo); reposo = setTimeout(function () { bloqueo = false; pedir(); }, 160); return; }
    pedir();
  }
  function pedir() { if (!espera) { espera = true; requestAnimationFrame(marcar); } }
  // Cuando la persona vuelve a desplazarse (rueda, tacto o teclado) se deja de respetar el clic y el índice vuelve a seguir la lectura.
  ['wheel', 'touchmove', 'keydown'].forEach(function (t) { window.addEventListener(t, function () { fijo = null; }, { passive: true }); });
  window.addEventListener('scroll', alScroll, { passive: true });
  window.addEventListener('resize', function () { pedir(); deslizar(false); });
  window.addEventListener('hashchange', pedir);
  marcar();
})();
