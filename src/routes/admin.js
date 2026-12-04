import crypto from 'node:crypto';
import { centers, centerList, STATUS } from '../config.js';
import { db, tx, getService, getCenterRow, listServices, scheduleFor, bookingsOn, closuresOn, newRef, newToken, verifyPassword, hashPassword } from '../db.js';
import { html, redirect, send, readBody, parseForm, parseCookies, rateLimited, clientIp } from '../http.js';
import * as V from '../views/admin.js';
import { syncBooking, removeEventSafe, gcalStatus, testConnection, syncUpcoming, feedKey } from '../gcal.js';
import { site } from '../config.js';
import * as M from '../mail.js';
import * as Pay from '../payments.js';
import * as C from '../clients.js';
import { validateBooking } from './public.js';
import { weekHours, fits } from '../slots.js';
import { parisNow, isDate, isTime, addDays, mondayOf, toMin, fromMin, euros } from '../time.js';

const SESSION_TTL = 12 * 3600 * 1000;
const SECURE = process.env.NODE_ENV === 'production';
const cookie = (v, maxAge) => `ct_admin=${v}; Path=/admin; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${SECURE ? '; Secure' : ''}`;

function getSession(req) {
  const token = parseCookies(req.headers.cookie).ct_admin;
  if (!token) return null;
  const s = db.prepare('SELECT s.*, a.username FROM sessions s JOIN admins a ON a.id = s.admin_id WHERE token = ?').get(token);
  if (!s || s.expires_at < Date.now()) return null;
  return s;
}

