// Acompte en ligne obligatoire via Stripe Checkout (carte bancaire, Apple Pay, Google Pay).
// Variables d'environnement :
//   STRIPE_SECRET_KEY       clé secrète (sk_live_… ou sk_test_…)
//   STRIPE_WEBHOOK_SECRET   secret de signature du webhook (whsec_…)
// Réglages modifiables dans l'admin (table settings) : activation, montant, délai de remboursement.
import crypto from 'node:crypto';
import { db } from './db.js';
import { site, centers } from './config.js';
import { fmtDateNum, fmtHour, parisNow, toMin, euros } from './time.js';

for (const col of ["deposit_cents INTEGER NOT NULL DEFAULT 0", "deposit_status TEXT NOT NULL DEFAULT ''", 'stripe_session TEXT', 'stripe_payment_intent TEXT', 'paid_at TEXT']) {
  try { db.exec(`ALTER TABLE bookings ADD COLUMN ${col}`); } catch { /* déjà présente */ }
}
db.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');

/** Durée pendant laquelle un créneau reste réservé en attendant le paiement (Stripe impose 30 min minimum). */
export const HOLD_MINUTES = 35;

const KEY = process.env.STRIPE_SECRET_KEY || '';
const WH = process.env.STRIPE_WEBHOOK_SECRET || '';

// Règle pour les particuliers : 'always' = acompte à chaque RDV, 'over_limit' = seulement au-delà de N RDV à venir.
// Les professionnels (et les clients exemptés) ne paient jamais d'acompte.
const DEFAULTS = { deposit_enabled: '1', deposit_cents: '2000', refund_hours: '24', deposit_mode: 'over_limit', deposit_limit: '3' };
export function getDepositSettings() {
  const rows = Object.fromEntries(db.prepare("SELECT key, value FROM settings WHERE key IN ('deposit_enabled', 'deposit_cents', 'refund_hours', 'deposit_mode', 'deposit_limit')").all().map((r) => [r.key, r.value]));
  const v = { ...DEFAULTS, ...rows };
  return {
    enabled: v.deposit_enabled === '1', cents: Number(v.deposit_cents) || 2000, refundHours: Number(v.refund_hours) || 24,
    mode: v.deposit_mode === 'always' ? 'always' : 'over_limit', limit: Math.max(1, Number(v.deposit_limit) || 3),
  };
}
export function setDepositSettings({ enabled, cents, refundHours, mode, limit }) {
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  up.run('deposit_mode', mode === 'always' ? 'always' : 'over_limit');
  up.run('deposit_limit', String(Math.max(1, Math.min(20, Number(limit) || 3))));
  up.run('deposit_enabled', enabled ? '1' : '0');
  up.run('deposit_cents', String(Math.max(100, Math.min(20000, Math.round(cents)))));
  up.run('refund_hours', String([0, 12, 24, 48, 72].includes(refundHours) ? refundHours : 24));
}

export const stripeStatus = () => ({ configured: !!KEY, webhook: !!WH, test: KEY.startsWith('sk_test_'), webhookUrl: `${site.baseUrl}/api/stripe/webhook` });

/** L'acompte s'applique-t-il aux réservations en ligne ? (réglage actif + Stripe configuré) */
export function depositActive() {
  const s = getDepositSettings();
  return s.enabled && !!KEY ? s : null;
}

/**
 * Montant de l'acompte pour une réservation en ligne (jamais plus que le prix).
 * ctx : { pro, exempt, activeCount } — activeCount = RDV à venir déjà pris par la personne.
 */
export const depositFor = (priceCents, ctx = {}) => {
  const s = depositActive();
  if (!s || ctx.pro || ctx.exempt) return 0;
  if (s.mode === 'over_limit' && (ctx.activeCount ?? 0) < s.limit) return 0;
  return Math.min(s.cents, priceCents);
};

// ---------------------------------------------------------------- API Stripe (sans dépendance)
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, key, out); else out.append(key, String(v));
  }
  return out;
}

