import { site, centers, centerList, STATUS, FUELS } from '../config.js';
import { esc } from '../http.js';
import { icon, logoMark } from './icons.js';
import { ASSET_V } from './layout.js';
import { remoteEnabled } from '../store.js';
import { CLIENT_TYPES, VISIBILITY, CATEGORIES } from '../clients.js';
import { DAY_NAMES, fmtDateLong, fmtDateShort, fmtDateNum, fmtHour, euros, toMin, fromMin, addDays, isoWeekday } from '../time.js';

const NAV = [
  ['/admin', 'Tableau de bord', 'dashboard'],
  ['/admin/agenda', 'Agenda', 'calendar'],
  ['/admin/rdv', 'Rendez-vous', 'list'],
  ['/admin/clients', 'Clients', 'user'],
  ['/admin/horaires', 'Horaires', 'clock'],
  ['/admin/fermetures', 'Fermetures', 'ban'],
  ['/admin/tarifs', 'Tarifs', 'euro'],
  ['/admin/acompte', 'Acompte en ligne', 'card'],
  ['/admin/rappels', 'Rappels e-mail', 'mail'],
  ['/admin/google-agenda', 'Google Agenda', 'calendar'],
  ['/admin/compte', 'Compte', 'user'],
];

const MSG = {
  saved: 'Modifications enregistrées.',
  created: 'Rendez-vous créé.',
  deleted: 'Élément supprimé.',
  pw: 'Mot de passe modifié.',
  mail: 'Rappel envoyé par e-mail au client.',
  refund: 'Acompte remboursé au client (5 à 10 jours sur sa carte).',
};