/** Enveloppe : authentification + CSRF + lecture du formulaire. */
function guard(handler) {
  return async (req, res, ctx) => {
    const session = getSession(req);
    if (!session) return redirect(res, `/admin/login?next=${encodeURIComponent(ctx.url.pathname + ctx.url.search)}`);
    let form = {};
    if (req.method === 'POST') {
      form = parseForm(await readBody(req));
      const a = Buffer.from(String(form.csrf || ''));
      const b = Buffer.from(session.csrf);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return send(res, 403, 'Jeton de sécurité invalide. Rechargez la page.', { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    C.ensureServiceMeta();
    return handler(req, res, { ...ctx, session, form });
  };
}

const parsePrice = (s) => {
  const n = Number(String(s).replace(/\s|€/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n < 10000 ? Math.round(n * 100) : null;
};

const BOOKING_SELECT = 'SELECT b.*, s.name AS service_name, s.color AS service_color FROM bookings b JOIN services s ON s.id = b.service_id';

export function adminRoutes(r) {
  // ---------------- Connexion ----------------
  r.get('/admin/login', (req, res, { url }) => {
    if (getSession(req)) return redirect(res, '/admin');
    html(res, V.loginPage({ next: url.searchParams.get('next') || '/admin' }));
  });

  r.post('/admin/login', async (req, res) => {
    const f = parseForm(await readBody(req));
    const next = /^\/admin(\/|$|\?)/.test(f.next || '') ? f.next : '/admin';
    if (rateLimited('login:' + clientIp(req), 8, 15 * 60 * 1000)) {
      return html(res, V.loginPage({ error: 'Trop de tentatives. Réessayez dans 15 minutes.', next }), 429);
    }
    const a = db.prepare('SELECT * FROM admins WHERE username = ?').get(String(f.username || '').trim());
    if (!a || !verifyPassword(String(f.password || ''), a.pass_hash)) {
      return html(res, V.loginPage({ error: 'Identifiant ou mot de passe incorrect.', next }), 401);
    }
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
    db.prepare('INSERT INTO sessions (token, admin_id, csrf, expires_at) VALUES (?, ?, ?, ?)')
      .run(token, a.id, crypto.randomBytes(24).toString('base64url'), Date.now() + SESSION_TTL);
    redirect(res, next, 303, { 'Set-Cookie': cookie(token, SESSION_TTL / 1000) });
  });

  r.post('/admin/logout', guard((req, res, { session }) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(session.token);
    redirect(res, '/admin/login', 303, { 'Set-Cookie': cookie('', 0) });
  }));

  // ---------------- Tableau de bord ----------------
  r.get('/admin', guard((req, res, { session, url }) => {
    Pay.expirePending();
    const { date: today } = parisNow();
    const monday = mondayOf(today);
    const sunday = addDays(monday, 6);
    const todayList = db.prepare(`${BOOKING_SELECT} WHERE b.date = ? ORDER BY b.start_time, b.center_id`).all(today);
    const active = todayList.filter((b) => b.status !== 'cancelled');
    const weekRows = db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(price_cents), 0) AS ca FROM bookings WHERE date BETWEEN ? AND ? AND status != 'cancelled'").get(monday, sunday);
    const doneWeek = db.prepare("SELECT COALESCE(SUM(price_cents), 0) AS ca FROM bookings WHERE date BETWEEN ? AND ? AND status = 'done'").get(monday, sunday);
    const noShow = db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE date BETWEEN ? AND ? AND status = 'no_show'").get(addDays(today, -30), today);

    // Taux de remplissage du jour : minutes réservées / minutes disponibles (× lignes)
    let cap = 0;
    let used = 0;
    for (const c of centerList) {
      const row = getCenterRow(c.id);
      if (closuresOn(c.id, today).some((x) => !x.start_time)) continue;
      const periods = scheduleFor(c.id).filter((p) => p.weekday === ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1);
      cap += periods.reduce((s, p) => s + toMin(p.end_time) - toMin(p.start_time), 0) * row.lanes;
      used += active.filter((b) => b.center_id === c.id).reduce((s, b) => s + toMin(b.end_time) - toMin(b.start_time), 0);
    }
    const perCenter = centerList.map((c) => `${c.city} ${active.filter((b) => b.center_id === c.id).length}`).join(' · ');

    const kpis = [
      { label: 'RDV aujourd’hui', value: active.length, sub: perCenter },
      { label: 'Remplissage du jour', value: cap ? `${Math.round((used / cap) * 100)} %` : '—', sub: cap ? `${Math.round(used / 60)} h réservées sur ${Math.round(cap / 60)} h` : 'Centres fermés' },
      { label: 'RDV cette semaine', value: weekRows.n, sub: `${euros(weekRows.ca)} prévus` },
      { label: 'Encaissé cette semaine', value: euros(doneWeek.ca), sub: `${noShow.n} absence${noShow.n > 1 ? 's' : ''} sur 30 jours` },
    ];
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = addDays(today, i);
      return { date: d, count: db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE date = ? AND status != 'cancelled'").get(d).n };
    });
    const upcomingClosures = db.prepare('SELECT * FROM closures WHERE date_to >= ? ORDER BY date_from LIMIT 5').all(today);
    html(res, V.dashboardPage({ session, url, today, kpis, todayList, week, upcomingClosures }));
  }));

  // ---------------- Agenda ----------------
  r.get('/admin/agenda', guard((req, res, { session, url }) => {
    const centerId = centers[url.searchParams.get('centre')] ? url.searchParams.get('centre') : centerList[0].id;
    const { date: today } = parisNow();
    const pick = url.searchParams.get('semaine');
    const monday = mondayOf(isDate(pick) ? pick : today);
    const row = getCenterRow(centerId);
    const sched = scheduleFor(centerId);
    let days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      const bookings = db.prepare(`${BOOKING_SELECT} WHERE b.center_id = ? AND b.date = ? ORDER BY b.start_time, b.id`).all(centerId, date);
      return { date, periods: sched.filter((p) => p.weekday === i + 1), closures: closuresOn(centerId, date), bookings: assignLanes(bookings, row.lanes) };
    });
    // Le dimanche n'est affiché que s'il y a des horaires ou des RDV
    if (!days[6].periods.length && !days[6].bookings.some((b) => b.status !== 'cancelled')) days = days.slice(0, 6);
    const lanes = Math.max(row.lanes, ...days.flatMap((d) => d.bookings.map((b) => b.col + 1)), 1);
    html(res, V.agendaPage({ session, url, centerId, monday, days, lanes, step: row.slot_step, today }));
  }));

  // ---------------- Liste ----------------
  const listQuery = (url) => {
    const f = {
      q: (url.searchParams.get('q') || '').trim(),
      centre: centers[url.searchParams.get('centre')] ? url.searchParams.get('centre') : '',
      statut: STATUS[url.searchParams.get('statut')] ? url.searchParams.get('statut') : '',
      du: isDate(url.searchParams.get('du')) ? url.searchParams.get('du') : '',
      au: isDate(url.searchParams.get('au')) ? url.searchParams.get('au') : '',
    };
    const where = [];
    const args = [];
    if (f.q) {
      where.push("(b.last_name LIKE ? OR b.first_name LIKE ? OR b.phone LIKE ? OR replace(b.plate, '-', '') LIKE ? OR b.ref LIKE ? OR b.email LIKE ?)");
      const like = `%${f.q}%`;
      args.push(like, like, `%${f.q.replace(/\s/g, '')}%`, `%${f.q.replace(/[-\s]/g, '').toUpperCase()}%`, like, like);
    }
    if (f.centre) { where.push('b.center_id = ?'); args.push(f.centre); }
    if (f.statut) { where.push('b.status = ?'); args.push(f.statut); }
    if (f.du) { where.push('b.date >= ?'); args.push(f.du); }
    if (f.au) { where.push('b.date <= ?'); args.push(f.au); }
    return { f, sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
  };

  r.get('/admin/rdv', guard((req, res, { session, url }) => {
    const { f, sql, args } = listQuery(url);
    const total = db.prepare(`SELECT COUNT(*) AS n FROM bookings b ${sql}`).get(...args).n;
    const per = 50;
    const pages = Math.max(1, Math.ceil(total / per));
    const page = Math.min(pages, Math.max(1, Number(url.searchParams.get('page')) || 1));
    const order = f.du || f.au || f.q ? 'b.date, b.start_time' : 'b.date DESC, b.start_time DESC';
    const rows = db.prepare(`${BOOKING_SELECT} ${sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...args, per, (page - 1) * per);
    html(res, V.bookingsListPage({ session, url, rows, total, page, pages, filters: f }));
  }));

  r.get('/admin/rdv.csv', guard((req, res, { url }) => {
    const { sql, args } = listQuery(url);
    const rows = db.prepare(`${BOOKING_SELECT} ${sql} ORDER BY b.date, b.start_time`).all(...args);
    const cols = ['ref', 'date', 'start_time', 'center_id', 'service_name', 'price', 'status', 'last_name', 'first_name', 'phone', 'email', 'plate', 'vehicle', 'fuel', 'source', 'notes'];
    const cell = (v) => {
      let s = String(v ?? '');
      if (/^[=+\-@]/.test(s)) s = `'${s}`; // évite l'injection de formules dans Excel
      return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = '﻿' + [cols.join(';'), ...rows.map((b) => cols.map((c) => cell(c === 'price' ? (b.price_cents / 100).toFixed(2).replace('.', ',') : c === 'status' ? STATUS[b.status] : b[c])).join(';'))].join('\r\n');
    send(res, 200, csv, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="rendez-vous-${parisNow().date}.csv"` });
  }));

  // ---------------- Création / édition ----------------
  r.get('/admin/rdv/nouveau', guard((req, res, { session, url }) => {
    const q = url.searchParams;
    const b = {
      center_id: centers[q.get('centre')] ? q.get('centre') : centerList[0].id,
      service_id: 'vl', date: isDate(q.get('date')) ? q.get('date') : parisNow().date, start_time: isTime(q.get('time')) ? q.get('time') : '',
      first_name: '', last_name: '', phone: '', email: '', plate: '', vehicle: '', fuel: '', notes: '', status: 'confirmed', price_cents: 0,
    };
    const client = q.get('client') ? clientFull(Number(q.get('client'))) : null;
    if (client) Object.assign(b, { client_id: client.id, last_name: client.last_name || client.company, first_name: client.first_name, phone: client.phone, email: client.email });
    html(res, V.bookingFormPage({ session, url, b, services: listServices(true), isNew: true, client, lanes: getCenterRow(b.center_id).lanes }));
  }));

  r.post('/admin/rdv/nouveau', guard(async (req, res, { session, url, form }) => {
    const result = saveBooking(null, form);
    if (result.id) await syncBooking(result.id);
    if (result.error) return html(res, V.bookingFormPage({ session, url, b: formToBooking(form), services: listServices(true), isNew: true, error: result.error, client: form.client_id ? clientFull(Number(form.client_id)) : null, lanes: getCenterRow(form.centre)?.lanes || 1 }), 422);
    redirect(res, `/admin/agenda?centre=${form.centre}&semaine=${form.date}&ok=created`);
  }));

  r.get('/admin/rdv/:id', guard((req, res, { session, url, params }) => {
    const b = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(Number(params.id));
    if (!b) return redirect(res, '/admin/rdv?err=' + encodeURIComponent('Rendez-vous introuvable.'));
    C.linkOrphans();
    const fresh = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(b.id);
    html(res, V.bookingFormPage({ session, url, b: fresh, services: listServices(true), isNew: false, client: fresh.client_id ? clientFull(fresh.client_id) : null, lanes: getCenterRow(fresh.center_id).lanes }));
  }));

  r.post('/admin/rdv/:id', guard(async (req, res, { session, url, params, form }) => {
    const existing = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(Number(params.id));
    if (!existing) return redirect(res, '/admin/rdv');
    const result = saveBooking(existing, form);
    if (result.error) {
      return html(res, V.bookingFormPage({ session, url, b: { ...existing, ...formToBooking(form) }, services: listServices(true), isNew: false, error: result.error, client: existing.client_id ? clientFull(existing.client_id) : null, lanes: getCenterRow(existing.center_id).lanes }), 422);
    }
    await syncBooking(existing.id);
    redirect(res, `/admin/rdv/${existing.id}?ok=saved`);
  }));

  r.post('/admin/rdv/:id/statut', guard(async (req, res, { params, form }) => {
    if (STATUS[form.status]) {
      db.prepare("UPDATE bookings SET status = ?, updated_at = datetime('now') WHERE id = ?").run(form.status, Number(params.id));
      await syncBooking(Number(params.id));
    }
    const back = /^\/admin(\/|$|\?)/.test(form.back || '') ? form.back : '/admin';
    redirect(res, back + (back.includes('?') ? '&' : '?') + 'ok=saved');
  }));

  r.post('/admin/rdv/:id/supprimer', guard(async (req, res, { params }) => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(params.id));
    if (b) await removeEventSafe(b);
    db.prepare('DELETE FROM bookings WHERE id = ?').run(Number(params.id));
    redirect(res, '/admin/rdv?ok=deleted');
  }));

  // ---------------- Horaires ----------------
  r.get('/admin/horaires', guard((req, res, { session, url }) => {
    const data = centerList.map((c) => ({ center: c, row: getCenterRow(c.id), week: weekHours(c.id) }));
    html(res, V.schedulePage({ session, url, data }));
  }));

  r.post('/admin/horaires/:centre', guard((req, res, { params, form }) => {
    const id = params.centre;
    if (!centers[id]) return redirect(res, '/admin/horaires');
    const periods = [];
    for (let d = 1; d <= 7; d++) {
      if (!form[`d${d}_open`]) continue;
      const pairs = [[form[`d${d}_a1`], form[`d${d}_a2`]], [form[`d${d}_b1`], form[`d${d}_b2`]]].filter(([a, b]) => a || b);
      for (const [a, b] of pairs) {
        if (!isTime(a) || !isTime(b) || toMin(b) <= toMin(a)) {
          return redirect(res, `/admin/horaires?err=${encodeURIComponent(`Horaires invalides pour ${weekHours(id)[d - 1].day.toLowerCase()} (${a || '?'} – ${b || '?'}).`)}`);
        }
        periods.push([d, a, b]);
      }
      const day = periods.filter((p) => p[0] === d).sort((x, y) => toMin(x[1]) - toMin(y[1]));
      if (day.length === 2 && toMin(day[1][1]) < toMin(day[0][2])) {
        return redirect(res, `/admin/horaires?err=${encodeURIComponent(`Les plages du ${weekHours(id)[d - 1].day.toLowerCase()} se chevauchent.`)}`);
      }
    }
    const clamp = (v, min, max, def) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : def; };
    tx(() => {
      db.prepare('UPDATE centers SET lanes = ?, slot_step = ?, min_notice_hours = ?, max_days_ahead = ?, online = ? WHERE id = ?').run(
        clamp(form.lanes, 1, 6, 1), clamp(form.slot_step, 5, 120, 15), clamp(form.min_notice_hours, 0, 168, 2), clamp(form.max_days_ahead, 1, 365, 60), form.online ? 1 : 0, id);
      db.prepare('DELETE FROM schedule WHERE center_id = ?').run(id);
      const ins = db.prepare('INSERT INTO schedule (center_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)');
      for (const [d, a, b] of periods) ins.run(id, d, a, b);
    });
    redirect(res, '/admin/horaires?ok=saved');
  }));

  // ---------------- Fermetures ----------------
  r.get('/admin/fermetures', guard((req, res, { session, url }) => {
    const { date: today } = parisNow();
    const withCount = (c) => ({
      ...c,
      affected: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status = 'confirmed' AND date BETWEEN ? AND ? ${c.center_id ? 'AND center_id = ?' : ''}
        ${c.start_time ? 'AND start_time < ? AND end_time > ?' : ''}`).get(...[c.date_from, c.date_to, ...(c.center_id ? [c.center_id] : []), ...(c.start_time ? [c.end_time, c.start_time] : [])]).n,
    });
    const upcoming = db.prepare('SELECT * FROM closures WHERE date_to >= ? ORDER BY date_from').all(today).map(withCount);
    const past = db.prepare('SELECT * FROM closures WHERE date_to < ? ORDER BY date_from DESC LIMIT 50').all(today).map((c) => ({ ...c, affected: 0 }));
    html(res, V.closuresPage({ session, url, upcoming, past, today }));
  }));

  r.post('/admin/fermetures', guard((req, res, { form }) => {
    const center = centers[form.centre] ? form.centre : null;
    const { du, au } = form;
    if (!isDate(du) || !isDate(au) || au < du) return redirect(res, '/admin/fermetures?err=' + encodeURIComponent('Dates invalides.'));
    let start = null;
    let end = null;
    if (form.debut || form.fin) {
      if (!isTime(form.debut) || !isTime(form.fin) || toMin(form.fin) <= toMin(form.debut)) return redirect(res, '/admin/fermetures?err=' + encodeURIComponent('Plage horaire invalide.'));
      start = form.debut; end = form.fin;
    }
    db.prepare('INSERT INTO closures (center_id, date_from, date_to, start_time, end_time, reason) VALUES (?, ?, ?, ?, ?, ?)')
      .run(center, du, au, start, end, String(form.reason || '').trim().slice(0, 80));
    redirect(res, '/admin/fermetures?ok=saved');
  }));

  r.post('/admin/fermetures/:id/supprimer', guard((req, res, { params }) => {
    db.prepare('DELETE FROM closures WHERE id = ?').run(Number(params.id));
    redirect(res, '/admin/fermetures?ok=deleted');
  }));

  // ---------------- Tarifs ----------------
  r.get('/admin/tarifs', guard((req, res, { session, url }) => html(res, V.servicesPage({ session, url, services: listServices(true) }))));

  r.post('/admin/tarifs', guard((req, res, { form }) => {
    const services = listServices(true);
    for (const s of services) {
      const price = parsePrice(form[`${s.id}__price`]);
      if (price === null) return redirect(res, '/admin/tarifs?err=' + encodeURIComponent(`Prix invalide pour « ${s.name} ».`));
      if (!String(form[`${s.id}__name`] || '').trim()) return redirect(res, '/admin/tarifs?err=' + encodeURIComponent('Chaque prestation doit avoir un nom.'));
    }
    tx(() => {
      const up = db.prepare('UPDATE services SET name = ?, description = ?, price_cents = ?, duration_min = ?, sort = ?, active = ?, category = ?, color = ?, visibility = ? WHERE id = ?');
      for (const s of services) {
        const dur = Number(form[`${s.id}__duration`]);
        up.run(String(form[`${s.id}__name`]).trim().slice(0, 60), String(form[`${s.id}__description`] || '').trim().slice(0, 240),
          parsePrice(form[`${s.id}__price`]), [15, 20, 30, 45, 60, 75, 90, 120].includes(dur) ? dur : s.duration_min,
          Math.max(0, Math.min(99, Number(form[`${s.id}__sort`]) || 0)), form[`${s.id}__active`] ? 1 : 0,
          String(form[`${s.id}__category`] || s.category).trim().slice(0, 60) || 'Prestation diverse',
          /^#[0-9a-f]{6}$/i.test(form[`${s.id}__color`] || '') ? form[`${s.id}__color`] : s.color,
          C.VISIBILITY[form[`${s.id}__visibility`]] ? form[`${s.id}__visibility`] : s.visibility, s.id);
      }
    });
    redirect(res, '/admin/tarifs?ok=saved');
  }));

  r.post('/admin/tarifs/ajouter', guard((req, res, { form }) => {
    const name = String(form.name || '').trim().slice(0, 60);
    const price = parsePrice(form.price);
    const dur = Number(form.duration);
    if (!name || price === null || ![15, 20, 30, 45, 60, 75, 90, 120].includes(dur)) return redirect(res, '/admin/tarifs?err=' + encodeURIComponent('Nom, prix et durée sont requis.'));
    let id = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'prestation';
    while (getService(id)) id += '-2';
    const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM services').get().n;
    db.prepare('INSERT INTO services (id, name, description, price_cents, duration_min, sort, category, color, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, String(form.description || '').trim().slice(0, 240), price, dur, sort, String(form.category || 'Prestation diverse').slice(0, 60),
        /^#[0-9a-f]{6}$/i.test(form.color || '') ? form.color : '#9aa3ad', C.VISIBILITY[form.visibility] ? form.visibility : 'public');
    redirect(res, '/admin/tarifs?ok=saved');
  }));

  // ---------------- Clients ----------------
  r.get('/admin/api/clients', guard((req, res, { url }) => {
    send(res, 200, JSON.stringify(C.searchClients(url.searchParams.get('q'))), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  }));
  r.get('/admin/api/clients/:id', guard((req, res, { params }) => {
    const c = clientFull(Number(params.id));
    if (!c) return send(res, 404, '{}', { 'Content-Type': 'application/json' });
    send(res, 200, JSON.stringify({ ...c, badge: V.clientBadgeHtml(c), historyHtml: V.historyHtml(c) }), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  }));

  r.get('/admin/clients', guard((req, res, { session, url }) => {
    C.linkOrphans(5000);
    const q = (url.searchParams.get('q') || '').trim();
    const type = C.CLIENT_TYPES[url.searchParams.get('type')] ? url.searchParams.get('type') : '';
    const like = `%${q}%`;
    const rows = db.prepare(`SELECT c.*, COUNT(b.id) AS n, MAX(CASE WHEN b.status = 'done' THEN b.date END) AS last,
        SUM(b.status = 'no_show') AS noshow, GROUP_CONCAT(DISTINCT b.plate) AS plates
      FROM clients c LEFT JOIN bookings b ON b.client_id = c.id
      WHERE (? = '' OR c.type = ?) AND (? = '' OR c.last_name LIKE ? OR c.first_name LIKE ? OR c.company LIKE ? OR c.email LIKE ? OR c.phone LIKE ?
        OR c.id IN (SELECT client_id FROM bookings WHERE replace(plate, '-', '') LIKE ?))
      GROUP BY c.id ORDER BY (c.type = 'pro') DESC, last DESC NULLS LAST, c.last_name LIMIT 200`)
      .all(type, type, q, like, like, like, like, like, `%${q.replace(/[-\s]/g, '').toUpperCase()}%`);
    html(res, V.clientsPage({ session, url, rows, q, type }));
  }));

  r.get('/admin/clients/nouveau', guard((req, res, { session, url }) => {
    html(res, V.clientPage({ session, url, c: { id: 0, type: url.searchParams.get('type') === 'pro' ? 'pro' : 'particulier', company: '', last_name: '', first_name: '', email: '', phone: '', address: '', notes: '', deposit_exempt: 0, pro_access: 0 }, summary: null, history: [], password: '' }));
  }));

  r.get('/admin/clients/:id', guard((req, res, { session, url, params }) => {
    const c = C.getClient(Number(params.id));
    if (!c) return redirect(res, '/admin/clients');
    html(res, V.clientPage({ session, url, c, summary: C.summary(c), history: C.historyOf(c.id, 200), password: '' }));
  }));

  r.post('/admin/clients/:id', guard((req, res, { session, url, params, form }) => {
    let id = Number(params.id) || 0;
    const email = String(form.email || '').trim().toLowerCase().slice(0, 120);
    if (form.pro_access && !email) return redirect(res, `/admin/clients/${id || 'nouveau'}?err=${encodeURIComponent('Un e-mail est nécessaire pour l’accès à l’espace pro.')}`);
    const vals = [form.type === 'pro' ? 'pro' : 'particulier', String(form.company || '').trim().slice(0, 80), String(form.last_name || '').trim().slice(0, 60),
      String(form.first_name || '').trim().slice(0, 60), email, String(form.phone || '').trim().slice(0, 20), String(form.address || '').trim().slice(0, 200),
      String(form.notes || '').slice(0, 1000), form.deposit_exempt ? 1 : 0];
    if (id) db.prepare('UPDATE clients SET type = ?, company = ?, last_name = ?, first_name = ?, email = ?, phone = ?, address = ?, notes = ?, deposit_exempt = ? WHERE id = ?').run(...vals, id);
    else {
      db.prepare('INSERT INTO clients (type, company, last_name, first_name, email, phone, address, notes, deposit_exempt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(...vals);
      id = Number(db.prepare('SELECT last_insert_rowid() AS id').get().id);
    }
    const c = C.getClient(id);
    let password = '';
    if (form.pro_access && c.type === 'pro' && (!c.pro_access || form.new_password)) password = C.grantProAccess(id);
    if (!form.pro_access && c.pro_access) db.prepare("UPDATE clients SET pro_access = 0, pass_hash = '' WHERE id = ?").run(id);
    if (password) {
      const fresh = C.getClient(id);
      return html(res, V.clientPage({ session, url, c: fresh, summary: C.summary(fresh), history: C.historyOf(id, 200), password }));
    }
    redirect(res, `/admin/clients/${id}?ok=saved`);
  }));

  // ---------------- Acompte en ligne ----------------
  r.get('/admin/acompte', guard((req, res, { session, url }) => {
    const stats = db.prepare(`SELECT
      SUM(deposit_status = 'paid') AS paid, SUM(CASE WHEN deposit_status = 'paid' THEN deposit_cents ELSE 0 END) AS paid_cents,
      SUM(deposit_status = 'refunded') AS refunded, SUM(deposit_status = 'kept') AS kept, SUM(CASE WHEN deposit_status = 'kept' THEN deposit_cents ELSE 0 END) AS kept_cents,
      SUM(deposit_status = 'unpaid') AS unpaid FROM bookings WHERE created_at >= datetime('now', '-30 days')`).get();
    html(res, V.depositPage({ session, url, settings: Pay.getDepositSettings(), stripe: Pay.stripeStatus(), stats }));
  }));
  r.post('/admin/acompte', guard((req, res, { form }) => {
    const cents = Math.round(Number(String(form.amount || '').replace(',', '.')) * 100);
    if (!cents || cents < 100) return redirect(res, '/admin/acompte?err=' + encodeURIComponent('Montant d’acompte invalide (1 € minimum).'));
    Pay.setDepositSettings({ enabled: !!form.enabled, cents, refundHours: Number(form.refund_hours), mode: form.mode, limit: Number(form.limit) });
    redirect(res, '/admin/acompte?ok=saved');
  }));
  r.post('/admin/rdv/:id/rembourser', guard(async (req, res, { params }) => {
    const b = Pay.bookingById(Number(params.id));
    if (!b) return redirect(res, '/admin/rdv');
    const r2 = await Pay.refundDeposit(b);
    redirect(res, `/admin/rdv/${b.id}?${r2.ok ? 'ok=refund' : `err=${encodeURIComponent(r2.error)}`}`);
  }));
  r.post('/admin/rdv/:id/conserver', guard((req, res, { params }) => {
    db.prepare("UPDATE bookings SET deposit_status = 'kept', updated_at = datetime('now') WHERE id = ? AND deposit_status = 'paid'").run(Number(params.id));
    redirect(res, `/admin/rdv/${params.id}?ok=saved`);
  }));

  // ---------------- Rappels e-mail ----------------
  const remindersData = (url) => {
    const { date: today } = parisNow();
    const date = isDate(url.searchParams.get('date')) ? url.searchParams.get('date') : addDays(today, 1);
    const days = [30, 45, 60, 90].includes(Number(url.searchParams.get('jours'))) ? Number(url.searchParams.get('jours')) : 45;
    return { date, days, rdv: M.rdvForDate(date), due: M.dueSoon(days), log: M.recentLog(40), status: M.mailStatus(), cron: !!process.env.CRON_SECRET, auto: M.getAuto(), lastRun: M.lastAutoRun() };
  };
  r.get('/admin/rappels', guard((req, res, { session, url }) => html(res, V.remindersPage({ session, url, ...remindersData(url) }))));

  r.post('/admin/rappels', guard(async (req, res, { session, url, form }) => {
    const ids = String(form.ids || '').split(',').map(Number).filter(Boolean);
    const selected = new Set(Object.keys(form).filter((k) => k.startsWith('sel_')).map((k) => Number(k.slice(4))));
    let ok = 0;
    let fail = 0;
    let lastErr = '';
    const tally = (r) => { if (r.ok) ok++; else { fail++; lastErr = r.error; } };
    if (form.action === 'rdv') {
      for (const id of ids) if (selected.has(id)) { const b = M.getBooking(id); if (b) tally(await M.sendRdvReminder(b)); }
    } else if (form.action === 'echeance') {
      const due = M.dueSoon(Number(form.jours) || 45);
      for (const b of due) if (selected.has(b.id)) tally(await M.sendEcheance(b));
    }
    const back = new URLSearchParams({ date: form.date || '', jours: form.jours || '', tab: form.action === 'echeance' ? 'echeances' : 'rdv' });
    if (!ok && !fail) back.set('err', 'Aucun destinataire sélectionné.');
    else if (fail) back.set('err', `${ok} e-mail(s) envoyé(s), ${fail} en échec. ${lastErr}`);
    else back.set('sent', String(ok));
    redirect(res, `/admin/rappels?${back}`);
  }));

  r.post('/admin/rappels/auto', guard(async (req, res, { form }) => {
    M.setAuto({ rdv: !!form.auto_rdv, echeance: !!form.auto_echeance, days: Number(form.echeance_days) });
    if (form.action === 'run') {
      if (!M.mailStatus().configured) return redirect(res, '/admin/rappels?err=' + encodeURIComponent('Configurez d’abord l’envoi d’e-mails.'));
      const r = await M.runDailyReminders();
      const n = r.rdv.sent + r.echeance.sent;
      const f = r.rdv.failed + r.echeance.failed;
      return redirect(res, `/admin/rappels?${f ? `err=${encodeURIComponent(`${n} envoyé(s), ${f} en échec (voir l’historique).`)}` : `sent=${n}`}`);
    }
    redirect(res, '/admin/rappels?ok=saved');
  }));

  r.get('/admin/rappels/apercu', guard((req, res, { url }) => {
    const b = M.getBooking(Number(url.searchParams.get('id')));
    if (!b) return send(res, 404, 'RDV introuvable', { 'Content-Type': 'text/plain; charset=utf-8' });
    const type = url.searchParams.get('type');
    const t = type === 'echeance' ? M.tplEcheance(b, M.dueSoon(365).find((x) => x.id === b.id)?.due || addDays(b.date, 730))
      : type === 'confirmation' ? M.tplConfirmation(b) : M.tplRappelRdv(b);
    send(res, 200, t.html, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src 'self' https: data:; style-src 'unsafe-inline'; frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' });
  }));

  r.post('/admin/rdv/:id/rappel', guard(async (req, res, { params }) => {
    const b = M.getBooking(Number(params.id));
    if (!b) return redirect(res, '/admin/rdv');
    const r2 = await M.sendRdvReminder(b);
    redirect(res, `/admin/rdv/${b.id}?${r2.ok ? 'ok=mail' : `err=${encodeURIComponent(r2.error)}`}`);
  }));

  // ---------------- Google Agenda ----------------
  r.get('/admin/google-agenda', guard((req, res, { session, url }) => {
    const { date: today } = parisNow();
    const stats = db.prepare(`SELECT COUNT(*) AS total, SUM(gcal_synced_at IS NOT NULL AND gcal_error IS NULL) AS synced, SUM(gcal_error IS NOT NULL) AS errors
      FROM bookings WHERE date >= ? AND status != 'cancelled'`).get(today);
    const lastErrors = db.prepare("SELECT ref, date, start_time, gcal_error FROM bookings WHERE gcal_error IS NOT NULL ORDER BY updated_at DESC LIMIT 5").all();
    html(res, V.googlePage({ session, url, status: gcalStatus(), stats, lastErrors, feedUrl: `${site.baseUrl}/agenda/${feedKey()}.ics`, result: null }));
  }));

  r.post('/admin/google-agenda', guard(async (req, res, { session, url, form }) => {
    const { date: today } = parisNow();
    let result;
    if (form.action === 'test') {
      const t = await testConnection();
      result = t.ok ? { ok: `Connexion réussie à l’agenda « ${t.summary} » (${t.timeZone}).` } : { error: t.error };
    } else if (form.action === 'sync') {
      const s = await syncUpcoming(today);
      result = s.failed ? { error: `${s.ok} RDV synchronisés, ${s.failed} en échec. Dernière erreur : ${s.lastError}` } : { ok: `${s.ok} RDV à venir synchronisés avec Google Agenda.` };
    }
    const stats = db.prepare(`SELECT COUNT(*) AS total, SUM(gcal_synced_at IS NOT NULL AND gcal_error IS NULL) AS synced, SUM(gcal_error IS NOT NULL) AS errors
      FROM bookings WHERE date >= ? AND status != 'cancelled'`).get(today);
    const lastErrors = db.prepare("SELECT ref, date, start_time, gcal_error FROM bookings WHERE gcal_error IS NOT NULL ORDER BY updated_at DESC LIMIT 5").all();
    html(res, V.googlePage({ session, url, status: gcalStatus(), stats, lastErrors, feedUrl: `${site.baseUrl}/agenda/${feedKey()}.ics`, result }));
  }));

  // ---------------- Compte ----------------
  r.get('/admin/compte', guard((req, res, { session, url }) => html(res, V.accountPage({ session, url, username: session.username }))));

  r.post('/admin/compte', guard((req, res, { session, url, form }) => {
    const a = db.prepare('SELECT * FROM admins WHERE id = ?').get(session.admin_id);
    const fail = (error) => html(res, V.accountPage({ session, url, username: session.username, error }), 422);
    if (!verifyPassword(String(form.current || ''), a.pass_hash)) return fail('Mot de passe actuel incorrect.');
    if (String(form.next || '').length < 10) return fail('Le nouveau mot de passe doit contenir au moins 10 caractères.');
    if (form.next !== form.confirm) return fail('La confirmation ne correspond pas.');
    db.prepare('UPDATE admins SET pass_hash = ? WHERE id = ?').run(hashPassword(form.next), a.id);
    db.prepare('DELETE FROM sessions WHERE admin_id = ? AND token != ?').run(a.id, session.token);
    redirect(res, '/admin/compte?ok=pw');
  }));
}

// ------------------------------------------------------------------ helpers
/** Attribue une colonne (ligne de contrôle) à chaque RDV pour l'affichage. */
function assignLanes(bookings, lanes) {
  const ends = Array.from({ length: Math.max(1, lanes) }, () => 0);
  for (const b of bookings) {
    if (b.status === 'cancelled') { b.col = 0; continue; }
    const s = toMin(b.start_time);
    // Ligne choisie dans la fiche si elle est libre, sinon la première ligne libre
    const wanted = Number(b.lane) >= 1 ? Number(b.lane) - 1 : -1;
    let lane = wanted >= 0 && (ends[wanted] ?? 0) <= s ? wanted : ends.findIndex((e) => e <= s);
    if (lane === -1) { lane = ends.length; ends.push(0); }
    ends[lane] = toMin(b.end_time);
    b.col = lane;
  }
  return bookings;
}

function formToBooking(f) {
  return {
    center_id: f.centre, service_id: f.prestation, date: f.date, start_time: f.time, status: f.status || 'confirmed',
    first_name: f.first_name || '', last_name: f.last_name || '', phone: f.phone || '', email: f.email || '',
    plate: f.plate || '', vehicle: f.vehicle || '', fuel: f.fuel || '', notes: f.notes || '',
    price_cents: parsePrice(f.price) ?? 0, end_time: f.end || '', lane: f.lane || null, promo_code: f.promo_code || '', po_number: f.po_number || '',
    payment_status: f.payment_status === 'paid' ? 'paid' : 'unpaid', client_id: f.client_id || null,
  };
}

/** Fiche client complète pour le formulaire (résumé + historique). */
function clientFull(id) {
  const c = C.summary(C.getClient(id));
  return c ? { ...c, history: C.historyOf(id, 30) } : null;
}

function saveBooking(existing, form) {
  const v = validateBooking(form, { admin: true });
  if (v.error) return v;
  const s = getService(v.prestation);
  const center = getCenterRow(v.centre);
  const start = toMin(v.time);
  const end = isTime(form.end) && toMin(form.end) > start ? toMin(form.end) : start + s.duration_min;
  if (end > 24 * 60) return { error: 'Le rendez-vous dépasse minuit.' };
  const lanes = center.lanes;
  const lane = Number(form.lane) >= 1 && Number(form.lane) <= lanes ? Number(form.lane) : null;
  const extra = {
    lane, promo_code: String(form.promo_code || '').trim().slice(0, 30), po_number: String(form.po_number || '').trim().slice(0, 40),
    payment_status: form.payment_status === 'paid' ? 'paid' : 'unpaid',
  };
  // Fiche client : celle choisie dans la recherche, sinon retrouvée ou créée par e-mail / téléphone
  let clientId = Number(form.client_id) || null;
  if (clientId && !C.getClient(clientId)) clientId = null;
  if (!clientId) clientId = C.findOrCreateClient(v)?.id ?? null;

  if (!form.force) {
    const periods = scheduleFor(v.centre).filter((p) => p.weekday === ((new Date(v.date + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1);
    if (!periods.some((p) => start >= toMin(p.start_time) && end <= toMin(p.end_time))) {
      return { error: 'Ce créneau est en dehors des horaires d’ouverture. Cochez « Forcer » pour l’enregistrer quand même.' };
    }
    const closures = closuresOn(v.centre, v.date);
    if (closures.some((c) => !c.start_time || (start < toMin(c.end_time) && end > toMin(c.start_time)))) {
      return { error: 'Le centre est fermé sur ce créneau. Cochez « Forcer » pour l’enregistrer quand même.' };
    }
    const taken = bookingsOn(v.centre, v.date, existing?.id || 0).map((b) => [toMin(b.start_time), toMin(b.end_time)]);
    if (!fits(taken, start, end, center.lanes)) {
      return { error: `Toutes les lignes sont occupées à ${v.time}. Cochez « Forcer » pour ajouter ce RDV en surnombre.` };
    }
  }

  const values = [v.centre, v.prestation, v.date, v.time, fromMin(end), v.first_name, v.last_name, v.phone, v.email, v.plate, v.vehicle, v.fuel, v.notes];
  if (existing) {
    const status = STATUS[form.status] && form.status !== 'pending' ? form.status : existing.status;
    const price = parsePrice(form.price) ?? existing.price_cents;
    // Si la prestation change et que le prix n'a pas été modifié à la main, on applique le tarif de la nouvelle prestation
    const finalPrice = v.prestation !== existing.service_id && price === existing.price_cents ? s.price_cents : price;
    db.prepare(`UPDATE bookings SET center_id = ?, service_id = ?, date = ?, start_time = ?, end_time = ?, first_name = ?, last_name = ?,
      phone = ?, email = ?, plate = ?, vehicle = ?, fuel = ?, notes = ?, status = ?, price_cents = ?, lane = ?, promo_code = ?, po_number = ?,
      payment_status = ?, client_id = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(...values, status, finalPrice, extra.lane, extra.promo_code, extra.po_number, extra.payment_status, clientId, existing.id);
    return { ok: true, id: existing.id };
  } else {
    const status = ['no_show', 'arrived', 'done'].includes(form.status) ? form.status : 'confirmed';
    db.prepare(`INSERT INTO bookings (center_id, service_id, date, start_time, end_time, first_name, last_name, phone, email, plate, vehicle, fuel, notes,
      ref, token, price_cents, source, status, lane, promo_code, po_number, payment_status, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?, ?)`)
      .run(...values, newRef(v.centre), newToken(), parsePrice(form.price) ?? s.price_cents, status, extra.lane, extra.promo_code, extra.po_number, extra.payment_status, clientId);
    return { ok: true, id: Number(db.prepare('SELECT last_insert_rowid() AS id').get().id) };
  }
}
