/**
 * @fileoverview Página de ingreso: botón para mostrar u ocultar la contraseña mientras se escribe.
 */
(function () {
  const btn = document.querySelector('.clave-ver');
  const campo = document.querySelector('input[name="clave"]');
  if (!btn || !campo) return;
  btn.addEventListener('click', () => {
    const ver = campo.type === 'password';
    campo.type = ver ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(ver));
    const txt = ver ? 'Ocultar contraseña' : 'Mostrar contraseña';
    btn.setAttribute('aria-label', txt); btn.title = txt;
    btn.innerHTML = btn.innerHTML.replace(ver ? '#i-eye"' : '#i-eyeoff"', ver ? '#i-eyeoff"' : '#i-eye"');
    campo.focus();
  });
})();