export function adminLayout({ title, active, body, session, url, wide = false }) {
  const msg = url && MSG[url.searchParams.get('ok')];
  const err = url && url.searchParams.get('err');
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${esc(title)} · Admin ${esc(site.shortName)}</title>
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/css/admin.css?v=${ASSET_V}">
</head>
<body>
<div class="app">
  <header class="mtop">
    <a class="mtop-brand" href="/admin">${logoMark()}<span>${esc(site.shortName)}</span></a>
    <a class="btn btn-primary btn-sm" href="/admin/rdv/nouveau">${icon('plus')} RDV</a>
  </header>
  <aside class="side" id="side">
    <a class="side-brand" href="/admin">${logoMark()}<span><strong>${esc(site.shortName)}</strong><small>Gestion des centres</small></span></a>
    <nav class="side-nav">
      ${NAV.map(([u, n, ic]) => `<a href="${u}"${active === u ? ' aria-current="page"' : ''}>${icon(ic)}<span>${n}</span></a>`).join('')}
    </nav>
    <div class="side-foot">
      <a href="/" target="_blank">${icon('external')}<span>Voir le site</span></a>
      <form method="post" action="/admin/logout"><input type="hidden" name="csrf" value="${esc(session.csrf)}"><button type="submit">${icon('logout')}<span>Déconnexion</span></button></form>
    </div>
  </aside>
  <main class="main${wide ? ' main-wide' : ''}">
    ${process.env.VERCEL && !remoteEnabled ? `<div class="flash flash-warn" role="note">${icon('alert')} <span>Base de démonstration : les modifications sont effacées au redémarrage du serveur. Ajoutez la base permanente Neon (Vercel → Storage → Neon, qui pose la variable <code>DATABASE_URL</code>) puis redéployez pour tout conserver.</span></div>` : ''}
    ${msg ? `<div class="flash flash-ok" role="status">${icon('check')} ${esc(msg)}</div>` : ''}
    ${err ? `<div class="flash flash-err" role="alert">${icon('alert')} ${esc(err)}</div>` : ''}
    ${body}
  </main>
</div>
<nav class="tabbar" aria-label="Navigation">
  ${[['/admin', 'Accueil', 'dashboard'], ['/admin/agenda', 'Agenda', 'calendar'], ['/admin/rdv', 'RDV', 'list'], ['/admin/horaires', 'Horaires', 'clock']]
    .map(([u, n, ic]) => `<a href="${u}"${active === u ? ' aria-current="page"' : ''}>${icon(ic)}<span>${n}</span></a>`).join('')}
  <button type="button" class="tab-more" aria-controls="side" aria-expanded="false"${['/admin/clients', '/admin/fermetures', '/admin/tarifs', '/admin/acompte', '/admin/rappels', '/admin/google-agenda', '/admin/compte'].includes(active) ? ' aria-current="page"' : ''}>${icon('menu')}<span>Plus</span></button>
</nav>
<div class="side-backdrop" hidden></div>
<script src="/assets/js/admin.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

export function loginPage({ error = '', next = '/admin' } = {}) {
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>Connexion · Admin</title>
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/css/admin.css?v=${ASSET_V}"></head>
<body class="login-body">
<form class="login" method="post" action="/admin/login">
  <div class="login-brand">${logoMark()}<div><strong>${esc(site.shortName)}</strong><small>Espace de gestion</small></div></div>
  ${error ? `<p class="flash flash-err">${esc(error)}</p>` : ''}
  <input type="hidden" name="next" value="${esc(next)}">
  <label class="field"><span>Identifiant</span><input name="username" autocomplete="username" required autofocus></label>
  <label class="field"><span>Mot de passe</span><input name="password" type="password" autocomplete="current-password" required></label>
  <button class="btn btn-primary btn-block" type="submit">Se connecter</button>
</form>
</body></html>`;
}

const csrfField = (s) => `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
const SOURCE = { admin: 'saisi par le centre', web: 'réservé en ligne', pro: 'réservé depuis l’espace pro' };
const clientBadge = (c) => `${c.type === 'pro' ? '<span class="badge badge-pro">PRO</span> ' : ''}<a href="/admin/clients/${c.id}">${esc(c.company || `${c.last_name} ${c.first_name}`)}</a> · ${c.count} RDV, ${c.done} effectué${c.done > 1 ? 's' : ''}${c.noshow ? `, <strong class="txt-err">${c.noshow} absence${c.noshow > 1 ? 's' : ''}</strong>` : ''}${c.last ? ` · dernier passage le ${fmtDateNum(c.last)}` : ''}`;
const HSTAT = { confirmed: 'Confirmé', arrived: 'Parking', done: 'Effectué', no_show: 'Absent', cancelled: 'Annulé', pending: 'Acompte en attente' };
export function historyHtml(c) {
  const v = c.vehicles || [];
  const h = c.history || [];
  return `${v.length ? `<h3 class="form-section">Véhicules</h3><ul class="veh-list">${v.map((x) => `<li><span class="plate">${esc(x.plate)}</span> ${esc(x.vehicle || '')} <small class="muted">${x.visits} passage${x.visits > 1 ? 's' : ''}${x.due ? ` · prochain CT avant le <strong>${fmtDateNum(x.due)}</strong>` : ''}</small></li>`).join('')}</ul>` : ''}
  <h3 class="form-section">Rendez-vous</h3>
  ${h.length ? `<table class="table table-compact histo-table"><tbody>${h.map((r) => `<tr><td class="nowrap"><a href="/admin/rdv/${r.id}">${fmtDateNum(r.date)} ${r.start_time}</a></td><td><span class="plate">${esc(r.plate || '—')}</span><br><small class="muted">${esc(r.service_name)}</small></td><td class="num">${euros(r.price_cents)}${r.payment_status === 'paid' ? ' <span class="chip-paid">payé</span>' : r.deposit_status === 'paid' ? ` <span class="chip-paid">€ ${euros(r.deposit_cents)}</span>` : ''}</td><td><span class="badge badge-${r.status}">${HSTAT[r.status] || r.status}</span></td></tr>`).join('')}</tbody></table>` : '<p class="empty">Aucun rendez-vous.</p>'}`;
}
export const clientBadgeHtml = (c) => clientBadge(c);
const statusBadge = (st) => `<span class="badge badge-${st}">${STATUS[st] || st}</span>`;
/** RDV dont l'acompte en ligne est payé : couleur dédiée + pastille « € ». */
const paid = (b) => b.deposit_status === 'paid';
const paidCls = (b) => (paid(b) ? ' is-paid' : '');
const paidChip = (b) => (paid(b) ? `<span class="chip-paid" title="Acompte de ${euros(b.deposit_cents)} payé en ligne">€ ${euros(b.deposit_cents)}</span>` : '');
const centerSelect = (name, value, { all = false, required = true } = {}) =>
  `<select name="${name}"${required ? ' required' : ''}>${all ? `<option value="">${all === true ? 'Tous les centres' : all}</option>` : ''}${centerList
    .map((c) => `<option value="${c.id}"${value === c.id ? ' selected' : ''}>${esc(c.city)}</option>`).join('')}</select>`;

function statusButtons(b, s, back) {
  const opts = [['arrived', 'Parking'], ['done', 'Venu'], ['no_show', 'Pas venu'], ['confirmed', 'En attente']].filter(([k]) => k !== b.status);
  return `<form method="post" action="/admin/rdv/${b.id}/statut" class="inline-actions">${csrfField(s)}<input type="hidden" name="back" value="${esc(back)}">
    ${opts.map(([k, l]) => `<button class="btn btn-xs" name="status" value="${k}">${l}</button>`).join('')}</form>`;
}

// ------------------------------------------------------------------ Tableau de bord
export function dashboardPage({ session, url, today, kpis, todayList, week, upcomingClosures }) {
  const maxW = Math.max(1, ...week.map((d) => d.count));
  const body = `
<header class="page-head">
  <div><h1>Tableau de bord</h1><p class="muted">${esc(fmtDateLong(today))}</p></div>
  <a class="btn btn-primary" href="/admin/rdv/nouveau">${icon('plus')} Nouveau rendez-vous</a>
</header>

<section class="kpis">
  ${kpis.map((k) => `<div class="kpi"><span class="kpi-label">${k.label}</span><strong class="kpi-value">${k.value}</strong>${k.sub ? `<span class="kpi-sub">${k.sub}</span>` : ''}</div>`).join('')}
</section>

<div class="grid-2">
  <section class="panel">
    <header class="panel-head"><h2>Aujourd’hui</h2><a class="link" href="/admin/agenda">Agenda complet</a></header>
    ${todayList.length ? `<table class="table table-compact table-stack">
      <thead><tr><th>Heure</th><th class="hide-1c">Centre</th><th>Client / véhicule</th><th>Statut</th><th></th></tr></thead>
      <tbody>${todayList.map((b) => `<tr class="row-${b.status}${paidCls(b)}">
        <td class="nowrap td-time"><strong>${b.start_time}</strong></td>
        <td class="hide-1c">${esc(centers[b.center_id].city)}</td>
        <td class="td-main"><a href="/admin/rdv/${b.id}">${esc(b.last_name)} ${esc(b.first_name)}</a><br><small class="muted">${esc(b.plate)} · ${esc(b.service_name)}</small></td>
        <td class="td-status">${statusBadge(b.status)}${paidChip(b)}</td>
        <td class="nowrap td-actions">${b.status !== 'cancelled' ? statusButtons(b, session, '/admin') : ''}</td>
      </tr>`).join('')}</tbody></table>` : '<p class="empty">Aucun rendez-vous aujourd’hui.</p>'}
  </section>

  <div class="stack">
    <section class="panel">
      <header class="panel-head"><h2>7 prochains jours</h2></header>
      <div class="bars">
        ${week.map((d) => `<a class="bar" href="/admin/agenda?semaine=${d.date}" title="${d.count} RDV">
          <span class="bar-val">${d.count}</span>
          <span class="bar-fill" style="height:${Math.round((d.count / maxW) * 100)}%"></span>
          <span class="bar-lbl">${esc(fmtDateShort(d.date).split(' ').slice(0, 2).join(' '))}</span></a>`).join('')}
      </div>
    </section>
    <section class="panel">
      <header class="panel-head"><h2>Fermetures à venir</h2><a class="link" href="/admin/fermetures">Gérer</a></header>
      ${upcomingClosures.length ? `<ul class="plain-list">${upcomingClosures.map((c) => `<li><strong>${c.center_id ? esc(centers[c.center_id].city) : 'Tous'}</strong> · ${closureLabel(c)}${c.reason ? ` — ${esc(c.reason)}` : ''}</li>`).join('')}</ul>` : '<p class="empty">Aucune fermeture programmée.</p>'}
    </section>
  </div>
</div>`;
  return adminLayout({ title: 'Tableau de bord', active: '/admin', body, session, url });
}

const closureLabel = (c) =>
  `${c.date_from === c.date_to ? fmtDateNum(c.date_from) : `du ${fmtDateNum(c.date_from)} au ${fmtDateNum(c.date_to)}`}${c.start_time ? `, ${fmtHour(c.start_time)} – ${fmtHour(c.end_time)}` : ', journée entière'}`;

// ------------------------------------------------------------------ Agenda semaine
/** Icônes du bloc agenda : @ en ligne, ☎ téléphone, P espace pro, € acompte, ✓€ payé, ⓟ parking. */
const agIcons = (b) => [
  b.source === 'web' ? '<i class="agi agi-web" title="Réservé en ligne">@</i>' : b.source === 'pro' ? '<i class="agi agi-pro" title="Espace pro">PRO</i>' : '<i class="agi agi-tel" title="Pris par le centre">☎</i>',
  b.deposit_status === 'paid' ? '<i class="agi agi-dep" title="Acompte payé">€</i>' : '',
  b.payment_status === 'paid' ? '<i class="agi agi-paid" title="Payé">✓€</i>' : '',
  b.status === 'arrived' ? '<i class="agi agi-park" title="Véhicule au parking">P</i>' : '',
].join('');
const agTip = (b) => [
  `${b.start_time} – ${b.end_time}`,
  `${b.last_name} ${b.first_name}`.trim(),
  b.vehicle || '', b.plate || '',
  `${b.service_name} · ${euros(b.price_cents)}${b.payment_status === 'paid' ? ' (payé)' : b.deposit_status === 'paid' ? ` (acompte ${euros(b.deposit_cents)} payé)` : ''}`,
  b.phone || '', b.po_number ? `BC ${b.po_number}` : '', b.notes ? `« ${b.notes.slice(0, 80)} »` : '',
].filter(Boolean).join('\n');

export function agendaPage({ session, url, centerId, monday, days, lanes, step, today }) {
  // days: [{ date, periods:[{start,end}], closures:[], bookings:[{..., lane}] }]
  const allPeriods = days.flatMap((d) => d.periods);
  const dayStart = allPeriods.length ? Math.min(...allPeriods.map((p) => toMin(p.start_time))) : 8 * 60;
  const dayEnd = allPeriods.length ? Math.max(...allPeriods.map((p) => toMin(p.end_time))) : 18 * 60;
  const gs = Math.floor(dayStart / 60) * 60;
  const ge = Math.ceil(dayEnd / 60) * 60;
  const unit = 15;
  const rows = (ge - gs) / unit;
  const row = (t) => Math.round((toMin(t) - gs) / unit) + 1;
  const hours = [];
  for (let t = gs; t < ge; t += 60) hours.push(t);
  const todayIso = today;

  const col = (d) => `
    <div class="ag-day${d.date === todayIso ? ' is-today' : ''}">
      <div class="ag-day-head"><strong>${DAY_NAMES[isoWeekday(d.date) - 1]}</strong><span>${fmtDateNum(d.date).slice(0, 5)}</span><small>${d.bookings.filter((b) => b.status !== 'cancelled').length} RDV</small></div>
      <div class="ag-grid" style="grid-template-rows:repeat(${rows}, var(--slot-h));grid-template-columns:repeat(${lanes}, 1fr)">
        ${d.periods.map((p) => `<div class="ag-open" style="grid-row:${row(p.start_time)} / ${row(p.end_time)};grid-column:1 / -1"></div>`).join('')}
        ${d.periods.flatMap((p) => {
          const cells = [];
          for (let t = toMin(p.start_time); t < toMin(p.end_time); t += step) {
            cells.push(`<a class="ag-add" href="/admin/rdv/nouveau?centre=${centerId}&date=${d.date}&time=${fromMin(t)}" style="grid-row:${row(fromMin(t))} / span ${Math.max(1, step / unit)};grid-column:1 / -1" title="Ajouter un RDV à ${fromMin(t)}"><span>+ ${fromMin(t)}</span></a>`);
          }
          return cells;
        }).join('')}
        ${d.closures.map((c) => `<div class="ag-closed" style="grid-row:${c.start_time ? row(c.start_time) : 1} / ${c.start_time ? row(c.end_time) : rows + 1};grid-column:1 / -1"><span>${esc(c.reason || 'Fermé')}</span></div>`).join('')}
        ${d.bookings.filter((b) => b.status !== 'cancelled').map((b) => `<a class="ag-bk ag-${b.status}${b.source === 'admin' ? ' ag-phone' : ''}${paidCls(b)}" data-tip="${esc(agTip(b))}" href="/admin/rdv/${b.id}" style="grid-row:${row(b.start_time)} / ${row(b.end_time)};grid-column:${b.col + 1};--svc:${esc(b.service_color || '#9aa3ad')}">
          <strong>${agIcons(b)}${esc(b.last_name)} ${esc(b.first_name)}</strong><span>${esc(b.vehicle || b.service_name)}</span><span class="ag-plate">${esc(b.plate)} · ${euros(b.price_cents)}</span></a>`).join('')}
      </div>
    </div>`;

  const prev = addDays(monday, -7);
  const next = addDays(monday, 7);
  const qs = (m) => `?centre=${centerId}&semaine=${m}`;
  const body = `
<header class="page-head">
  <div><h1>Agenda</h1><p class="muted">Semaine du ${esc(fmtDateLong(monday))}</p></div>
  <form class="toolbar" method="get" action="/admin/agenda">
    <div class="seg-links"${centerList.length > 1 ? '' : ' hidden'}>${centerList.map((c) => `<a href="?centre=${c.id}&semaine=${monday}"${c.id === centerId ? ' aria-current="true"' : ''}>${esc(c.city)}</a>`).join('')}</div>
    <a class="btn btn-icon" href="${qs(prev)}" aria-label="Semaine précédente">${icon('chevronL')}</a>
    <a class="btn" href="?centre=${centerId}">Aujourd’hui</a>
    <a class="btn btn-icon" href="${qs(next)}" aria-label="Semaine suivante">${icon('chevronR')}</a>
    <input type="hidden" name="centre" value="${centerId}">
    <input type="date" name="semaine" value="${monday}" class="input-sm" data-autosubmit aria-label="Aller à la date">
  </form>
</header>
<p class="legend hide-mobile"><span class="lg lg-confirmed"></span>Confirmé (web) <i class="agi agi-web">@</i> en ligne <i class="agi agi-tel">☎</i> centre <i class="agi agi-pro">PRO</i> espace pro <i class="agi agi-park">P</i> parking <i class="agi agi-paid">✓€</i> payé <span class="lg lg-paid"></span>Acompte payé <span class="lg lg-pending"></span>Acompte en attente <span class="lg lg-phone"></span>Pris par téléphone <span class="lg lg-done"></span>Effectué <span class="lg lg-no_show"></span>Absent <span class="lg lg-closed"></span>Fermeture · ${lanes} ligne${lanes > 1 ? 's' : ''} de contrôle · cliquez sur un créneau vide pour ajouter un RDV</p>
<div class="agenda" style="--rows:${rows}">
  <div class="ag-times">
    <div class="ag-day-head"></div>
    <div class="ag-times-grid" style="grid-template-rows:repeat(${rows}, var(--slot-h))">
      ${hours.map((t) => `<span style="grid-row:${(t - gs) / unit + 1} / span 4">${fmtHour(fromMin(t))}</span>`).join('')}
    </div>
  </div>
  <div class="ag-days">${days.map(col).join('')}</div>
</div>
<div class="ag-mobile">
  <nav class="ag-chips" aria-label="Jours de la semaine">
    ${days.map((d) => {
      const n = d.bookings.filter((b) => b.status !== 'cancelled').length;
      return `<a href="#j-${d.date}" class="ag-chip${d.date === todayIso ? ' is-today' : ''}${!d.periods.length ? ' is-closed' : ''}"><small>${DAY_NAMES[isoWeekday(d.date) - 1].slice(0, 3)}</small><strong>${Number(d.date.slice(8))}</strong><span>${n} RDV</span></a>`;
    }).join('')}
  </nav>
  ${days.map((d) => {
    const list = d.bookings.filter((b) => b.status !== 'cancelled');
    const closedAll = d.closures.find((c) => !c.start_time);
    return `<section class="ag-mday${d.date === todayIso ? ' is-today' : ''}" id="j-${d.date}">
      <header><h2>${DAY_NAMES[isoWeekday(d.date) - 1]} ${fmtDateNum(d.date).slice(0, 5)}${d.date === todayIso ? ' <span class="badge badge-confirmed">Aujourd’hui</span>' : ''}</h2>
        <small class="muted">${!d.periods.length ? 'Fermé' : closedAll ? `Fermé — ${esc(closedAll.reason || 'fermeture')}` : d.periods.map((p) => `${fmtHour(p.start_time)}–${fmtHour(p.end_time)}`).join(' · ')}</small></header>
      ${d.closures.filter((c) => c.start_time).map((c) => `<p class="ag-mclosed">${icon('ban')} ${fmtHour(c.start_time)}–${fmtHour(c.end_time)} · ${esc(c.reason || 'Indisponible')}</p>`).join('')}
      ${list.length ? `<ul class="ag-mlist">${list.map((b) => `<li><a class="ag-mitem ag-${b.status}${b.source === 'admin' ? ' ag-phone' : ''}${paidCls(b)}" href="/admin/rdv/${b.id}">
        <span class="ag-mtime">${b.start_time}<small>${b.end_time}</small></span>
        <span class="ag-minfo"><strong>${agIcons(b)}${esc(b.last_name)} ${esc(b.first_name)}</strong><small>${esc(b.vehicle || b.service_name)} · <span class="plate">${esc(b.plate) || '—'}</span> · ${euros(b.price_cents)}</small></span>
        <span class="ag-mbadges">${statusBadge(b.status)}${paidChip(b)}</span></a></li>`).join('')}</ul>` : `<p class="empty">${d.periods.length && !closedAll ? 'Aucun rendez-vous.' : ''}</p>`}
      ${d.periods.length && !closedAll ? `<a class="btn btn-block ag-madd" href="/admin/rdv/nouveau?centre=${centerId}&date=${d.date}">${icon('plus')} Ajouter un RDV ce jour</a>` : ''}
    </section>`;
  }).join('')}
</div>`;
  return adminLayout({ title: 'Agenda', active: '/admin/agenda', body, session, url, wide: true });
}

// ------------------------------------------------------------------ Liste RDV
export function bookingsListPage({ session, url, rows, total, page, pages, filters }) {
  const qs = new URLSearchParams(filters);
  const body = `
<header class="page-head">
  <div><h1>Rendez-vous</h1><p class="muted">${total} résultat${total > 1 ? 's' : ''}</p></div>
  <div class="head-actions">
    <a class="btn" href="/admin/rdv.csv?${qs}">${icon('download')} Export CSV</a>
    <a class="btn btn-primary" href="/admin/rdv/nouveau">${icon('plus')} Nouveau</a>
  </div>
</header>
<form class="filters panel" method="get">
  <label class="field"><span>Recherche</span><input name="q" value="${esc(filters.q)}" placeholder="Nom, téléphone, immatriculation, réf."></label>
  <label class="field"><span>Centre</span>${centerSelect('centre', filters.centre, { all: true, required: false })}</label>
  <label class="field"><span>Statut</span><select name="statut"><option value="">Tous</option>${Object.entries(STATUS).map(([k, l]) => `<option value="${k}"${filters.statut === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <label class="field"><span>Du</span><input type="date" name="du" value="${esc(filters.du)}"></label>
  <label class="field"><span>Au</span><input type="date" name="au" value="${esc(filters.au)}"></label>
  <div class="filters-actions"><button class="btn btn-primary" type="submit">Filtrer</button><a class="btn" href="/admin/rdv">Réinitialiser</a></div>
</form>
<section class="panel panel-flush">
  ${rows.length ? `<div class="table-wrap"><table class="table table-stack table-list">
    <thead><tr><th>Date</th><th class="hide-1c">Centre</th><th>Client</th><th>Véhicule</th><th>Prestation</th><th class="num">Prix</th><th>Statut</th><th>Source</th></tr></thead>
    <tbody>${rows.map((b) => `<tr class="row-${b.status}${paidCls(b)} row-link" data-href="/admin/rdv/${b.id}">
      <td class="nowrap td-time"><a href="/admin/rdv/${b.id}"><strong>${fmtDateNum(b.date)}</strong> ${b.start_time}</a><br><small class="muted">${esc(b.ref)}</small></td>
      <td class="hide-1c">${esc(centers[b.center_id].city)}</td>
      <td class="td-main">${esc(b.last_name)} ${esc(b.first_name)}<br><small class="muted">${esc(b.phone)}</small></td>
      <td data-label="Véhicule"><span class="plate">${esc(b.plate) || '—'}</span>${b.vehicle ? `<br><small class="muted">${esc(b.vehicle)}</small>` : ''}</td>
      <td data-label="Prestation">${esc(b.service_name)}</td>
      <td class="num" data-label="Prix">${euros(b.price_cents)}</td>
      <td class="td-status">${statusBadge(b.status)}${paidChip(b)}</td>
      <td data-label="Source"><small>${b.source === 'admin' ? 'Téléphone' : 'Web'}</small></td>
    </tr>`).join('')}</tbody></table></div>` : '<p class="empty">Aucun rendez-vous ne correspond à ces critères.</p>'}
</section>
${pages > 1 ? `<nav class="pager">${Array.from({ length: pages }, (_, i) => i + 1).map((p) => {
    qs.set('page', p);
    return `<a href="?${qs}"${p === page ? ' aria-current="page"' : ''}>${p}</a>`;
  }).join('')}</nav>` : ''}`;
  return adminLayout({ title: 'Rendez-vous', active: '/admin/rdv', body, session, url });
}

// ------------------------------------------------------------------ Fiche RDV
/** Prestations groupées par catégorie, avec couleur, prix et durée (data-* lus par admin.js). */
function serviceOptions(services, selected) {
  const groups = new Map();
  for (const s of services) {
    const cat = s.category || 'Autres';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(s);
  }
  return [...groups].map(([cat, list]) => `<optgroup label="${esc(cat)}">${list.map((s) => `<option value="${s.id}" data-price="${(s.price_cents / 100).toFixed(2).replace('.', ',')}" data-duration="${s.duration_min}" data-color="${esc(s.color || '#9aa3ad')}"${selected === s.id ? ' selected' : ''}>${esc(s.name)} — ${euros(s.price_cents)} · ${s.duration_min} min${s.visibility === 'admin' ? ' · admin' : s.visibility === 'pro' ? ' · pro' : ''}${s.active ? '' : ' (désactivée)'}</option>`).join('')}</optgroup>`).join('');
}

const PRESENCE = [['no_show', 'Pas venu'], ['confirmed', 'En attente'], ['arrived', 'Parking'], ['done', 'Venu']];

export function bookingFormPage({ session, url, b, services, error, isNew, client = null, lanes = 1 }) {
  const svc = services.find((s) => s.id === b.service_id) || services[0];
  const endDefault = b.end_time || (b.start_time && svc ? fromMin(toMin(b.start_time) + svc.duration_min) : '');
  const presence = PRESENCE.some(([k]) => k === b.status) ? b.status : 'confirmed';
  const body = `
<header class="page-head">
  <div>
    <p class="muted"><a href="/admin/agenda?centre=${esc(b.center_id || centerList[0].id)}${b.date ? `&semaine=${b.date}` : ''}">${icon('chevronL', 'ic ic-sm')} Agenda</a></p>
    <h1>${isNew ? 'Nouveau rendez-vous' : `Rendez-vous ${esc(b.ref)}`}</h1>
    ${isNew ? '' : `<p class="muted">${b.gcal_error ? `<span class="badge badge-warn" title="${esc(b.gcal_error)}">Google Agenda : échec</span> · ` : b.gcal_synced_at ? '<span class="badge badge-done">Dans Google Agenda</span> · ' : ''}${statusBadge(b.status)}${paidChip(b)} · créé le ${esc(new Date(b.created_at + 'Z').toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }))} · ${SOURCE[b.source] || 'réservé en ligne'}</p>`}
  </div>
  ${isNew ? '' : `<a class="btn" href="/rendez-vous/gerer/${esc(b.token)}" target="_blank">${icon('external')} Page client</a>`}
</header>
${error ? `<div class="flash flash-err" role="alert">${icon('alert')} ${esc(error)}</div>` : ''}
<form method="post" class="panel form-panel rdv-form" action="${isNew ? '/admin/rdv/nouveau' : `/admin/rdv/${b.id}`}" id="rdv-form">
  ${csrfField(session)}
  <input type="hidden" name="client_id" value="${esc(b.client_id || '')}" id="client-id">
  <div class="rdv-grid">
    <div class="rdv-col">
      <h2 class="form-section">Créneau et prestation</h2>
      <div class="form-grid form-grid-3">
        <label class="field"><span>Date</span><input type="date" name="date" value="${esc(b.date)}" required></label>
        <label class="field"><span>De</span><input type="time" name="time" value="${esc(b.start_time)}" step="300" required id="f-start"></label>
        <label class="field"><span>À</span><input type="time" name="end" value="${esc(endDefault)}" step="300" id="f-end"></label>
      </div>
      <label class="field svc-field" style="--svc:${esc(svc?.color || '#9aa3ad')}"><span>Prestation</span><select name="prestation" required id="f-service">${serviceOptions(services, b.service_id)}</select></label>
      <div class="form-grid form-grid-2">
        <label class="field"${centerList.length > 1 ? '' : ' hidden'}><span>Centre</span>${centerSelect('centre', b.center_id)}</label>
        <label class="field"><span>Ligne destinée</span><select name="lane"><option value="">Automatique</option>${Array.from({ length: lanes }, (_, i) => `<option value="${i + 1}"${Number(b.lane) === i + 1 ? ' selected' : ''}>Ligne ${i + 1}</option>`).join('')}</select></label>
      </div>
      <h2 class="form-section">Véhicule</h2>
      <div class="vehicle-chips" id="vehicle-chips" hidden></div>
      <div class="form-grid form-grid-2">
        <label class="field"><span>Immatriculation</span><input name="plate" value="${esc(b.plate)}" maxlength="12" class="input-plate" id="f-plate"></label>
        <label class="field"><span>Énergie</span><select name="fuel" id="f-fuel"><option value="">—</option>${FUELS.map((f) => `<option${b.fuel === f ? ' selected' : ''}>${f}</option>`).join('')}</select></label>
        <label class="field field-span-2"><span>Marque / modèle</span><input name="vehicle" value="${esc(b.vehicle)}" maxlength="80" id="f-vehicle"></label>
        <label class="field field-span-2"><span>Commentaire</span><textarea name="notes" rows="3" maxlength="500">${esc(b.notes)}</textarea></label>
      </div>
      <label class="check"><input type="checkbox" name="force" value="1"> Forcer même si le créneau est complet ou hors horaires</label>
    </div>

    <div class="rdv-col">
      <div class="tabs tabs-inline" role="tablist">
        <button type="button" role="tab" class="tab" aria-selected="true" data-tab="infos">Informations client</button>
        <button type="button" role="tab" class="tab" aria-selected="false" data-tab="histo">Historique client <span class="tab-count" id="histo-count"${client?.count ? '' : ' hidden'}>${client?.count || ''}</span></button>
      </div>
      <div data-panel="infos">
        <div class="client-search">
          <label class="field"><span>Avec</span><input type="search" id="client-q" placeholder="Rechercher : nom, prénom, téléphone, e-mail ou immatriculation" autocomplete="off" value="${client ? esc(`${client.last_name} ${client.first_name}`.trim()) : ''}"></label>
          <div class="client-results" id="client-results" hidden></div>
          <p class="small muted" id="client-badge">${client ? clientBadge(client) : 'Nouveau client : remplissez les champs ci-dessous, la fiche sera créée à l’enregistrement.'}</p>
        </div>
        <div class="form-grid form-grid-2">
          <label class="field"><span>Nom</span><input name="last_name" value="${esc(b.last_name)}" required maxlength="60" id="f-last"></label>
          <label class="field"><span>Prénom</span><input name="first_name" value="${esc(b.first_name)}" maxlength="60" id="f-first"></label>
          <label class="field"><span>Mobile</span><input name="phone" type="tel" value="${esc(b.phone)}" maxlength="20" id="f-phone"></label>
          <label class="field"><span>E-mail</span><input name="email" type="email" value="${esc(b.email)}" maxlength="120" id="f-email"></label>
        </div>
      </div>
      <div data-panel="histo" hidden><div id="histo">${client ? historyHtml(client) : '<p class="empty">Sélectionnez un client pour voir son historique.</p>'}</div></div>
    </div>
  </div>

  <div class="rdv-bar">
    <label class="field"><span>Statut de paiement</span><select name="payment_status"><option value="unpaid"${b.payment_status !== 'paid' ? ' selected' : ''}>Non payé</option><option value="paid"${b.payment_status === 'paid' ? ' selected' : ''}>Payé</option></select></label>
    <label class="field"><span>Prix (€)</span><input name="price" inputmode="decimal" value="${b.price_cents ? (b.price_cents / 100).toFixed(2).replace('.', ',') : (svc ? (svc.price_cents / 100).toFixed(2).replace('.', ',') : '')}" id="f-price" required></label>
    <label class="field"><span>Code promo</span><input name="promo_code" value="${esc(b.promo_code || '')}" maxlength="30"></label>
    <label class="field"><span>Bon de commande</span><input name="po_number" value="${esc(b.po_number || '')}" maxlength="40"></label>
    <fieldset class="presence"><legend class="sr">Présence</legend>
      ${PRESENCE.map(([k, l]) => `<label class="pres pres-${k}"><input type="radio" name="status" value="${k}"${presence === k ? ' checked' : ''}><span>${k === presence ? icon('check', 'ic ic-sm') : ''}${l}</span></label>`).join('')}
      ${isNew ? '' : `<label class="pres pres-cancelled"><input type="radio" name="status" value="cancelled"${b.status === 'cancelled' ? ' checked' : ''}><span>Annulé</span></label>`}
    </fieldset>
    <div class="form-actions rdv-actions">
      <a class="btn" href="/admin/agenda?centre=${esc(b.center_id || centerList[0].id)}${b.date ? `&semaine=${b.date}` : ''}">Annuler</a>
      <button class="btn btn-primary" type="submit">Enregistrer</button>
    </div>
  </div>
</form>
${isNew || !b.deposit_status ? '' : `<section class="panel mail-panel deposit-panel">
  <div><strong>${icon('card')} Acompte en ligne : ${euros(b.deposit_cents)}</strong>
    <p class="small muted">${{ pending: 'Paiement en attente (créneau bloqué 35 min).', unpaid: 'Non payé : le créneau a été libéré.', paid: `Payé le ${esc(new Date(String(b.paid_at).replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }))} · reste ${euros(b.price_cents - b.deposit_cents)} à encaisser au centre.`, refunded: 'Remboursé au client.', kept: 'Conservé (annulation tardive ou absence).' }[b.deposit_status] || ''}${b.stripe_payment_intent ? ` <a href="https://dashboard.stripe.com/payments/${esc(b.stripe_payment_intent)}" target="_blank" rel="noopener">Voir dans Stripe</a>` : ''}</p></div>
  ${b.deposit_status === 'paid' ? `<div class="mail-actions">
    <form method="post" action="/admin/rdv/${b.id}/conserver">${csrfField(session)}<button class="btn" type="submit">Marquer conservé</button></form>
    <form method="post" action="/admin/rdv/${b.id}/rembourser" data-confirm="Rembourser ${euros(b.deposit_cents)} sur la carte du client ?">${csrfField(session)}<button class="btn btn-danger-ghost" type="submit">Rembourser</button></form>
  </div>` : ''}
</section>`}
${isNew || b.status !== 'confirmed' ? '' : `<form method="post" action="/admin/rdv/${b.id}/rappel" class="panel mail-panel" data-confirm="Envoyer un rappel par e-mail à ${esc(b.email || 'ce client')} ?">
  ${csrfField(session)}
  <div><strong>${icon('mail')} Rappel par e-mail</strong><p class="small muted">${b.email ? `Envoie au client un rappel de ce rendez-vous à ${esc(b.email)}.` : 'Aucune adresse e-mail pour ce client : ajoutez-la ci-dessus pour envoyer un rappel.'}</p></div>
  <div class="mail-actions"><a class="btn" href="/admin/rappels/apercu?type=rdv&id=${b.id}" target="_blank">Aperçu</a><button class="btn btn-primary" type="submit"${b.email ? '' : ' disabled'}>Envoyer le rappel</button></div>
</form>`}
${isNew ? '' : `<form method="post" action="/admin/rdv/${b.id}/supprimer" class="danger-zone" data-confirm="Supprimer définitivement ce rendez-vous ? Préférez le statut « Annulé » pour garder une trace.">
  ${csrfField(session)}<button class="btn btn-danger-ghost" type="submit">Supprimer définitivement</button>
</form>`}`;
  return adminLayout({ title: isNew ? 'Nouveau rendez-vous' : `RDV ${b.ref}`, active: '/admin/rdv', body, session, url });
}

// ------------------------------------------------------------------ Horaires
export function schedulePage({ session, url, data }) {
  const timeIn = (name, v) => `<input type="time" name="${name}" value="${esc(v || '')}" step="300" class="input-sm">`;
  const body = `
<header class="page-head"><div><h1>Horaires et capacité</h1><p class="muted">Ces réglages définissent les créneaux proposés en ligne. Les rendez-vous existants ne sont pas modifiés.</p></div></header>
${data.map(({ center, row, week }) => `
<form method="post" class="panel form-panel" action="/admin/horaires/${center.id}">
  ${csrfField(session)}
  <header class="panel-head"><h2>${esc(center.name)}</h2>
    <label class="switch"><input type="checkbox" name="online" value="1"${row.online ? ' checked' : ''}><span>Réservation en ligne active</span></label>
  </header>
  <div class="form-grid form-grid-4">
    <label class="field"><span>Lignes de contrôle (RDV simultanés)</span><input type="number" name="lanes" min="1" max="6" value="${row.lanes}"></label>
    <label class="field"><span>Pas entre deux créneaux</span><select name="slot_step">${[10, 15, 20, 30, 45, 60].map((n) => `<option value="${n}"${row.slot_step === n ? ' selected' : ''}>${n} min</option>`).join('')}</select></label>
    <label class="field"><span>Délai minimum avant RDV</span><select name="min_notice_hours">${[0, 1, 2, 3, 4, 12, 24, 48].map((n) => `<option value="${n}"${row.min_notice_hours === n ? ' selected' : ''}>${n ? `${n} h` : 'Aucun'}</option>`).join('')}</select></label>
    <label class="field"><span>Réservation jusqu’à</span><select name="max_days_ahead">${[14, 30, 45, 60, 90, 120, 180].map((n) => `<option value="${n}"${row.max_days_ahead === n ? ' selected' : ''}>${n} jours</option>`).join('')}</select></label>
  </div>
  <div class="table-wrap"><table class="table sched table-stack">
    <thead><tr><th>Jour</th><th>Ouvert</th><th>Matin</th><th>Après-midi</th></tr></thead>
    <tbody>${week.map((d) => {
      const [p1, p2] = d.raw;
      return `<tr data-day>
        <th scope="row">${d.day}</th>
        <td class="td-switch"><label class="switch switch-sm"><input type="checkbox" name="d${d.weekday}_open" value="1"${d.raw.length ? ' checked' : ''}><span class="sr">Ouvert le ${d.day}</span></label></td>
        <td class="nowrap" data-label="Matin">${timeIn(`d${d.weekday}_a1`, p1?.start_time || '08:00')} – ${timeIn(`d${d.weekday}_a2`, p1?.end_time || '12:00')}</td>
        <td class="nowrap" data-label="Après-midi">${timeIn(`d${d.weekday}_b1`, p2?.start_time || '')} – ${timeIn(`d${d.weekday}_b2`, p2?.end_time || '')} <small class="muted hint-cont">vide = journée continue</small></td>
      </tr>`;
    }).join('')}</tbody>
  </table></div>
  <div class="form-actions"><button class="btn btn-primary" type="submit">Enregistrer ${esc(center.city)}</button></div>
</form>`).join('')}`;
  return adminLayout({ title: 'Horaires', active: '/admin/horaires', body, session, url });
}

// ------------------------------------------------------------------ Fermetures
export function closuresPage({ session, url, upcoming, past, today }) {
  const row = (c, del = true) => `<tr>
    <td class="hide-1c">${c.center_id ? esc(centers[c.center_id].city) : '<strong>Tous</strong>'}</td>
    <td class="td-main"><strong>${closureLabel(c)}</strong></td>
    <td data-label="Motif">${esc(c.reason) || '<span class="muted">—</span>'}</td>
    <td class="num">${c.affected ? `<a class="badge badge-warn" href="/admin/rdv?statut=confirmed&du=${c.date_from}&au=${c.date_to}${c.center_id ? `&centre=${c.center_id}` : ''}">${c.affected} RDV à prévenir</a>` : ''}</td>
    <td class="num">${del ? `<form method="post" action="/admin/fermetures/${c.id}/supprimer" data-confirm="Supprimer cette fermeture ?">${csrfField(session)}<button class="btn btn-xs btn-danger-ghost">Supprimer</button></form>` : ''}</td>
  </tr>`;
  const body = `
<header class="page-head"><div><h1>Fermetures et indisponibilités</h1><p class="muted">Jours fériés, congés, formation, maintenance d’une ligne… Les créneaux concernés disparaissent de la réservation en ligne.</p></div></header>
<form method="post" class="panel form-panel" action="/admin/fermetures">
  ${csrfField(session)}
  <h2 class="form-section">Ajouter une fermeture</h2>
  <div class="form-grid form-grid-4">
    <label class="field"><span>Centre</span>${centerSelect('centre', '', { all: 'Tous les centres', required: false })}</label>
    <label class="field"><span>Du</span><input type="date" name="du" value="${today}" required></label>
    <label class="field"><span>Au</span><input type="date" name="au" value="${today}" required></label>
    <label class="field"><span>Motif</span><input name="reason" maxlength="80" placeholder="Jour férié, congés…"></label>
  </div>
  <div class="form-grid form-grid-4">
    <label class="field"><span>De (optionnel)</span><input type="time" name="debut" step="300"></label>
    <label class="field"><span>À (optionnel)</span><input type="time" name="fin" step="300"></label>
  </div>
  <p class="small muted">Laissez les heures vides pour fermer la journée entière. Avec des heures, seule cette plage est bloquée (chaque jour de la période).</p>
  <div class="form-actions"><button class="btn btn-primary" type="submit">Ajouter</button></div>
</form>
<section class="panel panel-flush">
  <header class="panel-head"><h2>À venir</h2></header>
  ${upcoming.length ? `<div class="table-wrap"><table class="table table-stack"><thead><tr><th class="hide-1c">Centre</th><th>Période</th><th>Motif</th><th></th><th></th></tr></thead><tbody>${upcoming.map((c) => row(c)).join('')}</tbody></table></div>` : '<p class="empty">Aucune fermeture programmée.</p>'}
</section>
${past.length ? `<details class="panel"><summary>Fermetures passées (${past.length})</summary><div class="table-wrap"><table class="table table-stack"><tbody>${past.map((c) => row(c)).join('')}</tbody></table></div></details>` : ''}`;
  return adminLayout({ title: 'Fermetures', active: '/admin/fermetures', body, session, url });
}

// ------------------------------------------------------------------ Tarifs
export function servicesPage({ session, url, services }) {
  const durations = [15, 20, 30, 45, 60, 75, 90, 120];
  const body = `
<header class="page-head"><div><h1>Tarifs et prestations</h1><p class="muted">Les prix sont mis à jour immédiatement sur le site (pages tarifs, centres, données Google). Les RDV déjà pris conservent leur prix.</p></div></header>
<form method="post" class="panel panel-flush" action="/admin/tarifs">
  ${csrfField(session)}
  <div class="table-wrap"><table class="table svc table-stack">
    <thead><tr><th>Ordre</th><th>Prestation</th><th>Catégorie / couleur</th><th>Prix TTC (€)</th><th>Durée</th><th>Visible par</th><th>Active</th></tr></thead>
    <tbody>${services.map((s) => `<tr>
      <td data-label="Ordre d’affichage"><input type="number" name="${s.id}__sort" value="${s.sort}" class="input-xs" min="0" max="99"></td>
      <td class="td-main"><input name="${s.id}__name" value="${esc(s.name)}" maxlength="60" required class="input-strong"><textarea name="${s.id}__description" rows="2" maxlength="240">${esc(s.description)}</textarea><small class="muted">Code : ${esc(s.id)}</small></td>
      <td data-label="Catégorie"><input name="${s.id}__category" value="${esc(s.category || '')}" list="cats" maxlength="60" class="input-cat"> <input type="color" name="${s.id}__color" value="${esc(s.color || '#9aa3ad')}" class="input-color" aria-label="Couleur"></td>
      <td data-label="Prix TTC (€)"><input name="${s.id}__price" value="${(s.price_cents / 100).toFixed(2).replace('.', ',')}" inputmode="decimal" class="input-sm" required></td>
      <td data-label="Durée"><select name="${s.id}__duration">${durations.map((d) => `<option value="${d}"${s.duration_min === d ? ' selected' : ''}>${d} min</option>`).join('')}</select></td>
      <td data-label="Visible par"><select name="${s.id}__visibility">${Object.entries(VISIBILITY).map(([k, l]) => `<option value="${k}"${(s.visibility || 'public') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></td>
      <td data-label="Active"><label class="switch switch-sm"><input type="checkbox" name="${s.id}__active" value="1"${s.active ? ' checked' : ''}><span class="sr">Active</span></label></td>
    </tr>`).join('')}</tbody>
  </table></div>
  <datalist id="cats">${CATEGORIES.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
  <div class="form-actions form-actions-pad"><button class="btn btn-primary" type="submit">Enregistrer les tarifs</button><span class="small muted">« Pros + admin » : tarifs négociés visibles dans l’espace pro (ex. contrôle Renault). « Admin uniquement » : offres saisies par le centre (ex. offre exceptionnelle).</span></div>
</form>
<form method="post" class="panel form-panel" action="/admin/tarifs/ajouter">
  ${csrfField(session)}
  <h2 class="form-section">Ajouter une prestation</h2>
  <div class="form-grid form-grid-4">
    <label class="field"><span>Nom</span><input name="name" required maxlength="60" placeholder="Ex. Véhicule de société"></label>
    <label class="field"><span>Prix TTC (€)</span><input name="price" required inputmode="decimal" placeholder="79,00"></label>
    <label class="field"><span>Durée</span><select name="duration">${durations.map((d) => `<option value="${d}"${d === 45 ? ' selected' : ''}>${d} min</option>`).join('')}</select></label>
    <label class="field"><span>Description</span><input name="description" maxlength="240"></label>
    <label class="field"><span>Catégorie</span><input name="category" list="cats" value="Contrôle technique périodique" maxlength="60"></label>
    <label class="field"><span>Couleur</span><input type="color" name="color" value="#e8d44d" class="input-color"></label>
    <label class="field"><span>Visible par</span><select name="visibility">${Object.entries(VISIBILITY).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label>
  </div>
  <div class="form-actions"><button class="btn" type="submit">${icon('plus')} Ajouter</button></div>
</form>`;
  return adminLayout({ title: 'Tarifs', active: '/admin/tarifs', body, session, url });
}

// ------------------------------------------------------------------ Compte
export function accountPage({ session, url, username, error }) {
  const body = `
<header class="page-head"><div><h1>Compte</h1><p class="muted">Connecté en tant que <strong>${esc(username)}</strong></p></div></header>
${error ? `<div class="flash flash-err">${esc(error)}</div>` : ''}
<form method="post" class="panel form-panel form-narrow" action="/admin/compte">
  ${csrfField(session)}
  <h2 class="form-section">Changer le mot de passe</h2>
  <label class="field"><span>Mot de passe actuel</span><input type="password" name="current" autocomplete="current-password" required></label>
  <label class="field"><span>Nouveau mot de passe (10 caractères minimum)</span><input type="password" name="next" autocomplete="new-password" minlength="10" required></label>
  <label class="field"><span>Confirmation</span><input type="password" name="confirm" autocomplete="new-password" minlength="10" required></label>
  <div class="form-actions"><button class="btn btn-primary" type="submit">Mettre à jour</button></div>
</form>`;
  return adminLayout({ title: 'Compte', active: '/admin/compte', body, session, url });
}

// ------------------------------------------------------------------ Google Agenda
export function googlePage({ session, url, status, stats, lastErrors, feedUrl, result }) {
  const step = (n, t, d) => `<li><span class="step-n">${n}</span><div><strong>${t}</strong><p>${d}</p></div></li>`;
  const body = `
<header class="page-head"><div><h1>Google Agenda</h1><p class="muted">Chaque rendez-vous (réservé en ligne ou saisi ici) est ajouté, mis à jour ou retiré automatiquement de l’agenda Google du centre.</p></div></header>
${result?.ok ? `<div class="flash flash-ok" role="status">${icon('check')} ${esc(result.ok)}</div>` : ''}
${result?.error ? `<div class="flash flash-err" role="alert">${icon('alert')} ${esc(result.error)}</div>` : ''}

<section class="panel">
  <header class="panel-head"><h2>Synchronisation en temps réel</h2>
    ${status.configured ? '<span class="badge badge-done">Activée</span>' : '<span class="badge badge-cancelled">Non configurée</span>'}</header>
  ${status.configured ? `
  <dl class="kv">
    <div><dt>Agenda</dt><dd>${esc(status.calendarId)}</dd></div>
    <div><dt>Compte de service</dt><dd><code>${esc(status.serviceEmail)}</code></dd></div>
    <div><dt>RDV à venir</dt><dd>${stats.total || 0} · ${stats.synced || 0} synchronisés${stats.errors ? ` · <strong class="txt-err">${stats.errors} en échec</strong>` : ''}</dd></div>
  </dl>
  <form method="post" class="form-actions">
    <input type="hidden" name="csrf" value="${esc(session.csrf)}">
    <button class="btn" name="action" value="test">${icon('check')} Tester la connexion</button>
    <button class="btn btn-primary" name="action" value="sync">${icon('calendar')} Synchroniser tous les RDV à venir</button>
  </form>
  ${lastErrors.length ? `<h3 class="form-section">Dernières erreurs</h3><ul class="plain-list">${lastErrors.map((e) => `<li><strong>${esc(e.ref)}</strong> (${esc(fmtDateNum(e.date))} ${esc(e.start_time)}) — ${esc(e.gcal_error)}</li>`).join('')}</ul>` : ''}
  <p class="small muted">Couleurs dans Google Agenda : turquoise avec « € » = acompte payé, bleu = réservé en ligne, violet = pris par téléphone, vert = effectué, orange = absent. Les RDV annulés ou supprimés sont retirés de l’agenda.</p>
  ` : `
  <p>Pour activer la synchronisation, il faut créer une fois un « compte de service » Google (gratuit) et lui donner accès à l’agenda du centre :</p>
  <ol class="setup-steps">
    ${step(1, 'Créer un projet Google Cloud', 'Sur <a href="https://console.cloud.google.com/" target="_blank" rel="noopener">console.cloud.google.com</a>, avec le compte Google du centre : « Nouveau projet », nom « Idéal CT ».')}
    ${step(2, 'Activer l’API Google Calendar', 'Menu « API et services » → « Bibliothèque » → rechercher <em>Google Calendar API</em> → « Activer ».')}
    ${step(3, 'Créer un compte de service et sa clé', '« API et services » → « Identifiants » → « Créer des identifiants » → « Compte de service ». Puis, dans ce compte : onglet « Clés » → « Ajouter une clé » → JSON. Un fichier .json est téléchargé.')}
    ${step(4, 'Partager l’agenda avec ce compte', 'Dans Google Agenda (ordinateur) : paramètres de l’agenda du centre → « Partager avec des personnes » → ajouter l’adresse <code>…@….iam.gserviceaccount.com</code> du compte de service avec le droit « Apporter des modifications aux événements ».')}
    ${step(5, 'Renseigner Vercel', 'Projet Vercel → Settings → Environment Variables : <code>GOOGLE_SERVICE_ACCOUNT_JSON</code> = tout le contenu du fichier .json (type « Sensitive ») et <code>GOOGLE_CALENDAR_ID</code> = l’identifiant de l’agenda (ex. idealct68@gmail.com, visible dans « Intégrer l’agenda »). Puis redéployer.')}
  </ol>`}
</section>

<section class="panel">
  <header class="panel-head"><h2>Abonnement (sans configuration)</h2><span class="badge badge-confirmed">Disponible</span></header>
  <p>Alternative immédiate : abonnez Google Agenda, l’iPhone ou Outlook à ce lien privé. Les RDV y apparaissent en lecture seule ; Google le rafraîchit toutes les quelques heures (la synchronisation ci-dessus est instantanée).</p>
  <div class="copy-row"><input readonly value="${esc(feedUrl)}" id="feed-url" aria-label="Lien d’abonnement"><button class="btn" type="button" data-copy="#feed-url">Copier</button></div>
  <p class="small muted">Google Agenda → « Autres agendas » → « + » → « À partir de l’URL ». Ce lien donne accès aux noms et téléphones des clients : ne le partagez pas.</p>
</section>`;
  return adminLayout({ title: 'Google Agenda', active: '/admin/google-agenda', body, session, url });
}

// ------------------------------------------------------------------ Rappels e-mail
export function remindersPage({ session, url, date, days, rdv, due, log, status, cron, auto, lastRun }) {
  const tab = url.searchParams.get('tab') || 'rdv';
  const sent = url.searchParams.get('sent');
  const tabs = [['rdv', 'Rappels de RDV', rdv.filter((b) => !b.reminded && b.email).length], ['echeances', 'Échéances', due.filter((b) => !b.reminded && !b.booked && !b.optedOut && b.email).length], ['journal', 'Historique', 0]];
  const preview = (type, id) => `<a class="btn btn-xs" href="/admin/rappels/apercu?type=${type}&id=${id}" target="_blank">Aperçu</a>`;

  const rdvTab = `
  <form method="get" class="toolbar mail-filter"><input type="hidden" name="tab" value="rdv">
    <label class="field"><span>Rendez-vous du</span><input type="date" name="date" value="${date}" data-autosubmit></label>
  </form>
  <form method="post" action="/admin/rappels" class="panel panel-flush">
    ${csrfField(session)}<input type="hidden" name="action" value="rdv"><input type="hidden" name="date" value="${date}"><input type="hidden" name="ids" value="${rdv.map((b) => b.id).join(',')}">
    <header class="panel-head"><h2>${rdv.length} RDV confirmé${rdv.length > 1 ? 's' : ''} le ${esc(fmtDateLong(date))}</h2>
      ${rdv.length ? '<label class="check check-all"><input type="checkbox" data-check-all> Tout sélectionner</label>' : ''}</header>
    ${rdv.length ? `<div class="table-wrap"><table class="table table-stack mail-table"><tbody>${rdv.map((b) => `<tr>
      <td class="td-time"><label class="check"><input type="checkbox" name="sel_${b.id}" value="1"${!b.email ? ' disabled' : !b.reminded ? ' checked' : ''}></label></td>
      <td class="td-main"><a href="/admin/rdv/${b.id}"><strong>${b.start_time}</strong> ${esc(b.last_name)} ${esc(b.first_name)}</a><br><small class="muted">${esc(b.email || 'pas d’e-mail')} · ${esc(b.service_name)}</small></td>
      <td class="td-status">${!b.email ? '<span class="badge badge-cancelled">Sans e-mail</span>' : b.reminded ? '<span class="badge badge-done">Rappel envoyé</span>' : '<span class="badge badge-confirmed">À envoyer</span>'}</td>
      <td class="td-actions">${preview('rdv', b.id)}</td></tr>`).join('')}</tbody></table></div>
    <div class="form-actions form-actions-pad"><button class="btn btn-primary" type="submit"${status.configured ? '' : ' disabled'}>${icon('mail')} Envoyer les rappels sélectionnés</button></div>`
    : '<p class="empty">Aucun rendez-vous confirmé ce jour-là.</p>'}
  </form>
`;

  const dueTab = `
  <form method="get" class="toolbar mail-filter"><input type="hidden" name="tab" value="echeances">
    <label class="field"><span>Échéance dans les</span><select name="jours" data-autosubmit>${[30, 45, 60, 90].map((n) => `<option value="${n}"${n === days ? ' selected' : ''}>${n} prochains jours</option>`).join('')}</select></label>
  </form>
  <form method="post" action="/admin/rappels" class="panel panel-flush">
    ${csrfField(session)}<input type="hidden" name="action" value="echeance"><input type="hidden" name="jours" value="${days}">
    <header class="panel-head"><h2>${due.length} véhicule${due.length > 1 ? 's' : ''} à recontrôler</h2>
      ${due.length ? '<label class="check check-all"><input type="checkbox" data-check-all> Tout sélectionner</label>' : ''}</header>
    ${due.length ? `<div class="table-wrap"><table class="table table-stack mail-table"><tbody>${due.map((b) => {
      const blocked = !b.email || b.optedOut;
      const badge = !b.email ? '<span class="badge badge-cancelled">Sans e-mail</span>' : b.optedOut ? '<span class="badge badge-cancelled">Désinscrit</span>'
        : b.booked ? '<span class="badge badge-done">Déjà réservé</span>' : b.reminded ? '<span class="badge badge-done">Rappel envoyé</span>' : '<span class="badge badge-warn">À relancer</span>';
      return `<tr>
      <td class="td-time"><label class="check"><input type="checkbox" name="sel_${b.id}" value="1"${blocked ? ' disabled' : !b.reminded && !b.booked ? ' checked' : ''}></label></td>
      <td class="td-main"><strong><span class="plate">${esc(b.plate)}</span> avant le ${esc(fmtDateNum(b.due))}</strong><br><small class="muted">${esc(b.last_name)} ${esc(b.first_name)} · ${esc(b.email || 'pas d’e-mail')} · dernier contrôle le ${esc(fmtDateNum(b.date))}</small></td>
      <td class="td-status">${badge}</td>
      <td class="td-actions">${b.email ? preview('echeance', b.id) : ''}</td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="form-actions form-actions-pad"><button class="btn btn-primary" type="submit"${status.configured ? '' : ' disabled'}>${icon('mail')} Envoyer les rappels d’échéance</button></div>`
    : '<p class="empty">Aucun véhicule contrôlé chez vous n’arrive à échéance sur cette période.</p>'}
  </form>
  <p class="small muted">${auto.echeance ? `Envoi automatique actif : chaque véhicule reçoit sa relance ${auto.days} jours avant l’échéance. ` : ''}Calcul : dernier contrôle « Effectué » + 2 ans (5 ans pour un véhicule de collection). Chaque e-mail contient un lien de désinscription ; les clients peuvent aussi refuser ce rappel en réservant.</p>`;

  const logTab = `<section class="panel panel-flush">
    ${log.length ? `<div class="table-wrap"><table class="table table-stack"><thead><tr><th>Date</th><th>Type</th><th>Destinataire</th><th>Statut</th></tr></thead><tbody>${log.map((l) => `<tr>
      <td class="td-time"><small>${esc(new Date(l.created_at + 'Z').toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }))}</small></td>
      <td class="td-main"><strong>${esc(KIND_LABEL[l.kind] || l.kind)}</strong>${l.ref ? ` · <a href="/admin/rdv/${l.booking_id}">${esc(l.ref)}</a>` : ''}<br><small class="muted">${esc(l.email)}</small>${l.error ? `<br><small class="txt-err">${esc(l.error)}</small>` : ''}</td>
      <td class="td-status">${l.status === 'sent' ? '<span class="badge badge-done">Envoyé</span>' : '<span class="badge badge-warn">Échec</span>'}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="empty">Aucun e-mail envoyé pour le moment.</p>'}
  </section>`;

  const body = `
<header class="page-head"><div><h1>Rappels par e-mail</h1><p class="muted">Rappel de rendez-vous la veille, relance avant l’échéance du prochain contrôle, confirmation automatique des réservations.</p></div></header>
${sent ? `<div class="flash flash-ok" role="status">${icon('check')} ${esc(sent)} e-mail${Number(sent) > 1 ? 's' : ''} envoyé${Number(sent) > 1 ? 's' : ''}.</div>` : ''}
${status.configured ? '' : `<div class="panel setup-mail">
  <h2>${icon('alert')} Envoi d’e-mails à activer</h2>
  <p>Les listes ci-dessous fonctionnent déjà ; pour envoyer, créez un compte gratuit chez <a href="https://www.brevo.com/fr/" target="_blank" rel="noopener">Brevo</a> (français, 300 e-mails/jour gratuits) ou <a href="https://resend.com" target="_blank" rel="noopener">Resend</a>, vérifiez le domaine expéditeur, puis ajoutez dans Vercel :</p>
  <ul class="plain-list">
    <li><code>BREVO_API_KEY</code> (ou <code>RESEND_API_KEY</code>) : la clé API, en type « Sensitive »</li>
    <li><code>MAIL_FROM</code> : ex. <code>Idéal CT 68 &lt;rdv@controletechnique-colmar.fr&gt;</code></li>
    <li><code>CRON_SECRET</code> : une longue chaîne aléatoire, pour l’envoi automatique quotidien</li>
  </ul>
</div>`}
${autoPanel({ session, status, cron, auto, lastRun })}
<nav class="tabs" aria-label="Rappels">${tabs.map(([k, l, n]) => `<a href="?tab=${k}&date=${date}&jours=${days}"${tab === k ? ' aria-current="page"' : ''}>${l}${n ? ` <span class="tab-count">${n}</span>` : ''}</a>`).join('')}</nav>
${tab === 'echeances' ? dueTab : tab === 'journal' ? logTab : rdvTab}`;
  return adminLayout({ title: 'Rappels e-mail', active: '/admin/rappels', body, session, url });
}
const KIND_LABEL = { confirmation: 'Confirmation de RDV', rappel_rdv: 'Rappel de RDV', echeance: 'Rappel d’échéance' };

function autoPanel({ session, status, cron, auto, lastRun }) {
  const running = status.configured && cron;
  const state = !status.configured ? ['badge-cancelled', 'En attente de la configuration e-mail'] : !cron ? ['badge-warn', 'CRON_SECRET manquant'] : (auto.rdv || auto.echeance) ? ['badge-done', 'Actif'] : ['badge-cancelled', 'Désactivé'];
  const last = lastRun ? `Dernier passage : ${esc(new Date(lastRun.at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }))} — ${lastRun.rdv.sent} rappel(s) de RDV, ${lastRun.echeance.sent} relance(s) d’échéance${lastRun.rdv.failed + lastRun.echeance.failed ? `, ${lastRun.rdv.failed + lastRun.echeance.failed} échec(s)` : ''}.` : 'Aucun passage pour le moment.';
  return `<form method="post" action="/admin/rappels/auto" class="panel auto-panel">
  <input type="hidden" name="csrf" value="${esc(session.csrf)}">
  <header class="panel-head"><h2>${icon('clock')} Envoi automatique</h2><span class="badge ${state[0]}">${state[1]}</span></header>
  <div class="auto-grid">
    <label class="switch"><input type="checkbox" name="auto_rdv" value="1"${auto.rdv ? ' checked' : ''}><span>Rappel de RDV <small class="muted">— chaque jour vers 17 h, aux clients du lendemain</small></span></label>
    <label class="switch"><input type="checkbox" name="auto_echeance" value="1"${auto.echeance ? ' checked' : ''}><span>Relance d’échéance <small class="muted">— envoyée</small>
      <select name="echeance_days" class="input-inline">${[15, 21, 30, 45, 60].map((n) => `<option value="${n}"${auto.days === n ? ' selected' : ''}>${n} jours</option>`).join('')}</select>
      <small class="muted">avant la date limite du prochain contrôle</small></span></label>
  </div>
  <p class="small muted">${running ? last : !status.configured ? 'Les envois partiront automatiquement dès que le service d’e-mail sera configuré (voir ci-dessous).' : 'Ajoutez <code>CRON_SECRET</code> dans Vercel pour déclencher le passage quotidien.'} Chaque client ne reçoit qu’un rappel par RDV et qu’une relance par échéance ; les désinscrits et les clients ayant déjà repris RDV sont exclus.</p>
  <div class="form-actions">
    <button class="btn btn-primary" type="submit" name="action" value="save">Enregistrer</button>
    <button class="btn" type="submit" name="action" value="run"${status.configured ? '' : ' disabled'} data-confirm-click="Lancer maintenant l’envoi automatique (rappels de demain et relances d’échéance) ?">Lancer l’envoi maintenant</button>
  </div>
</form>`;
}

// ------------------------------------------------------------------ Acompte en ligne
export function depositPage({ session, url, settings, stripe, stats }) {
  const active = settings.enabled && stripe.configured;
  const body = `
<header class="page-head"><div><h1>Acompte en ligne</h1><p class="muted">Pour limiter les rendez-vous non honorés, le client paie un acompte par carte pour bloquer son créneau. Il est déduit du prix au centre.</p></div></header>
<form method="post" class="panel form-panel">
  ${csrfField(session)}
  <header class="panel-head"><h2>Réglages</h2>${active ? `<span class="badge badge-done">Actif${stripe.test ? ' (mode test)' : ''}</span>` : settings.enabled ? '<span class="badge badge-warn">En attente de Stripe</span>' : '<span class="badge badge-cancelled">Désactivé</span>'}</header>
  <label class="switch"><input type="checkbox" name="enabled" value="1"${settings.enabled ? ' checked' : ''}><span>Acompte en ligne activé</span></label>
  <div class="form-grid form-grid-3" style="margin-top:14px">
    <label class="field"><span>Particuliers : acompte demandé</span><select name="mode"><option value="over_limit"${settings.mode === 'over_limit' ? ' selected' : ''}>au-delà d’un nombre de RDV à venir</option><option value="always"${settings.mode === 'always' ? ' selected' : ''}>à chaque rendez-vous</option></select></label>
    <label class="field"><span>Nombre de RDV à venir sans acompte</span><input type="number" name="limit" min="1" max="20" value="${settings.limit}"></label>
    <div class="field"><span>Professionnels</span><p class="small muted" style="margin:8px 0 0">Jamais d’acompte, nombre de RDV illimité (fiche client « Professionnel »).</p></div>
    <label class="field"><span>Montant de l’acompte (€)</span><input name="amount" inputmode="decimal" value="${(settings.cents / 100).toFixed(2).replace('.', ',')}" required></label>
    <label class="field"><span>Remboursé si annulation au moins</span><select name="refund_hours">${[0, 12, 24, 48, 72].map((h) => `<option value="${h}"${settings.refundHours === h ? ' selected' : ''}>${h ? `${h} h avant le RDV` : 'jusqu’à l’heure du RDV'}</option>`).join('')}</select></label>
  </div>
  <p class="small muted">Le RDV reste « Acompte en attente » pendant le paiement (créneau bloqué 35 min), puis passe « Confirmé ». Annulation dans le délai : remboursement automatique ; au-delà ou en cas d’absence : acompte conservé. Les RDV saisis dans l’admin (téléphone) ne demandent pas d’acompte.</p>
  <div class="form-actions"><button class="btn btn-primary" type="submit">Enregistrer</button></div>
</form>
<section class="panel">
  <header class="panel-head"><h2>30 derniers jours</h2></header>
  <div class="kpis kpis-3">
    <div class="kpi"><span class="kpi-label">Acomptes payés</span><strong class="kpi-value">${stats.paid || 0}</strong><span class="kpi-sub">${euros(stats.paid_cents || 0)} encaissés en ligne</span></div>
    <div class="kpi"><span class="kpi-label">Conservés</span><strong class="kpi-value">${stats.kept || 0}</strong><span class="kpi-sub">${euros(stats.kept_cents || 0)} (annulations tardives, absences)</span></div>
    <div class="kpi"><span class="kpi-label">Remboursés / non payés</span><strong class="kpi-value">${stats.refunded || 0} / ${stats.unpaid || 0}</strong><span class="kpi-sub">créneaux libérés automatiquement</span></div>
  </div>
</section>
<section class="panel">
  <header class="panel-head"><h2>Compte Stripe</h2>${stripe.configured ? `<span class="badge badge-done">Connecté${stripe.test ? ' · test' : ''}</span>` : '<span class="badge badge-cancelled">Non configuré</span>'}</header>
  ${stripe.configured && stripe.webhook ? '<p>Paiements et webhook configurés. Les virements vers le compte bancaire du centre se gèrent dans le tableau de bord Stripe.</p>' : `
  <ol class="setup-steps">
    <li><span class="step-n">1</span><div><strong>Créer le compte Stripe du centre</strong><p>Sur <a href="https://dashboard.stripe.com/register" target="_blank" rel="noopener">stripe.com</a> (SIRET, IBAN). Frais : environ 1,5 % + 0,25 € par paiement par carte européenne.</p></div></li>
    <li><span class="step-n">2</span><div><strong>Copier la clé secrète</strong><p>Développeurs → Clés API → « Clé secrète » (sk_live_…, ou sk_test_… pour essayer).</p></div></li>
    <li><span class="step-n">3</span><div><strong>Créer le webhook</strong><p>Développeurs → Webhooks → « Ajouter une destination » : URL <code>${esc(stripe.webhookUrl)}</code>, événements <code>checkout.session.completed</code>, <code>checkout.session.expired</code>, <code>checkout.session.async_payment_succeeded</code>, <code>checkout.session.async_payment_failed</code>. Copier le « secret de signature » (whsec_…).</p></div></li>
    <li><span class="step-n">4</span><div><strong>Renseigner Vercel</strong><p>Variables <code>STRIPE_SECRET_KEY</code> et <code>STRIPE_WEBHOOK_SECRET</code> (type « Sensitive »), puis redéployer.</p></div></li>
  </ol>`}
</section>`;
  return adminLayout({ title: 'Acompte en ligne', active: '/admin/acompte', body, session, url });
}

// ------------------------------------------------------------------ Clients
export function clientsPage({ session, url, rows, q, type }) {
  const body = `
<header class="page-head">
  <div><h1>Clients</h1><p class="muted">${rows.length} fiche${rows.length > 1 ? 's' : ''}${rows.length === 200 ? ' (200 premières)' : ''} · créées automatiquement à chaque rendez-vous</p></div>
  <div class="head-actions"><a class="btn" href="/admin/clients/nouveau?type=pro">${icon('plus')} Client pro</a><a class="btn btn-primary" href="/admin/rdv/nouveau">${icon('plus')} Nouveau RDV</a></div>
</header>
<form class="filters panel filters-clients" method="get">
  <label class="field"><span>Recherche</span><input name="q" value="${esc(q)}" placeholder="Nom, société, téléphone, e-mail, immatriculation"></label>
  <label class="field"><span>Type</span><select name="type"><option value="">Tous</option>${Object.entries(CLIENT_TYPES).map(([k, l]) => `<option value="${k}"${type === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
  <div class="filters-actions"><button class="btn btn-primary" type="submit">Filtrer</button><a class="btn" href="/admin/clients">Réinitialiser</a></div>
</form>
<section class="panel panel-flush">
  ${rows.length ? `<div class="table-wrap"><table class="table table-stack">
    <thead><tr><th>Client</th><th>Contact</th><th>Véhicules</th><th class="num">RDV</th><th>Dernier passage</th></tr></thead>
    <tbody>${rows.map((c) => `<tr class="row-link" data-href="/admin/clients/${c.id}">
      <td class="td-main"><a href="/admin/clients/${c.id}"><strong>${esc(c.company || `${c.last_name} ${c.first_name}`)}</strong></a>${c.type === 'pro' ? ' <span class="badge badge-pro">PRO</span>' : ''}${c.pro_access ? ' <span class="badge badge-done">accès en ligne</span>' : ''}${c.company ? `<br><small class="muted">${esc(`${c.last_name} ${c.first_name}`)}</small>` : ''}</td>
      <td data-label="Contact">${esc(c.phone)}<br><small class="muted">${esc(c.email)}</small></td>
      <td data-label="Véhicules">${(c.plates || '').split(',').filter(Boolean).slice(0, 4).map((p) => `<span class="plate">${esc(p)}</span>`).join(' ')}</td>
      <td class="num" data-label="RDV">${c.n}${c.noshow ? ` <small class="txt-err">(${c.noshow} abs.)</small>` : ''}</td>
      <td data-label="Dernier passage">${c.last ? fmtDateNum(c.last) : '—'}</td>
    </tr>`).join('')}</tbody></table></div>` : '<p class="empty">Aucun client trouvé.</p>'}
</section>`;
  return adminLayout({ title: 'Clients', active: '/admin/clients', body, session, url });
}

export function clientPage({ session, url, c, summary, history, password }) {
  const isNew = !c.id;
  const body = `
<header class="page-head">
  <div><p class="muted"><a href="/admin/clients">${icon('chevronL', 'ic ic-sm')} Clients</a></p>
    <h1>${isNew ? 'Nouveau client' : esc(c.company || `${c.last_name} ${c.first_name}`)} ${c.type === 'pro' ? '<span class="badge badge-pro">PRO</span>' : ''}</h1>
    ${summary ? `<p class="muted">${summary.count} RDV · ${summary.done} effectué${summary.done > 1 ? 's' : ''}${summary.noshow ? ` · <strong class="txt-err">${summary.noshow} absence${summary.noshow > 1 ? 's' : ''}</strong>` : ''}${summary.last ? ` · dernier passage le ${fmtDateNum(summary.last)}` : ''}</p>` : ''}</div>
  ${isNew ? '' : `<a class="btn btn-primary" href="/admin/rdv/nouveau?client=${c.id}">${icon('plus')} Nouveau RDV pour ce client</a>`}
</header>
${password ? `<div class="flash flash-ok" role="status">${icon('check')} <span>Accès espace pro créé. Communiquez au client : <strong>${esc(c.email)}</strong> / mot de passe <code class="pw">${esc(password)}</code> — adresse : <code>${esc(site.baseUrl)}/pro</code>. Ce mot de passe ne sera plus affiché.</span></div>` : ''}
<div class="grid-2">
  <form method="post" action="/admin/clients/${c.id || 'nouveau'}" class="panel form-panel">
    ${csrfField(session)}
    <h2 class="form-section">Fiche</h2>
    <div class="form-grid form-grid-2">
      <label class="field"><span>Type de client</span><select name="type" id="c-type">${Object.entries(CLIENT_TYPES).map(([k, l]) => `<option value="${k}"${c.type === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Société</span><input name="company" value="${esc(c.company)}" maxlength="80" placeholder="Garage, concession, flotte…"></label>
      <label class="field"><span>Nom</span><input name="last_name" value="${esc(c.last_name)}" maxlength="60"></label>
      <label class="field"><span>Prénom</span><input name="first_name" value="${esc(c.first_name)}" maxlength="60"></label>
      <label class="field"><span>Mobile</span><input name="phone" type="tel" value="${esc(c.phone)}" maxlength="20"></label>
      <label class="field"><span>E-mail</span><input name="email" type="email" value="${esc(c.email)}" maxlength="120"></label>
      <label class="field field-span-2"><span>Adresse</span><input name="address" value="${esc(c.address)}" maxlength="200"></label>
      <label class="field field-span-2"><span>Notes internes</span><textarea name="notes" rows="3" maxlength="1000">${esc(c.notes)}</textarea></label>
    </div>
    <label class="check"><input type="checkbox" name="deposit_exempt" value="1"${c.deposit_exempt ? ' checked' : ''}> Jamais d’acompte pour ce client (client de confiance)</label>
    <div class="pro-box">
      <h2 class="form-section">Espace pro en ligne</h2>
      <label class="switch"><input type="checkbox" name="pro_access" value="1"${c.pro_access ? ' checked' : ''}><span>Accès à l’espace pro (réservation illimitée, sans acompte)</span></label>
      ${c.pro_access ? `<label class="check" style="margin-top:10px"><input type="checkbox" name="new_password" value="1"> Générer un nouveau mot de passe</label>` : '<p class="small muted">Le type doit être « Professionnel » et l’e-mail renseigné : un mot de passe provisoire sera généré à l’enregistrement.</p>'}
    </div>
    <div class="form-actions"><button class="btn btn-primary" type="submit">Enregistrer</button></div>
  </form>
  <section class="panel">${summary ? historyHtml({ ...summary, history }) : '<p class="empty">L’historique apparaîtra après le premier rendez-vous.</p>'}</section>
</div>`;
  return adminLayout({ title: isNew ? 'Nouveau client' : (c.company || c.last_name || 'Client'), active: '/admin/clients', body, session, url });
}
