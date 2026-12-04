(function () {
  'use strict';
  var DATA = JSON.parse(document.getElementById('booking-data').textContent);
  var form = document.getElementById('booking');
  var stepDate = document.getElementById('step-date');
  var stepInfo = document.getElementById('step-info');
  var calEl = document.getElementById('cal');
  var timesEl = document.getElementById('times');
  var hint = document.getElementById('date-hint');
  var submit = document.getElementById('submit');
  var errBox = document.getElementById('form-error');
  var startedAt = Date.now();
  var submitLabel = submit.innerHTML;

  var state = { centre: DATA.pre.centre, prestation: DATA.pre.prestation, month: null, date: null, time: null, avail: null, bounds: null };
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
  var DOW = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];
  var DOW_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ym(y, m) { return y + '-' + pad(m + 1); }
  function parse(d) { var p = d.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function frDate(d) { var x = parse(d); return DOW_LONG[x.getUTCDay()] + ' ' + x.getUTCDate() + ' ' + MONTHS[x.getUTCMonth()]; }
  function hFmt(t) { var p = t.split(':'); return +p[0] + 'h' + (p[1] === '00' ? '' : p[1]); }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function showError(msg, field) {
    errBox.textContent = msg; errBox.hidden = false;
    if (field) {
      var input = form.elements[field];
      if (input && input.focus && !input.length) { input.setAttribute('aria-invalid', 'true'); input.focus(); return; }
    }
    errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function clearError() { errBox.hidden = true; errBox.textContent = ''; }

  function updateSummary() {
    var c = byId(DATA.centers, state.centre);
    var s = byId(DATA.services, state.prestation);
    var set = function (k, v) { document.querySelector('[data-sum="' + k + '"]').textContent = v || '—'; };
    set('centre', c && c.city);
    set('prestation', s && s.name);
    set('date', state.date && frDate(state.date));
    set('time', state.time && hFmt(state.time));
    set('price', s && s.price);
    if (DATA.deposit) { set('deposit', s && s.deposit); set('rest', s && s.rest); }
    document.getElementById('step-centre').classList.toggle('is-done', !!c);
    document.getElementById('step-service').classList.toggle('is-done', !!s);
    stepDate.classList.toggle('is-done', !!state.time);
    var ready = !!(c && s && state.date && state.time);
    stepInfo.disabled = !ready;
    submit.disabled = !ready;
  }

  // ---------- Calendrier ----------
  function loadMonth() {
    if (!state.centre || !state.prestation) return;
    stepDate.disabled = false;
    hint.textContent = 'Les jours marqués d’un point ont des créneaux libres.';
    calEl.innerHTML = '<p class="loading">Chargement des disponibilités…</p>';
    var month = state.month;
    var url = '/api/disponibilites?centre=' + encodeURIComponent(state.centre) + '&prestation=' + encodeURIComponent(state.prestation) + '&mois=' + month;
    fetch(url).then(function (r) { return r.json(); }).then(function (res) {
      if (month !== state.month) return;
      if (res.error) throw new Error(res.error);
      state.avail = res.days; state.bounds = res;
      if (!res.online) {
        calEl.innerHTML = '';
        calEl.appendChild(el('p', { class: 'times-empty' }, 'La réservation en ligne est momentanément suspendue pour ce centre. Merci de nous appeler.'));
        timesEl.innerHTML = '';
        return;
      }
      renderCal();
      // Sélection automatique du premier jour disponible
      if (!state.date || state.date.slice(0, 7) !== month || !res.days[state.date]) {
        var first = Object.keys(res.days).sort().filter(function (d) { return res.days[d] > 0; })[0];
        if (first) selectDate(first, false);
        else if (month < res.max.slice(0, 7) && !state.autoskip) { state.autoskip = true; shiftMonth(1); return; }
        else { state.date = null; state.time = null; renderTimesEmpty('Aucun créneau libre ce mois-ci. Essayez le mois suivant ou appelez le centre.'); updateSummary(); }
      } else {
        selectDate(state.date, false, true);
      }
    }).catch(function () {
      calEl.innerHTML = '';
      calEl.appendChild(el('p', { class: 'form-error' }, 'Impossible de charger les disponibilités. Vérifiez votre connexion et réessayez.'));
    });
  }

  function shiftMonth(delta) {
    var p = state.month.split('-');
    var d = new Date(Date.UTC(+p[0], +p[1] - 1 + delta, 1));
    state.month = ym(d.getUTCFullYear(), d.getUTCMonth());
    loadMonth();
  }

  function renderCal() {
    var p = state.month.split('-');
    var y = +p[0], m = +p[1] - 1;
    calEl.innerHTML = '';
    var head = el('div', { class: 'cal-head' });
    var prev = el('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Mois précédent' }, '‹');
    var next = el('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Mois suivant' }, '›');
    prev.disabled = state.month <= state.bounds.min.slice(0, 7);
    next.disabled = state.month >= state.bounds.max.slice(0, 7);
    prev.addEventListener('click', function () { state.autoskip = true; shiftMonth(-1); });
    next.addEventListener('click', function () { state.autoskip = true; shiftMonth(1); });
    head.appendChild(prev); head.appendChild(el('strong', {}, MONTHS[m] + ' ' + y)); head.appendChild(next);
    calEl.appendChild(head);

    var grid = el('div', { class: 'cal-grid', role: 'grid' });
    DOW.forEach(function (d) { grid.appendChild(el('span', { class: 'cal-dow', 'aria-hidden': 'true' }, d)); });
    var first = new Date(Date.UTC(y, m, 1));
    var offset = (first.getUTCDay() + 6) % 7;
    for (var i = 0; i < offset; i++) grid.appendChild(el('span'));
    var days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    for (var d = 1; d <= days; d++) {
      var iso = ym(y, m) + '-' + pad(d);
      var n = state.avail[iso] || 0;
      var b = el('button', { type: 'button', class: 'cal-day', 'data-date': iso, 'aria-label': frDate(iso) + (n ? ', ' + n + ' créneau' + (n > 1 ? 'x' : '') : ', complet ou fermé') }, String(d));
      if (n > 0) { b.classList.add('is-avail'); if (n <= 3) b.classList.add('is-few'); } else b.disabled = true;
      if (iso === state.bounds.today) b.classList.add('is-today');
      if (iso === state.date) { b.classList.add('is-selected'); b.setAttribute('aria-pressed', 'true'); }
      grid.appendChild(b);
    }
    grid.addEventListener('click', function (e) {
      var t = e.target.closest('.cal-day.is-avail');
      if (t) selectDate(t.getAttribute('data-date'), true);
    });
    calEl.appendChild(grid);
    var lg = el('div', { class: 'cal-legend' });
    lg.innerHTML = '<span><i></i>Disponible</span><span><i class="few"></i>Derniers créneaux</span>';
    calEl.appendChild(lg);
  }

  function selectDate(d, userAction, keepTime) {
    state.date = d;
    if (!keepTime) state.time = null;
    calEl.querySelectorAll('.cal-day').forEach(function (b) {
      var on = b.getAttribute('data-date') === d;
      b.classList.toggle('is-selected', on);
      if (on) b.setAttribute('aria-pressed', 'true'); else b.removeAttribute('aria-pressed');
    });
    updateSummary();
    loadTimes(userAction);
  }

  function renderTimesEmpty(msg) {
    timesEl.innerHTML = '';
    timesEl.appendChild(el('p', { class: 'times-empty' }, msg));
  }

  function loadTimes(focus) {
    timesEl.innerHTML = '<p class="loading">Chargement des horaires…</p>';
    var d = state.date;
    var url = '/api/creneaux?centre=' + encodeURIComponent(state.centre) + '&prestation=' + encodeURIComponent(state.prestation) + '&date=' + d;
    fetch(url).then(function (r) { return r.json(); }).then(function (res) {
      if (d !== state.date) return;
      timesEl.innerHTML = '';
      timesEl.appendChild(el('h3', {}, res.label));
      if (!res.slots.length) { renderTimesEmpty('Plus aucun créneau ce jour-là.'); return; }
      var groups = [['Matin', res.slots.filter(function (t) { return t < '12:30'; })], ['Après-midi', res.slots.filter(function (t) { return t >= '12:30'; })]];
      groups.forEach(function (g) {
        if (!g[1].length) return;
        var wrap = el('div', { class: 'times-group' });
        wrap.appendChild(el('span', {}, g[0]));
        var grid = el('div', { class: 'times-grid' });
        g[1].forEach(function (t) {
          var b = el('button', { type: 'button', class: 'time-btn', 'data-time': t, 'aria-pressed': String(t === state.time) }, t.replace(':', 'h'));
          grid.appendChild(b);
        });
        wrap.appendChild(grid);
        timesEl.appendChild(wrap);
      });
      if (state.time && res.slots.indexOf(state.time) < 0) { state.time = null; updateSummary(); }
      if (focus && window.matchMedia('(max-width: 760px)').matches) timesEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(function () { renderTimesEmpty('Impossible de charger les horaires. Réessayez.'); });
  }

  timesEl.addEventListener('click', function (e) {
    var b = e.target.closest('.time-btn');
    if (!b) return;
    state.time = b.getAttribute('data-time');
    timesEl.querySelectorAll('.time-btn').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    updateSummary();
    clearError();
    if (window.matchMedia('(max-width: 980px)').matches) stepInfo.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // ---------- Choix centre / prestation ----------
  form.addEventListener('change', function (e) {
    var n = e.target.name;
    if (n === 'centre' || n === 'prestation') {
      state[n] = e.target.value;
      state.date = null; state.time = null; state.autoskip = false;
      if (!state.month) state.month = new Date().toISOString().slice(0, 7);
      updateSummary();
      if (state.centre && state.prestation) loadMonth();
      if (n === 'centre' && !state.prestation && window.matchMedia('(max-width: 980px)').matches) {
        document.getElementById('step-service').scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid');
  });
  form.addEventListener('input', function (e) {
    if (e.target.name === 'plate') {
      var pos = e.target.selectionStart;
      e.target.value = e.target.value.toUpperCase();
      try { e.target.setSelectionRange(pos, pos); } catch (_) { /* type non supporté */ }
    }
    if (e.target.getAttribute('aria-invalid')) e.target.removeAttribute('aria-invalid');
  });

  // ---------- Envoi ----------
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    clearError();
    var f = form.elements;
    var required = ['first_name', 'last_name', 'phone', 'email', 'plate'];
    for (var i = 0; i < required.length; i++) {
      if (!f[required[i]].value.trim()) { showError('Merci de compléter tous les champs obligatoires.', required[i]); return; }
    }
    if (!f.email.checkValidity()) { showError('Adresse e-mail invalide.', 'email'); return; }
    if (!f.consent.checked) { showError('Merci de cocher la case de consentement.', 'consent'); return; }
    if (Date.now() - startedAt < 3000) { showError('Merci de vérifier vos informations avant de valider.'); return; }

    var payload = {
      centre: state.centre, prestation: state.prestation, date: state.date, time: state.time,
      first_name: f.first_name.value, last_name: f.last_name.value, phone: f.phone.value, email: f.email.value,
      plate: f.plate.value, fuel: f.fuel.value, vehicle: f.vehicle.value, notes: f.notes.value,
      po_number: f.po_number ? f.po_number.value : '',
      consent: f.consent.checked, no_reminder: f.no_reminder ? f.no_reminder.checked : false, website: f.website.value,
    };
    submit.disabled = true;
    submit.textContent = DATA.deposit ? 'Redirection vers le paiement…' : 'Enregistrement…';
    fetch('/api/rendez-vous', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
      .then(function (res) {
        if (res.ok && res.body.url) { window.location.href = res.body.url; return; }
        submit.disabled = false; submit.innerHTML = submitLabel;
        showError(res.body.error || 'Une erreur est survenue.', res.body.field);
        if (res.body.field === 'time') { state.time = null; updateSummary(); loadMonth(); }
      })
      .catch(function () {
        submit.disabled = false; submit.innerHTML = submitLabel;
        showError('Connexion impossible. Vérifiez votre réseau et réessayez.');
      });
  });

  // ---------- Init ----------
  state.month = new Date().toISOString().slice(0, 7);
  updateSummary();
  if (state.centre && state.prestation) loadMonth();
})();
