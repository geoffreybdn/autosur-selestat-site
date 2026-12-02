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

  // Menu « Plus » (tiroir) sur mobile
  var side = document.getElementById('side');
  var more = document.querySelector('.tab-more');
  var backdrop = document.querySelector('.side-backdrop');
  function setDrawer(open) {
    if (!side) return;
    side.classList.toggle('is-open', open);
    if (backdrop) backdrop.hidden = !open;
    if (more) more.setAttribute('aria-expanded', String(open));
    document.body.style.overflow = open ? 'hidden' : '';
  }
  if (more) more.addEventListener('click', function () { setDrawer(!side.classList.contains('is-open')); });
  if (backdrop) backdrop.addEventListener('click', function () { setDrawer(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setDrawer(false); });

  // Agenda mobile : se placer sur aujourd'hui
  var todayCard = document.querySelector('.ag-mday.is-today');
  if (todayCard && window.matchMedia('(max-width: 820px)').matches) {
    var chip = document.querySelector('.ag-chip.is-today');
    if (chip) chip.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  document.querySelectorAll('[data-copy]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var input = document.querySelector(btn.getAttribute('data-copy'));
      input.select();
      (navigator.clipboard ? navigator.clipboard.writeText(input.value) : Promise.reject()).catch(function () { document.execCommand('copy'); });
      btn.textContent = 'Copié ✓';
      setTimeout(function () { btn.textContent = 'Copier'; }, 2000);
    });
  });

  document.querySelectorAll('[data-confirm-click]').forEach(function (b) {
    b.addEventListener('click', function (e) { if (!window.confirm(b.getAttribute('data-confirm-click'))) e.preventDefault(); });
  });

  document.querySelectorAll('[data-check-all]').forEach(function (all) {
    var boxes = all.closest('form').querySelectorAll('input[type="checkbox"][name^="sel_"]:not([disabled])');
    all.checked = boxes.length > 0 && Array.prototype.every.call(boxes, function (b) { return b.checked; });
    all.addEventListener('change', function () { boxes.forEach(function (b) { b.checked = all.checked; }); });
  });

  document.querySelectorAll('.input-plate').forEach(function (i) {
    i.addEventListener('input', function () { var p = i.selectionStart; i.value = i.value.toUpperCase(); try { i.setSelectionRange(p, p); } catch (_) {} });
  });
})();
