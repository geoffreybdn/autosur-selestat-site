(function () {
  'use strict';
  document.querySelectorAll('form[data-confirm]').forEach(function (f) {
    f.addEventListener('submit', function (e) { if (!window.confirm(f.getAttribute('data-confirm'))) e.preventDefault(); });
  });

  document.querySelectorAll('[data-autosubmit]').forEach(function (i) {
    i.addEventListener('change', function () { if (i.value) i.form.submit(); });
  });

  document.querySelectorAll('tr.row-link').forEach(function (tr) {
    tr.addEventListener('click', function (e) {
      if (e.target.closest('a, button, input, select, form')) return;
      window.location.href = tr.getAttribute('data-href');
    });
  });

  // Horaires : griser les jours fermés
  document.querySelectorAll('tr[data-day]').forEach(function (tr) {
    var cb = tr.querySelector('input[type="checkbox"]');
    var sync = function () {
      tr.classList.toggle('is-closed', !cb.checked);
      tr.querySelectorAll('input[type="time"]').forEach(function (t) { t.disabled = !cb.checked; });
    };
    cb.addEventListener('change', sync);
    sync();
  });

  // Agenda : se placer sur l'heure courante
  var agenda = document.querySelector('.agenda');
  var today = document.querySelector('.ag-day.is-today');
  if (agenda && today) {
    var left = today.offsetLeft - 60;
    if (left > 0) agenda.scrollLeft = left;
  }

  document.querySelectorAll('.input-plate').forEach(function (i) {
    i.addEventListener('input', function () { var p = i.selectionStart; i.value = i.value.toUpperCase(); try { i.setSelectionRange(p, p); } catch (_) {} });
  });
})();
