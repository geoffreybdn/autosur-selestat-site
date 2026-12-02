import { site, centers, centerList, FUELS } from '../config.js';
import { db, tx, getService, newRef, newToken, getCenterRow } from '../db.js';
import { html, json, redirect, send, readBody, rateLimited, clientIp } from '../http.js';
import * as P from '../views/pages.js';
import { computeDay, freeTimes, nextFree, fits } from '../slots.js';
import { syncBooking, icsFeed, feedKey } from '../gcal.js';
import { sendConfirmation, getBooking, optoutSig, optOut, runDailyReminders, mailStatus } from '../mail.js';
import { parisNow, isDate, isTime, addDays, toMin, fromMin, fmtDateLong, fmtDateShort, fmtHour, parisToUtcMs } from '../time.js';

const LAST_MOD = new Date().toISOString().slice(0, 10);

export function publicRoutes(r) {
  r.get('/', (req, res) => html(res, P.homePage()));
  for (const c of centerList) r.get(`/${c.slug}`, (req, res) => html(res, P.centerPage(c.id)));
  r.get('/tarifs', (req, res) => html(res, P.pricesPage()));
  r.get('/controle-technique', (req, res) => html(res, P.guidePage()));
  r.get('/contre-visite', (req, res) => html(res, P.recheckPage()));
  r.get('/faq', (req, res) => html(res, P.faqPage()));
  r.get('/contact', (req, res) => html(res, P.contactPage()));
  r.get('/mentions-legales', (req, res) => html(res, P.legalPage()));
  for (const z of P.ZONES) r.get(`/${z.slug}`, (req, res) => html(res, P.zonePage(z)));
  // Anciennes URL du site WordPress : redirections permanentes pour conserver le référencement
  const OLD = { '/nos-prestations': '/tarifs', '/accueil': '/', '/politique-de-confidentialite': '/mentions-legales' };
  for (const [from, to] of Object.entries(OLD)) r.get(from, (req, res) => redirect(res, to, 301));
  r.get('/rendez-vous', (req, res, { url }) => html(res, P.bookingPage(url.searchParams)));

  r.get('/rendez-vous/gerer/:token', (req, res, { params, url }) => {
    const b = bookingByToken(params.token);
    if (!b) return html(res, P.notFoundPage(), 404);
    html(res, P.confirmationPage(b, { justBooked: url.searchParams.has('nouveau'), cancelled: url.searchParams.has('annule'), canCancel: canCancel(b) }));
  });

  r.post('/rendez-vous/gerer/:token/annuler', async (req, res, { params }) => {
    const b = bookingByToken(params.token);
    if (!b) return html(res, P.notFoundPage(), 404);
    if (canCancel(b)) {
      db.prepare("UPDATE bookings SET status = 'cancelled', updated_at = datetime('now'), notes = trim(notes || char(10) || ?) WHERE id = ?")
        .run(`Annulé en ligne par le client le ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}`, b.id);
      await syncBooking(b.id);
    }
    redirect(res, `/rendez-vous/gerer/${b.token}?annule`);
  });

  r.get('/rendez-vous/ics/:token', (req, res, { params }) => {
    const b = bookingByToken(params.token);
    if (!b || b.status === 'cancelled') return html(res, P.notFoundPage(), 404);
    send(res, 200, ics(b), {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `attachment; filename="controle-technique-${b.ref}.ics"`,
    });
  });

  // ---------------- API publique ----------------
  r.get('/api/disponibilites', (req, res, { url }) => {
    const centerId = url.searchParams.get('centre');
    const serviceId = url.searchParams.get('prestation');
    const month = url.searchParams.get('mois') || '';
    const center = getCenterRow(centerId);
    const service = getService(serviceId);
    if (!center || !service || !service.active || !/^\d{4}-\d{2}$/.test(month)) return json(res, { error: 'Paramètres invalides' }, 400);
    const now = parisNow();
    const max = addDays(now.date, center.max_days_ahead);
    const days = {};
    if (center.online) {
      for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) {
        if (d < now.date || d > max) continue;
        days[d] = freeTimes({ centerId, serviceId, date: d, now }).length;
      }
    }
    json(res, { today: now.date, min: now.date, max, online: !!center.online, days });
  });

  r.get('/api/creneaux', (req, res, { url }) => {
    const centerId = url.searchParams.get('centre');
    const serviceId = url.searchParams.get('prestation');
    const date = url.searchParams.get('date');
    const center = getCenterRow(centerId);
    const service = getService(serviceId);
    if (!center || !service || !isDate(date)) return json(res, { error: 'Paramètres invalides' }, 400);
    const day = computeDay({ centerId, serviceId, date });
    json(res, { date, label: fmtDateLong(date), closed: !!day.closed, slots: center.online ? day.slots.filter((s) => s.free).map((s) => s.time) : [] });
  });

  r.get('/api/prochains', (req, res) => {
    const out = {};
    for (const c of centerList) {
      const row = getCenterRow(c.id);
      const n = row?.online ? nextFree(c.id, 'vl', 21) : null;
      out[c.id] = n ? { date: n.date, time: n.time, label: humanDay(n.date) + ' à ' + fmtHour(n.time) } : null;
    }
    send(res, 200, JSON.stringify(out), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' });
  });

  r.post('/api/rendez-vous', async (req, res) => {
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) return json(res, { error: 'Origine refusée' }, 403);
    if (rateLimited('book:' + clientIp(req), 8, 15 * 60 * 1000)) {
      return json(res, { error: 'Trop de tentatives. Merci de réessayer dans quelques minutes ou d’appeler le centre.' }, 429);
    }
    let body;
    try { body = JSON.parse(await readBody(req, 16 * 1024)); } catch { return json(res, { error: 'Requête invalide' }, 400); }
    if (body.website) return json(res, { error: 'Requête invalide' }, 400); // pot de miel anti-robots

    const v = validateBooking(body);
    if (v.error) return json(res, { error: v.error, field: v.field }, 422);

    try {
      const result = tx(() => {
        const free = freeTimes({ centerId: v.centre, serviceId: v.prestation, date: v.date });
        if (!free.includes(v.time)) return { error: 'Ce créneau vient d’être réservé. Merci d’en choisir un autre.', field: 'time' };
        const dup = db.prepare("SELECT 1 FROM bookings WHERE plate = ? AND date = ? AND status != 'cancelled'").get(v.plate, v.date);
        if (dup) return { error: 'Un rendez-vous existe déjà pour ce véhicule à cette date.', field: 'plate' };
        const s = getService(v.prestation);
        const token = newToken();
        const ref = newRef(v.centre);
        db.prepare(`INSERT INTO bookings (ref, token, center_id, service_id, date, start_time, end_time, price_cents,
          first_name, last_name, phone, email, plate, vehicle, fuel, notes, source)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'web')`).run(
          ref, token, v.centre, v.prestation, v.date, v.time, fromMin(toMin(v.time) + s.duration_min), s.price_cents,
          v.first_name, v.last_name, v.phone, v.email, v.plate, v.vehicle, v.fuel, v.notes);
        return { ref, token };
      });
      if (result.error) return json(res, result, 409);
      const created = db.prepare('SELECT id FROM bookings WHERE token = ?').get(result.token);
      if (created) {
        if (body.no_reminder) optOut(v.email);
        await Promise.all([syncBooking(created.id), mailStatus().configured ? sendConfirmation(getBooking(created.id)) : null]);
      }
      json(res, { ok: true, ref: result.ref, url: `/rendez-vous/gerer/${result.token}?nouveau` }, 201);
    } catch (e) {
      console.error(e);
      json(res, { error: 'Erreur lors de l’enregistrement. Merci de réessayer.' }, 500);
    }
  });

  // ---------------- Rappels e-mail : désinscription et tâche planifiée ----------------
  r.get('/rappels/desabonner', (req, res, { url }) => {
    const e = String(url.searchParams.get('e') || '');
    const ok = e && url.searchParams.get('s') === optoutSig(e);
    html(res, P.unsubscribePage({ email: e, sig: url.searchParams.get('s') || '', valid: ok, done: false }), ok ? 200 : 400);
  });
  r.post('/rappels/desabonner', async (req, res) => {
    const f = Object.fromEntries(new URLSearchParams(await readBody(req)));
    const ok = f.e && f.s === optoutSig(f.e);
    if (ok) optOut(f.e);
    html(res, P.unsubscribePage({ email: f.e || '', sig: f.s || '', valid: ok, done: ok }), ok ? 200 : 400);
  });
  // Appelée chaque jour par Vercel Cron (en-tête Authorization: Bearer CRON_SECRET)
  r.get('/api/cron/rappels', async (req, res) => {
    if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return json(res, { error: 'Non autorisé' }, 401);
    if (!mailStatus().configured) return json(res, { skipped: 'E-mail non configuré' });
    json(res, await runDailyReminders());
  });

  // ---------------- Flux d'abonnement agenda (Google Agenda, Apple, Outlook) ----------------
  r.get('/agenda/:key', (req, res, { params }) => {
    if (params.key !== `${feedKey()}.ics`) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });
    send(res, 200, icsFeed(addDays(parisNow().date, -30)), {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    });
  });

  // ---------------- SEO ----------------
  r.get('/robots.txt', (req, res) => send(res, 200, site.noindex ? 'User-agent: *\nDisallow: /\n' :
    `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nDisallow: /rendez-vous/gerer/\n\nSitemap: ${site.baseUrl}/sitemap.xml\n`,
    { 'Content-Type': 'text/plain; charset=utf-8' }));

  r.get('/sitemap.xml', (req, res) => {
    const urls = [
      ['/', '1.0', 'weekly'],
      ...centerList.map((c) => [`/${c.slug}`, '0.9', 'weekly']),
      ['/rendez-vous', '0.9', 'daily'],
      ['/tarifs', '0.8', 'monthly'],
      ['/controle-technique', '0.7', 'monthly'],
      ['/contre-visite', '0.7', 'monthly'],
      ['/faq', '0.6', 'monthly'],
      ['/contact', '0.6', 'monthly'],
      ...P.ZONES.map((z) => [`/${z.slug}`, '0.7', 'monthly']),
      ['/mentions-legales', '0.2', 'yearly'],
    ];
    send(res, 200, `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, p, f]) => `  <url><loc>${site.baseUrl}${u}</loc><lastmod>${LAST_MOD}</lastmod><changefreq>${f}</changefreq><priority>${p}</priority></url>`).join('\n')}
</urlset>`, { 'Content-Type': 'application/xml; charset=utf-8' });
  });
}

