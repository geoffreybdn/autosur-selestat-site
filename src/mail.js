// Envoi d'e-mails (rappels de RDV, rappels d'échéance, confirmations) via l'API HTTP de Brevo ou de Resend.
// Variables d'environnement :
//   BREVO_API_KEY  ou  RESEND_API_KEY   clé du service d'envoi
//   MAIL_FROM        expéditeur, ex. "Idéal CT 68 <rdv@controletechnique-colmar.fr>" (domaine vérifié chez le prestataire)
//   MAIL_REPLY_TO    adresse de réponse (par défaut l'e-mail du centre)
import crypto from 'node:crypto';
import { db } from './db.js';
import { site, centers } from './config.js';
import { esc } from './http.js';
import { fmtDateLong, fmtHour, euros, addDays, parisNow, fmtDateNum } from './time.js';

db.exec(`
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER,
  kind TEXT NOT NULL,
  email TEXT NOT NULL,
  subject TEXT NOT NULL,
  ref_key TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_email_log_ref ON email_log(kind, ref_key);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_optout (
  email TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---------------------------------------------------------------- Réglages de l'envoi automatique
const DEFAULTS = { auto_rdv: '1', auto_echeance: '1', echeance_days: '30' };
export function getAuto() {
  const rows = Object.fromEntries(db.prepare("SELECT key, value FROM settings WHERE key IN ('auto_rdv', 'auto_echeance', 'echeance_days')").all().map((r) => [r.key, r.value]));
  const v = { ...DEFAULTS, ...rows };
  return { rdv: v.auto_rdv === '1', echeance: v.auto_echeance === '1', days: Number(v.echeance_days) || 30 };
}
export function setAuto({ rdv, echeance, days }) {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  up.run('auto_rdv', rdv ? '1' : '0');
  up.run('auto_echeance', echeance ? '1' : '0');
  up.run('echeance_days', String([15, 21, 30, 45, 60].includes(days) ? days : 30));
}

const PROVIDER = process.env.BREVO_API_KEY ? 'brevo' : process.env.RESEND_API_KEY ? 'resend' : '';
const FROM = process.env.MAIL_FROM || '';
const REPLY_TO = process.env.MAIL_REPLY_TO || site.email;

export const KIND = {
  confirmation: 'Confirmation de RDV',
  rappel_rdv: 'Rappel de RDV',
  echeance: 'Rappel d’échéance',
};

export const mailStatus = () => ({ configured: !!(PROVIDER && FROM), provider: PROVIDER, from: FROM, replyTo: REPLY_TO });

function parseFrom(from) {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, ''), email: m[2] } : { name: site.name, email: from.trim() };
}

async function deliver({ to, subject, html, text }) {
  const from = parseFrom(FROM);
  if (PROVIDER === 'brevo') {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: from, to: [{ email: to }], replyTo: { email: REPLY_TO }, subject, htmlContent: html, textContent: text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`Brevo ${res.status} : ${(await res.text()).slice(0, 200)}`);
    return;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, html, text }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Resend ${res.status} : ${(await res.text()).slice(0, 200)}`);
}

