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

// ---------------------------------------------------------------- Formulaire de rendez-vous
(function () {
  'use strict';
  var form = document.getElementById('rdv-form');
  if (!form) return;
  var $ = function (id) { return document.getElementById(id); };
  var svc = $('f-service'), start = $('f-start'), end = $('f-end'), price = $('f-price');
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var toMin = function (t) { var p = String(t).split(':'); return +p[0] * 60 + +p[1]; };
  var fromMin = function (m) { return pad(Math.floor(m / 60)) + ':' + pad(m % 60); };
  var endTouched = false;

  function opt() { return svc.options[svc.selectedIndex]; }
  function syncEnd() {
    if (!start.value || endTouched) return;
    var o = opt(); if (!o) return;
    end.value = fromMin(toMin(start.value) + Number(o.getAttribute('data-duration') || 30));
  }
  function syncColor() { var o = opt(); if (o) svc.closest('.svc-field').style.setProperty('--svc', o.getAttribute('data-color')); }
  svc.addEventListener('change', function () {
    var o = opt();
    if (o && (!price.dataset.touched || !price.value)) price.value = o.getAttribute('data-price');
    endTouched = false; syncEnd(); syncColor();
  });
  start.addEventListener('change', syncEnd);
  end.addEventListener('input', function () { endTouched = true; });
  price.addEventListener('input', function () { price.dataset.touched = '1'; });
  syncColor();

  // Onglets Informations / Historique
  form.querySelectorAll('[data-tab]').forEach(function (t) {
    t.addEventListener('click', function () {
      form.querySelectorAll('[data-tab]').forEach(function (x) { x.setAttribute('aria-selected', String(x === t)); });
      form.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== t.getAttribute('data-tab'); });
    });
  });

  // Présence (Pas venu / En attente / Parking / Venu)
  form.querySelectorAll('.presence input').forEach(function (r) {
    r.addEventListener('change', function () {
      form.querySelectorAll('.presence .pres').forEach(function (l) { l.classList.toggle('is-on', l.querySelector('input').checked); });
    });
  });
  form.querySelectorAll('.presence .pres').forEach(function (l) { l.classList.toggle('is-on', l.querySelector('input').checked); });

  // Recherche client : nom, prénom, téléphone, e-mail, immatriculation
  var q = $('client-q'), box = $('client-results'), timer = null, results = [];
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  function render() {
    if (!results.length) { box.innerHTML = '<p class="cr-empty">Aucun client trouvé — remplissez les champs pour créer la fiche.</p>'; box.hidden = false; return; }
    box.innerHTML = results.map(function (c, i) {
      var name = c.company ? c.company + ' — ' + c.last_name + ' ' + c.first_name : c.last_name + ' ' + c.first_name;
      var plates = c.vehicles.slice(0, 3).map(function (v) { return '<span class="plate">' + esc(v.plate) + '</span>'; }).join(' ');
      return '<button type="button" class="cr-item" data-i="' + i + '"><strong>' + esc(name) + '</strong>' + (c.type === 'pro' ? ' <span class="badge badge-pro">PRO</span>' : '') +
        '<small>' + esc(c.phone) + (c.email ? ' · ' + esc(c.email) : '') + ' · ' + c.count + ' RDV</small>' + (plates ? '<span class="cr-plates">' + plates + '</span>' : '') + '</button>';
    }).join('');
    box.hidden = false;
  }
  q.addEventListener('input', function () {
    clearTimeout(timer);
    var v = q.value.trim();
    if (v.length < 2) { box.hidden = true; return; }
    timer = setTimeout(function () {
      fetch('/admin/api/clients?q=' + encodeURIComponent(v), { credentials: 'same-origin' }).then(function (r) { return r.json(); })
        .then(function (list) { results = list; render(); }).catch(function () {});
    }, 200);
  });
  document.addEventListener('click', function (e) { if (!e.target.closest('.client-search')) box.hidden = true; });
  box.addEventListener('click', function (e) {
    var b = e.target.closest('.cr-item'); if (!b) return;
    pick(results[Number(b.getAttribute('data-i'))].id);
  });

  function setVal(id, v) { var el = $(id); if (el && v != null && v !== '') el.value = v; }
  function pick(id) {
    box.hidden = true;
    fetch('/admin/api/clients/' + id, { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (c) {
      $('client-id').value = c.id;
      q.value = (c.company || (c.last_name + ' ' + c.first_name)).trim();
      setVal('f-last', c.last_name || c.company); setVal('f-first', c.first_name); setVal('f-phone', c.phone); setVal('f-email', c.email);
      $('client-badge').innerHTML = c.badge;
      $('histo').innerHTML = c.historyHtml;
      var cnt = $('histo-count'); cnt.textContent = c.count; cnt.hidden = !c.count;
      chips(c.vehicles || []);
    });
  }
  function chips(list) {
    var el = $('vehicle-chips');
    if (!list.length) { el.hidden = true; return; }
    el.innerHTML = '<span class="small muted">Véhicules du client :</span> ' + list.map(function (v, i) {
      return '<button type="button" class="veh-chip" data-i="' + i + '"><span class="plate">' + esc(v.plate) + '</span> ' + esc(v.vehicle || '') + (v.due ? ' <small>CT avant ' + v.due.split('-').reverse().join('/') + '</small>' : '') + '</button>';
    }).join('') + ' <button type="button" class="veh-chip veh-new" data-i="-1">+ Autre véhicule</button>';
    el.hidden = false;
    el.onclick = function (e) {
      var b = e.target.closest('.veh-chip'); if (!b) return;
      var v = list[Number(b.getAttribute('data-i'))];
      el.querySelectorAll('.veh-chip').forEach(function (x) { x.classList.toggle('is-on', x === b); });
      $('f-plate').value = v ? v.plate : ''; $('f-vehicle').value = v ? (v.vehicle || '') : '';
      if (v && v.fuel) $('f-fuel').value = v.fuel;
      (v ? price : $('f-plate')).focus();
    };
    if (list.length === 1 && !$('f-plate').value) el.querySelector('.veh-chip').click();
  }
  if ($('client-id').value) fetch('/admin/api/clients/' + $('client-id').value, { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (c) { chips(c.vehicles || []); }).catch(function () {});
})();

// ---------------------------------------------------------------- Infobulle de l'agenda
(function () {
  var tip = null;
  document.addEventListener('mouseover', function (e) {
    var b = e.target.closest && e.target.closest('.ag-bk[data-tip]');
    if (!b) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = document.createElement('div'); tip.className = 'ag-tip'; document.body.appendChild(tip); }
    tip.textContent = b.getAttribute('data-tip');
    var r = b.getBoundingClientRect();
    tip.hidden = false;
    var left = Math.min(window.innerWidth - tip.offsetWidth - 8, r.right + 8);
    if (left < r.right) left = Math.max(8, r.left - tip.offsetWidth - 8);
    tip.style.left = left + 'px';
    tip.style.top = Math.min(window.innerHeight - tip.offsetHeight - 8, Math.max(8, r.top)) + 'px';
  });
})();