// ---------------------------------------------------------------- helpers
function bookingByToken(token) {
  return db.prepare('SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.token = ?').get(token);
}

function canCancel(b) {
  if (b.status !== 'confirmed') return false;
  const now = parisNow();
  return b.date > now.date || (b.date === now.date && toMin(b.start_time) - now.minutes >= 120);
}

function humanDay(d) {
  const now = parisNow().date;
  if (d === now) return 'aujourd’hui';
  if (d === addDays(now, 1)) return 'demain';
  return fmtDateShort(d).replace('.', '');
}

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function validateBooking(b, { admin = false } = {}) {
  const v = {
    centre: String(b.centre || ''),
    prestation: String(b.prestation || ''),
    date: String(b.date || ''),
    time: String(b.time || ''),
    first_name: clean(b.first_name, 60),
    last_name: clean(b.last_name, 60),
    phone: clean(b.phone, 20),
    email: clean(b.email, 120).toLowerCase(),
    plate: clean(b.plate, 12).toUpperCase(),
    vehicle: clean(b.vehicle, 80),
    fuel: FUELS.includes(b.fuel) ? b.fuel : '',
    notes: String(b.notes ?? '').slice(0, 500).trim(),
  };
  if (!centers[v.centre]) return { error: 'Choisissez un centre.', field: 'centre' };
  const s = getService(v.prestation);
  if (!s || (!s.active && !admin)) return { error: 'Choisissez un type de véhicule.', field: 'prestation' };
  if (!isDate(v.date)) return { error: 'Choisissez une date.', field: 'date' };
  if (!isTime(v.time)) return { error: 'Choisissez une heure.', field: 'time' };
  if (!v.first_name && !admin) return { error: 'Indiquez votre prénom.', field: 'first_name' };
  if (!v.last_name) return { error: 'Indiquez votre nom.', field: 'last_name' };
  const digits = v.phone.replace(/\D/g, '');
  if (!admin || v.phone) {
    if (digits.length < 9 || digits.length > 13) return { error: 'Numéro de téléphone invalide.', field: 'phone' };
  }
  if ((!admin || v.email) && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.email)) return { error: 'Adresse e-mail invalide.', field: 'email' };
  if (!admin && !/^[A-Z0-9][A-Z0-9 -]{3,11}$/.test(v.plate)) return { error: 'Immatriculation invalide (ex. AB-123-CD).', field: 'plate' };
  if (!admin && !b.consent) return { error: 'Merci d’accepter l’utilisation de vos coordonnées pour ce rendez-vous.', field: 'consent' };
  return v;
}

function ics(b) {
  const c = centers[b.center_id];
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = parisToUtcMs(b.date, toMin(b.start_time));
  const end = parisToUtcMs(b.date, toMin(b.end_time));
  const e = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${e(site.name)}//RDV//FR`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${b.ref}@${new URL(site.baseUrl).host}`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${e(`Contrôle technique – ${b.service_name}`)}`,
    `LOCATION:${e(`${site.name}, ${c.street}, ${c.zip} ${c.city}`)}`,
    `DESCRIPTION:${e(`Réf. ${b.ref}\nVéhicule : ${b.plate}\nApporter la carte grise originale.\nTél. centre : ${c.phone}\n${site.baseUrl}/rendez-vous/gerer/${b.token}`)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:Contrôle technique', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

export { fits };
