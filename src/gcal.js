// Synchronisation des rendez-vous vers Google Agenda (API Calendar v3, compte de service).
// Configuration (variables d'environnement) :
//   GOOGLE_SERVICE_ACCOUNT_JSON  contenu complet du fichier JSON de la clé du compte de service
//   GOOGLE_CALENDAR_ID           identifiant de l'agenda partagé avec ce compte (ex. idealct68@gmail.com)
// Aucune dépendance : JWT signé avec node:crypto, appels REST avec fetch.
import crypto from 'node:crypto';
import { db } from './db.js';
import { site, centers, STATUS } from './config.js';
import { fmtHour } from './time.js';

let account = null;
try {
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    account = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    if (account.private_key) account.private_key = account.private_key.replace(/\\n/g, '\n');
  }
} catch (e) {
  console.error('GOOGLE_SERVICE_ACCOUNT_JSON illisible :', e.message);
}
const CALENDAR_ID = process.env.GOOGLE_CALENDAR_ID || '';

export const gcalStatus = () => ({
  configured: !!(account?.client_email && account?.private_key && CALENDAR_ID),
  serviceEmail: account?.client_email || '',
  calendarId: CALENDAR_ID,
});

// Colonnes de suivi (ajoutées si la base existe déjà)
for (const col of ['gcal_synced_at TEXT', 'gcal_error TEXT']) {
  try { db.exec(`ALTER TABLE bookings ADD COLUMN ${col}`); } catch { /* déjà présente */ }
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');
let token = { value: '', exp: 0 };

async function accessToken() {
  if (token.value && token.exp > Date.now() + 60_000) return token.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/calendar.events',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signature = crypto.createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key, 'base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${signature}` }),
    signal: AbortSignal.timeout(6000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Authentification Google refusée : ${data.error_description || data.error || res.status}`);
  token = { value: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return token.value;
}

async function api(method, path, body) {
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 204) return {};
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error?.message || `Erreur Google ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Identifiant d'événement stable (base32hex : 0-9 a-v), dérivé de la référence du RDV. */
export const eventId = (b) => 'ct' + crypto.createHash('sha1').update(`${b.ref}`).digest('hex').slice(0, 24);

// Couleurs Google Agenda : 9 = bleu myrtille, 10 = vert basilic, 6 = mandarine, 3 = raisin (pris par téléphone)
const COLOR = { confirmed: '9', done: '10', no_show: '6' };

function eventBody(b) {
  const c = centers[b.center_id] || {};
  const lines = [
    `${b.service_name} — ${(b.price_cents / 100).toFixed(2).replace('.', ',')} €`,
    `Statut : ${STATUS[b.status] || b.status}`,
    b.deposit_status === 'paid' && `Acompte payé en ligne : ${(b.deposit_cents / 100).toFixed(2).replace('.', ',')} € · reste ${((b.price_cents - b.deposit_cents) / 100).toFixed(2).replace('.', ',')} € à encaisser`,
    '',
    `Client : ${b.first_name} ${b.last_name}`.trim(),
    b.phone && `Téléphone : ${b.phone}`,
    b.email && `E-mail : ${b.email}`,
    `Véhicule : ${[b.plate, b.vehicle, b.fuel].filter(Boolean).join(' · ') || '—'}`,
    b.notes && `\nNotes : ${b.notes}`,
    '',
    `Réf. ${b.ref} · ${b.source === 'admin' ? 'saisi par le centre' : 'réservé en ligne'}`,
    `${site.baseUrl}/admin/rdv/${b.id}`,
  ].filter((l) => l !== null && l !== undefined && l !== false);
  return {
    id: eventId(b),
    summary: `${b.status === 'done' ? '✔ ' : b.status === 'no_show' ? '✖ ' : ''}${b.deposit_status === 'paid' ? '€ ' : ''}CT ${b.last_name} ${b.first_name}${b.plate ? ` · ${b.plate}` : ''}`.trim(),
    description: lines.join('\n'),
    location: c.street ? `${site.name}, ${c.street}, ${c.zip} ${c.city}` : undefined,
    start: { dateTime: `${b.date}T${b.start_time}:00`, timeZone: 'Europe/Paris' },
    end: { dateTime: `${b.date}T${b.end_time}:00`, timeZone: 'Europe/Paris' },
    // 7 = paon (turquoise) : acompte payé en ligne
    colorId: b.status === 'confirmed' && b.deposit_status === 'paid' ? '7' : b.source === 'admin' && b.status === 'confirmed' ? '3' : COLOR[b.status] || '9',
    status: 'confirmed',
    reminders: { useDefault: false, overrides: [] },
    extendedProperties: { private: { ctRef: b.ref, ctId: String(b.id) } },
  };
}

const loadBooking = (id) =>
  db.prepare('SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.id = ?').get(id);

const mark = (id, error) =>
  db.prepare("UPDATE bookings SET gcal_synced_at = CASE WHEN ? IS NULL THEN datetime('now') ELSE gcal_synced_at END, gcal_error = ? WHERE id = ?")
    .run(error ?? null, error ?? null, id);

/** Crée, met à jour ou retire l'événement d'un RDV. Ne lève jamais d'erreur (le RDV reste enregistré). */
export async function syncBooking(id) {
  if (!gcalStatus().configured) return { skipped: true };
  const b = loadBooking(id);
  if (!b || b.status === 'pending') return { skipped: true }; // ajouté à l'agenda une fois l'acompte payé
  try {
    if (b.status === 'cancelled') {
      await removeEvent(b);
    } else {
      const body = eventBody(b);
      try {
        await api('PUT', `/events/${body.id}`, body);
      } catch (e) {
        if (e.status !== 404) throw e;
        await api('POST', '/events', body);
      }
    }
    mark(id, null);
    return { ok: true };
  } catch (e) {
    console.error(`Google Agenda (RDV ${b.ref}) :`, e.message);
    mark(id, e.message.slice(0, 300));
    return { error: e.message };
  }
}

/** Supprime l'événement (RDV annulé ou supprimé). */
export async function removeEvent(b) {
  if (!gcalStatus().configured) return { skipped: true };
  try {
    await api('DELETE', `/events/${eventId(b)}`);
  } catch (e) {
    if (e.status !== 404 && e.status !== 410) throw e;
  }
  return { ok: true };
}

export async function removeEventSafe(b) {
  try { return await removeEvent(b); } catch (e) { console.error('Google Agenda (suppression) :', e.message); return { error: e.message }; }
}

/** Vérifie l'accès à l'agenda (lecture de ses métadonnées). */
export async function testConnection() {
  if (!gcalStatus().configured) return { error: 'Google Agenda n’est pas configuré.' };
  try {
    const cal = await api('GET', '');
    return { ok: true, summary: cal.summary, timeZone: cal.timeZone };
  } catch (e) {
    return { error: e.message };
  }
}

/** Synchronise tous les RDV à venir (bouton « Tout synchroniser » de l'admin). */
export async function syncUpcoming(fromDate, limit = 300) {
  const ids = db.prepare('SELECT id FROM bookings WHERE date >= ? ORDER BY date, start_time LIMIT ?').all(fromDate, limit).map((r) => r.id);
  let ok = 0;
  let failed = 0;
  let lastError = '';
  for (const id of ids) {
    const r = await syncBooking(id);
    if (r.ok) ok++;
    else if (r.error) { failed++; lastError = r.error; }
  }
  return { total: ids.length, ok, failed, lastError };
}

// ---------------------------------------------------------------- Flux iCalendar (abonnement)
/** Clé secrète du flux : CALENDAR_FEED_KEY, sinon dérivée du mot de passe admin initial. */
export const feedKey = () =>
  process.env.CALENDAR_FEED_KEY ||
  crypto.createHmac('sha256', process.env.ADMIN_PASSWORD || db.prepare('SELECT pass_hash FROM admins ORDER BY id LIMIT 1').get()?.pass_hash || 'ct')
    .update('flux-agenda').digest('base64url').slice(0, 24);

export function icsFeed(fromDate) {
  const rows = db.prepare(`SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id
    WHERE b.date >= ? AND b.status != 'cancelled' ORDER BY b.date, b.start_time LIMIT 2000`).all(fromDate);
  const e = (s) => String(s ?? '').replace(/([,;\\])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const dt = (d, t) => `${d.replace(/-/g, '')}T${t.replace(':', '')}00`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const fold = (line) => line.match(/.{1,73}/gu)?.join('\r\n ') ?? line;
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//${e(site.name)}//Agenda RDV//FR`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${e(`RDV ${site.name}`)}`, 'X-WR-TIMEZONE:Europe/Paris', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M',
    'BEGIN:VTIMEZONE', 'TZID:Europe/Paris',
    'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
    'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
    'END:VTIMEZONE',
  ];
  for (const b of rows) {
    const ev = eventBody(b);
    lines.push('BEGIN:VEVENT', `UID:${b.ref}@${new URL(site.baseUrl).host}`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=Europe/Paris:${dt(b.date, b.start_time)}`, `DTEND;TZID=Europe/Paris:${dt(b.date, b.end_time)}`,
      `SUMMARY:${e(ev.summary)}`, `DESCRIPTION:${e(ev.description)}`, ev.location ? `LOCATION:${e(ev.location)}` : '',
      `URL:${site.baseUrl}/admin/rdv/${b.id}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR', '');
  return lines.filter(Boolean).map(fold).join('\r\n');
}

export const describeSlot = (b) => `${b.date} ${fmtHour(b.start_time)}`;