/** Envoie et journalise. Ne lève jamais d'erreur. */
export async function sendMail({ bookingId = null, kind, to, refKey = '', subject, html, text }) {
  if (!mailStatus().configured) return { error: 'L’envoi d’e-mails n’est pas configuré.' };
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return { error: 'Adresse e-mail absente ou invalide.' };
  try {
    await deliver({ to, subject, html, text });
    db.prepare('INSERT INTO email_log (booking_id, kind, email, subject, ref_key, status) VALUES (?, ?, ?, ?, ?, ?)').run(bookingId, kind, to, subject, refKey, 'sent');
    return { ok: true };
  } catch (e) {
    console.error(`E-mail ${kind} → ${to} :`, e.message);
    db.prepare('INSERT INTO email_log (booking_id, kind, email, subject, ref_key, status, error) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(bookingId, kind, to, subject, refKey, 'error', e.message.slice(0, 300));
    return { error: e.message };
  }
}

export const alreadySent = (kind, refKey) =>
  !!db.prepare("SELECT 1 FROM email_log WHERE kind = ? AND ref_key = ? AND status = 'sent'").get(kind, refKey);

// ---------------------------------------------------------------- Désinscription (rappels d'échéance)
const secret = () => process.env.MAIL_SECRET || process.env.ADMIN_PASSWORD || db.prepare('SELECT pass_hash FROM admins ORDER BY id LIMIT 1').get()?.pass_hash || 'ct';
export const optoutSig = (email) => crypto.createHmac('sha256', secret()).update(`optout:${email.toLowerCase()}`).digest('base64url').slice(0, 22);
export const optoutUrl = (email) => `${site.baseUrl}/rappels/desabonner?e=${encodeURIComponent(email)}&s=${optoutSig(email)}`;
export const isOptedOut = (email) => !!db.prepare('SELECT 1 FROM email_optout WHERE email = ?').get(String(email).toLowerCase());
export const optOut = (email) => db.prepare('INSERT OR IGNORE INTO email_optout (email) VALUES (?)').run(String(email).toLowerCase());

// ---------------------------------------------------------------- Gabarit HTML
function layout({ preheader, title, intro, rows = [], buttons = [], outro = '', footerNote = '' }) {
  const c = centers.colmar || Object.values(centers)[0];
  const logo = site.logo ? `${site.baseUrl}${site.logo}` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f2ee;font-family:Arial,Helvetica,sans-serif;color:#10213b;">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f2ee;padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e1ddd3;">
  <tr><td style="padding:20px 28px;border-bottom:3px solid #d10a0b;">
    ${logo ? `<img src="${logo}" alt="${esc(site.name)}" width="91" height="60" style="display:block;border:0;">` : `<strong style="font-size:20px;">${esc(site.name)}</strong>`}
  </td></tr>
  <tr><td style="padding:28px 28px 8px;">
    <h1 style="margin:0 0 12px;font-size:22px;line-height:1.25;color:#10213b;">${esc(title)}</h1>
    <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#39404b;">${intro}</p>
    ${rows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e1ddd3;margin-bottom:20px;">
      ${rows.map(([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #e1ddd3;color:#687080;font-size:14px;width:120px;vertical-align:top;">${esc(k)}</td><td style="padding:10px 0;border-bottom:1px solid #e1ddd3;font-size:14px;font-weight:bold;">${v}</td></tr>`).join('')}
    </table>` : ''}
    ${buttons.map(([label, href, primary]) => `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 10px 0;padding:12px 18px;border-radius:6px;font-size:15px;font-weight:bold;text-decoration:none;${primary ? 'background:#d10a0b;color:#ffffff;' : 'background:#ffffff;color:#10213b;border:1px solid #cbc6ba;'}">${esc(label)}</a>`).join('')}
    ${outro ? `<p style="margin:12px 0 0;font-size:14px;line-height:1.55;color:#39404b;">${outro}</p>` : ''}
  </td></tr>
  <tr><td style="padding:20px 28px 24px;font-size:13px;line-height:1.5;color:#687080;">
    <strong style="color:#10213b;">${esc(c.name)}</strong><br>${esc(c.street)}, ${esc(c.zip)} ${esc(c.city)}<br>
    <a href="tel:${c.phoneIntl}" style="color:#10213b;">${esc(c.phone)}</a>${c.mobile ? ` · <a href="tel:${c.mobileIntl}" style="color:#10213b;">${esc(c.mobile)}</a>` : ''}
    ${footerNote ? `<br><br>${footerNote}` : ''}
  </td></tr>
</table></td></tr></table></body></html>`;
}

const textify = (html) => html.replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|tr|h1|table)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n\s*\n+/g, '\n\n').trim();

const mapsUrl = (c) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${c.street}, ${c.zip} ${c.city}`)}`;

function rdvRows(b) {
  const c = centers[b.center_id];
  return [
    ['Date', esc(fmtDateLong(b.date))],
    ['Heure', `${esc(fmtHour(b.start_time))} <span style="font-weight:normal;color:#687080;">(arrivez 5 min avant)</span>`],
    ['Prestation', `${esc(b.service_name)} — ${euros(b.price_cents)}`],
    ...(b.deposit_status === 'paid' ? [['Acompte', `${euros(b.deposit_cents)} payé en ligne · reste ${euros(b.price_cents - b.deposit_cents)} au centre`]] : []),
    ['Véhicule', esc([b.plate, b.vehicle].filter(Boolean).join(' · ') || '—')],
    ['Adresse', `${esc(c.street)}, ${esc(c.zip)} ${esc(c.city)}`],
  ];
}

export function tplConfirmation(b) {
  const c = centers[b.center_id];
  const subject = `Rendez-vous confirmé le ${fmtDateNum(b.date)} à ${fmtHour(b.start_time)} – ${site.name}`;
  const html = layout({
    preheader: `Contrôle technique le ${fmtDateLong(b.date)} à ${fmtHour(b.start_time)}.`,
    title: 'Votre rendez-vous est confirmé',
    intro: `Bonjour ${esc(b.first_name || b.last_name)},<br>nous avons bien enregistré votre contrôle technique. Voici le récapitulatif :`,
    rows: rdvRows(b),
    buttons: [['Ajouter à mon agenda', `${site.baseUrl}/rendez-vous/ics/${b.token}`, true], ['Itinéraire', mapsUrl(c)], ['Gérer / annuler', `${site.baseUrl}/rendez-vous/gerer/${b.token}`]],
    outro: 'Pensez à apporter la <strong>carte grise originale</strong> (et le procès-verbal précédent s’il s’agit d’une contre-visite). Le règlement se fait au centre.',
    footerNote: `Référence ${esc(b.ref)}`,
  });
  return { subject, html, text: textify(html) };
}

export function tplRappelRdv(b) {
  const c = centers[b.center_id];
  const tomorrow = b.date === addDays(parisNow().date, 1);
  const subject = `${tomorrow ? 'Demain' : `Le ${fmtDateNum(b.date)}`} à ${fmtHour(b.start_time)} : votre contrôle technique – ${site.name}`;
  const html = layout({
    preheader: `Rappel : contrôle technique ${tomorrow ? 'demain' : `le ${fmtDateLong(b.date)}`} à ${fmtHour(b.start_time)}.`,
    title: tomorrow ? 'Rappel : votre contrôle technique demain' : 'Rappel de votre rendez-vous',
    intro: `Bonjour ${esc(b.first_name || b.last_name)},<br>nous vous attendons pour le contrôle technique de votre véhicule.`,
    rows: rdvRows(b),
    buttons: [['Itinéraire', mapsUrl(c), true], ['Gérer / annuler', `${site.baseUrl}/rendez-vous/gerer/${b.token}`]],
    outro: `N’oubliez pas la <strong>carte grise originale</strong>. Un empêchement ? Annulez en un clic ou appelez-nous au ${esc(c.phone)} pour libérer le créneau.`,
    footerNote: `Référence ${esc(b.ref)}`,
  });
  return { subject, html, text: textify(html) };
}

export function tplEcheance(b, due) {
  const c = centers[b.center_id];
  const subject = `Votre contrôle technique arrive à échéance (${fmtDateNum(due)}) – ${site.name}`;
  const book = `${site.baseUrl}/rendez-vous?centre=${b.center_id}&prestation=${b.service_id === 'contre-visite' ? 'vl' : b.service_id}`;
  const html = layout({
    preheader: `Le prochain contrôle technique de ${b.plate} est à faire avant le ${fmtDateLong(due)}.`,
    title: 'Votre prochain contrôle technique approche',
    intro: `Bonjour ${esc(b.first_name || b.last_name)},<br>le dernier contrôle technique de votre véhicule <strong>${esc(b.plate)}</strong>${b.vehicle ? ` (${esc(b.vehicle)})` : ''} a été réalisé chez nous le ${esc(fmtDateLong(b.date))}. Le suivant doit être fait <strong>avant le ${esc(fmtDateLong(due))}</strong>.`,
    rows: [['Échéance', esc(fmtDateLong(due))], ['Véhicule', esc([b.plate, b.vehicle].filter(Boolean).join(' · '))], ['Centre', `${esc(c.name)}, ${esc(c.street)}`]],
    buttons: [['Réserver mon créneau', book, true], [`Appeler le ${c.phone}`, `tel:${c.phoneIntl}`]],
    outro: 'Vous pouvez passer votre contrôle jusqu’à 6 mois avant l’échéance sans rien perdre : la date du contrôle suivant est calculée à partir de l’échéance.',
    footerNote: `Vous recevez ce rappel car votre véhicule a été contrôlé chez ${esc(site.name)}. <a href="${optoutUrl(b.email)}" style="color:#687080;">Ne plus recevoir ces rappels</a>.`,
  });
  return { subject, html, text: textify(html) };
}

// ---------------------------------------------------------------- Sélections
const SELECT = 'SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id';
export const getBooking = (id) => db.prepare(`${SELECT} WHERE b.id = ?`).get(id);

/** RDV confirmés d'une date, avec l'état du rappel. */
export function rdvForDate(date) {
  return db.prepare(`${SELECT} WHERE b.date = ? AND b.status = 'confirmed' ORDER BY b.start_time`).all(date)
    .map((b) => ({ ...b, reminded: alreadySent('rappel_rdv', `rdv:${b.id}`) }));
}

/** Véhicules dont le contrôle arrive à échéance dans les N prochains jours (dernier contrôle effectué + 2 ans, collection + 5 ans). */
export function dueSoon(days = 45) {
  const today = parisNow().date;
  const rows = db.prepare(`${SELECT} WHERE b.status = 'done' AND b.service_id != 'contre-visite' AND b.plate != '' ORDER BY b.date DESC`).all();
  const seen = new Set();
  const out = [];
  for (const b of rows) {
    if (seen.has(b.plate)) continue; // dernier contrôle par véhicule
    seen.add(b.plate);
    const years = b.service_id === 'collection' ? 5 : 2;
    const due = `${Number(b.date.slice(0, 4)) + years}${b.date.slice(4) === '-02-29' ? '-02-28' : b.date.slice(4)}`;
    if (due < today || due > addDays(today, days)) continue;
    // Déjà revenu depuis (nouveau RDV non annulé) ?
    const booked = db.prepare("SELECT 1 FROM bookings WHERE plate = ? AND date > ? AND status != 'cancelled'").get(b.plate, b.date);
    out.push({ ...b, due, booked: !!booked, optedOut: isOptedOut(b.email), reminded: alreadySent('echeance', `ech:${b.plate}:${due}`) });
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

// ---------------------------------------------------------------- Actions groupées
export async function sendRdvReminder(b) {
  const t = tplRappelRdv(b);
  return sendMail({ bookingId: b.id, kind: 'rappel_rdv', to: b.email, refKey: `rdv:${b.id}`, ...t });
}

export async function sendEcheance(b) {
  if (isOptedOut(b.email)) return { error: 'Le client a refusé les rappels.' };
  const t = tplEcheance(b, b.due);
  return sendMail({ bookingId: b.id, kind: 'echeance', to: b.email, refKey: `ech:${b.plate}:${b.due}`, ...t });
}

export async function sendConfirmation(b) {
  const t = tplConfirmation(b);
  return sendMail({ bookingId: b.id, kind: 'confirmation', to: b.email, refKey: `conf:${b.id}`, ...t });
}

/**
 * Tâche quotidienne (Vercel Cron) :
 *  - rappel des RDV du lendemain non encore prévenus ;
 *  - relance des véhicules dont l'échéance tombe dans les N jours (un seul envoi par échéance).
 */
export async function runDailyReminders({ force = false } = {}) {
  const auto = getAuto();
  const tomorrow = addDays(parisNow().date, 1);
  const out = { date: tomorrow, rdv: { sent: 0, failed: 0, enabled: auto.rdv || force }, echeance: { sent: 0, failed: 0, enabled: auto.echeance || force, days: auto.days } };
  if (auto.rdv || force) {
    for (const b of rdvForDate(tomorrow)) {
      if (b.reminded || !b.email) continue;
      const r = await sendRdvReminder(b);
      if (r.ok) out.rdv.sent++; else out.rdv.failed++;
    }
  }
  if (auto.echeance || force) {
    for (const b of dueSoon(auto.days)) {
      if (b.reminded || b.booked || b.optedOut || !b.email) continue;
      const r = await sendEcheance(b);
      if (r.ok) out.echeance.sent++; else out.echeance.failed++;
    }
  }
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run('last_auto_run', JSON.stringify({ at: new Date().toISOString(), ...out }));
  return out;
}

export function lastAutoRun() {
  const r = db.prepare("SELECT value FROM settings WHERE key = 'last_auto_run'").get();
  try { return r ? JSON.parse(r.value) : null; } catch { return null; }
}

export const recentLog = (limit = 30) => db.prepare('SELECT l.*, b.ref FROM email_log l LEFT JOIN bookings b ON b.id = l.booking_id ORDER BY l.id DESC LIMIT ?').all(limit);
