(function () {
  'use strict';

  // Menu mobile
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) { nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    });
  }

  // Confirmation avant envoi de certains formulaires
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault(); });
  });

  // Prochain créneau disponible par centre
  var targets = document.querySelectorAll('[data-next]');
  if (!targets.length || !window.fetch) return;
  fetch('/api/prochains').then(function (r) { return r.json(); }).then(function (data) {
    targets.forEach(function (el) {
      var n = data[el.getAttribute('data-next')];
      var small = el.tagName === 'SMALL';
      if (!n) { el.textContent = small ? 'Sur rendez-vous' : 'Appelez-nous pour un créneau.'; return; }
      if (small) { el.textContent = 'Dès ' + n.label; return; }
      el.innerHTML = '';
      el.appendChild(document.createTextNode('Prochain créneau libre : '));
      var s = document.createElement('strong');
      s.textContent = n.label;
      el.appendChild(s);
    });
  }).catch(function () {
    targets.forEach(function (el) { el.textContent = ''; });
  });
})();