async function stripe(method, path, body) {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: body ? form(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Stripe : ${data.error?.message || res.status}`);
  return data;
}

const SELECT = 'SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id';
export const bookingById = (id) => db.prepare(`${SELECT} WHERE b.id = ?`).get(id);
export const bookingByToken = (t) => db.prepare(`${SELECT} WHERE b.token = ?`).get(t);

/** Crée la session de paiement Stripe Checkout pour l'acompte d'un RDV en attente. */
export async function createCheckout(b) {
  const c = centers[b.center_id];
  const session = await stripe('POST', '/checkout/sessions', {
    mode: 'payment',
    locale: 'fr',
    customer_email: b.email || undefined,
    client_reference_id: b.ref,
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    success_url: `${site.baseUrl}/rendez-vous/paiement/${b.token}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${site.baseUrl}/rendez-vous/paiement/${b.token}?annule=1`,
    line_items: {
      0: {
        quantity: 1,
        price_data: {
          currency: 'eur',
          unit_amount: b.deposit_cents,
          product_data: {
            name: `Acompte – contrôle technique ${fmtDateNum(b.date)} à ${fmtHour(b.start_time)}`,
            description: `${b.service_name} · ${c.name} · reste ${euros(b.price_cents - b.deposit_cents)} à régler au centre`,
          },
        },
      },
    },
    metadata: { booking_id: b.id, ref: b.ref },
    payment_intent_data: { description: `Acompte RDV ${b.ref} – ${site.name}`, metadata: { booking_id: b.id, ref: b.ref } },
  });
  db.prepare('UPDATE bookings SET stripe_session = ? WHERE id = ?').run(session.id, b.id);
  return session;
}

export const retrieveSession = (id) => stripe('GET', `/checkout/sessions/${encodeURIComponent(id)}`);

/** Passe un RDV « en attente » à « confirmé » après paiement. Renvoie true si l'état a changé. */
export function markPaid(b, session) {
  if (b.deposit_status === 'paid' || b.deposit_status === 'refunded') return false;
  db.prepare(`UPDATE bookings SET status = CASE WHEN status IN ('pending', 'cancelled') THEN 'confirmed' ELSE status END,
    deposit_status = 'paid', deposit_cents = ?, stripe_payment_intent = ?, paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`)
    .run(session.amount_total ?? b.deposit_cents, session.payment_intent || null, b.id);
  return true;
}

/** Annule un RDV en attente dont le paiement n'a pas abouti (libère le créneau). */
export function releasePending(b, reason) {
  if (b.status !== 'pending') return;
  db.prepare("UPDATE bookings SET status = 'cancelled', deposit_status = 'unpaid', updated_at = datetime('now'), notes = trim(notes || char(10) || ?) WHERE id = ?")
    .run(reason, b.id);
}

/** Libère tous les créneaux bloqués dont le paiement a expiré. */
export function expirePending() {
  db.prepare(`UPDATE bookings SET status = 'cancelled', deposit_status = 'unpaid', updated_at = datetime('now'),
    notes = trim(notes || char(10) || 'Acompte non payé : créneau libéré automatiquement')
    WHERE status = 'pending' AND created_at < datetime('now', ?)`).run(`-${HOLD_MINUTES} minutes`);
}

/** Rembourse l'acompte (annulation dans les délais ou geste commercial). */
export async function refundDeposit(b) {
  if (b.deposit_status !== 'paid' || !b.stripe_payment_intent) return { error: 'Aucun acompte payé à rembourser.' };
  try {
    await stripe('POST', '/refunds', { payment_intent: b.stripe_payment_intent, reason: 'requested_by_customer', metadata: { ref: b.ref } });
    db.prepare("UPDATE bookings SET deposit_status = 'refunded', updated_at = datetime('now') WHERE id = ?").run(b.id);
    return { ok: true };
  } catch (e) {
    return { error: e.message };
  }
}

/** Heures restantes avant le RDV (heure de Paris). */
export function hoursBefore(b) {
  const now = parisNow();
  const days = (Date.parse(`${b.date}T00:00:00Z`) - Date.parse(`${now.date}T00:00:00Z`)) / 86400000;
  return (days * 1440 + toMin(b.start_time) - now.minutes) / 60;
}

/** Vérifie la signature d'un webhook Stripe (en-tête Stripe-Signature). */
export function verifyWebhook(payload, header) {
  if (!WH || !header) return false;
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')).filter((p) => p.length === 2).map(([k, v]) => [k, v]));
  const sigs = header.split(',').filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = crypto.createHmac('sha256', WH).update(`${t}.${payload}`).digest('hex');
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

export const DEPOSIT_LABEL = { '': '', pending: 'En attente', unpaid: 'Non payé', paid: 'Payé', refunded: 'Remboursé', kept: 'Conservé' };
