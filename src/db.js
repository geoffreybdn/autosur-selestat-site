import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { centerList } from './config.js';

// Sur Vercel, seul /tmp est inscriptible (et il est éphémère : base de démonstration uniquement).
const DATA_DIR = process.env.DATA_DIR || (process.env.VERCEL ? '/tmp/ct-data' : path.resolve(import.meta.dirname, '..', 'data'));
mkdirSync(DATA_DIR, { recursive: true });

import { wrap, remoteEnabled } from './store.js';

// Avec Neon (base permanente), la copie locale peut vivre dans /tmp : elle est rechargée au démarrage.
const local = new DatabaseSync(path.join(DATA_DIR, remoteEnabled ? 'ct-cache.sqlite' : 'ct.sqlite'));
local.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
export const db = wrap(local);

db.exec(`
CREATE TABLE IF NOT EXISTS centers (
  id TEXT PRIMARY KEY,
  slot_step INTEGER NOT NULL DEFAULT 15,
  lanes INTEGER NOT NULL DEFAULT 1,
  min_notice_hours INTEGER NOT NULL DEFAULT 2,
  max_days_ahead INTEGER NOT NULL DEFAULT 60,
  online INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS schedule (
  id INTEGER PRIMARY KEY,
  center_id TEXT NOT NULL REFERENCES centers(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS closures (
  id INTEGER PRIMARY KEY,
  center_id TEXT REFERENCES centers(id) ON DELETE CASCADE,
  date_from TEXT NOT NULL,
  date_to TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  ref TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  center_id TEXT NOT NULL REFERENCES centers(id),
  service_id TEXT NOT NULL REFERENCES services(id),
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'confirmed',
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  plate TEXT NOT NULL DEFAULT '',
  vehicle TEXT NOT NULL DEFAULT '',
  fuel TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_day ON bookings(center_id, date);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);

// ---------- Données initiales ----------
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

const DEFAULT_SCHEDULE = {
  colmar: { week: [['07:45', '12:00'], ['13:30', '18:30']], sat: [['08:00', '12:30']], lanes: 2 },
};

const DEFAULT_SERVICES = [
  ['vl', 'Voiture particulière', 'Essence, diesel ou GPL. Contrôle périodique complet, procès-verbal remis sur place.', 8900, 45, 1],
  ['hybride', 'Voiture hybride ou électrique', 'Hybride simple, rechargeable ou 100 % électrique. Mêmes points de contrôle, sans mesure de pollution pour l’électrique.', 8900, 45, 2],
  ['utilitaire', 'Utilitaire léger / 4x4', 'Fourgon, pick-up, 4x4 ou SUV jusqu’à 3,5 t de PTAC.', 9900, 45, 3],
  ['campingcar', 'Camping-car', 'Camping-car et véhicule aménagé jusqu’à 3,5 t. Hauteur maximale 3,40 m.', 10900, 60, 4],
  ['collection', 'Véhicule de collection', 'Véhicule immatriculé en carte grise collection (contrôle tous les 5 ans).', 8900, 60, 5],
  ['contre-visite', 'Contre-visite', 'Vérification des défaillances relevées lors du contrôle initial, dans un délai de 2 mois.', 4000, 30, 6],
];

if (!db.prepare('SELECT COUNT(*) AS n FROM centers').get().n) {
  tx(() => {
    const insC = db.prepare('INSERT INTO centers (id, lanes) VALUES (?, ?)');
    const insS = db.prepare('INSERT INTO schedule (center_id, weekday, start_time, end_time) VALUES (?, ?, ?, ?)');
    for (const c of centerList) {
      const d = DEFAULT_SCHEDULE[c.id] || DEFAULT_SCHEDULE.colmar;
      insC.run(c.id, d.lanes);
      for (let wd = 1; wd <= 5; wd++) for (const [a, b] of d.week) insS.run(c.id, wd, a, b);
      for (const [a, b] of d.sat) insS.run(c.id, 6, a, b);
    }
    const insSv = db.prepare('INSERT INTO services (id, name, description, price_cents, duration_min, sort) VALUES (?, ?, ?, ?, ?, ?)');
    for (const s of DEFAULT_SERVICES) insSv.run(...s);
  });
}
// Un centre ajouté dans config.js après la première installation
for (const c of centerList) db.prepare('INSERT OR IGNORE INTO centers (id) VALUES (?)').run(c.id);

// ---------- Mots de passe ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [saltHex, hashHex] = String(stored).split(':');
  if (!saltHex || !hashHex) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

if (!db.prepare('SELECT COUNT(*) AS n FROM admins').get().n) {
  const user = process.env.ADMIN_USER || 'admin';
  const pw = process.env.ADMIN_PASSWORD || crypto.randomBytes(12).toString('base64url');
  db.prepare('INSERT INTO admins (username, pass_hash) VALUES (?, ?)').run(user, hashPassword(pw));
  if (!remoteEnabled) console.log(`\n  Compte admin créé  →  identifiant : ${user}   mot de passe : ${process.env.ADMIN_PASSWORD ? '(ADMIN_PASSWORD)' : pw}\n  Changez-le depuis /admin/compte.\n`);
}

// ---------- Accès aux données ----------
export const getCenterRow = (id) => db.prepare('SELECT * FROM centers WHERE id = ?').get(id);
export const getService = (id) => db.prepare('SELECT * FROM services WHERE id = ?').get(id);
/** Prestations : all = toutes (admin) ; sinon actives et visibles pour le public ('public') ou les pros ('pro'). */
export const listServices = (all = false, scope = 'public') =>
  db.prepare(`SELECT * FROM services ${all ? '' : `WHERE active = 1 AND visibility IN (${scope === 'pro' ? "'public', 'pro'" : "'public'"})`} ORDER BY sort, price_cents`).all();
export const scheduleFor = (centerId) =>
  db.prepare('SELECT * FROM schedule WHERE center_id = ? ORDER BY weekday, start_time').all(centerId);
export const closuresOn = (centerId, date) =>
  db.prepare('SELECT * FROM closures WHERE (center_id IS NULL OR center_id = ?) AND date_from <= ? AND date_to >= ?').all(centerId, date, date);
// Un RDV « en attente d'acompte » bloque le créneau pendant 35 min, puis le libère s'il n'est pas payé.
export const bookingsOn = (centerId, date, excludeId = 0) =>
  db.prepare(`SELECT * FROM bookings WHERE center_id = ? AND date = ? AND status != 'cancelled' AND id != ?
    AND NOT (status = 'pending' AND created_at < datetime('now', '-35 minutes')) ORDER BY start_time`).all(centerId, date, excludeId);

export function minPrice() {
  return db.prepare("SELECT MIN(price_cents) AS p FROM services WHERE active = 1 AND visibility = 'public' AND id != 'contre-visite'").get().p || 0;
}

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newRef(centerId) {
  const bytes = crypto.randomBytes(6);
  let s = '';
  for (const b of bytes) s += ALPHA[b % ALPHA.length];
  return `${centerId.slice(0, 3).toUpperCase()}-${s}`;
}
export const newToken = () => crypto.randomBytes(24).toString('base64url');
