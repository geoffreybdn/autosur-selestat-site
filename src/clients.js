// Fichier clients : particuliers et professionnels, historique des RDV, véhicules, accès « espace pro ».
import crypto from 'node:crypto';
import { db, hashPassword, verifyPassword } from './db.js';
import { parisNow, addDays } from './time.js';

db.exec(`
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'particulier',
  company TEXT NOT NULL DEFAULT '',
  last_name TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  deposit_exempt INTEGER NOT NULL DEFAULT 0,
  pro_access INTEGER NOT NULL DEFAULT 0,
  pass_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_clients_email ON clients(email);
CREATE INDEX IF NOT EXISTS idx_clients_phone ON clients(phone);
CREATE TABLE IF NOT EXISTS pro_sessions (
  token TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL,
  csrf TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
`);
for (const col of ['client_id INTEGER', 'lane INTEGER', "promo_code TEXT NOT NULL DEFAULT ''", "po_number TEXT NOT NULL DEFAULT ''", "payment_status TEXT NOT NULL DEFAULT 'unpaid'"]) {
  try { db.exec(`ALTER TABLE bookings ADD COLUMN ${col}`); } catch { /* déjà présente */ }
}
for (const col of ["category TEXT NOT NULL DEFAULT 'Contrôle technique périodique'", "color TEXT NOT NULL DEFAULT '#9aa3ad'", "visibility TEXT NOT NULL DEFAULT 'public'"]) {
  try { db.exec(`ALTER TABLE services ADD COLUMN ${col}`); } catch { /* déjà présente */ }
}
try { db.exec('CREATE INDEX IF NOT EXISTS idx_bookings_client ON bookings(client_id)'); } catch { /* */ }

/** Catégories et couleurs par défaut des prestations d'origine (n'écrase pas un réglage fait dans l'admin). */
const SERVICE_META = {
  vl: ['Contrôle technique périodique', '#8a8a1f'], hybride: ['Contrôle technique périodique', '#e8585e'],
  utilitaire: ['Contrôle technique périodique', '#d89a1e'], campingcar: ['Contrôle technique périodique', '#e8585e'],
  collection: ['Contrôle technique périodique', '#f0a5b8'], 'contre-visite': ['Contre-visite', '#3b82f6'],
};
export function ensureServiceMeta() {
  const up = db.prepare("UPDATE services SET category = ?, color = ? WHERE id = ? AND color = '#9aa3ad'");
  for (const [id, [cat, color]] of Object.entries(SERVICE_META)) up.run(cat, color, id);
}

export const CLIENT_TYPES = { particulier: 'Particulier', pro: 'Professionnel' };
export const VISIBILITY = { public: 'Tout le monde (site)', pro: 'Pros + admin', admin: 'Admin uniquement' };
export const CATEGORIES = ['Contrôle technique périodique', 'Contre-visite', 'Contrôle pollution', 'Contrôle volontaire', 'Prestation diverse', 'Offres et promotions'];

const digits = (s) => String(s || '').replace(/\D/g, '').replace(/^33/, '0');
const normEmail = (s) => String(s || '').trim().toLowerCase();

export const getClient = (id) => db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
export const clientByEmail = (email) => (normEmail(email) ? db.prepare('SELECT * FROM clients WHERE email = ? ORDER BY id LIMIT 1').get(normEmail(email)) : null);

/** Retrouve le client par e-mail, puis par téléphone ; le crée sinon. Complète les champs vides. */
export function findOrCreateClient({ last_name = '', first_name = '', email = '', phone = '', company = '' }) {
  const e = normEmail(email);
  const p = digits(phone);
  let c = (e && db.prepare('SELECT * FROM clients WHERE email = ? ORDER BY id LIMIT 1').get(e))
    || (p.length >= 9 && db.prepare("SELECT * FROM clients WHERE replace(replace(replace(phone, ' ', ''), '.', ''), '+33', '0') = ? ORDER BY id LIMIT 1").get(p));
  if (!c) {
    if (!last_name && !e && !p) return null;
    db.prepare('INSERT INTO clients (last_name, first_name, email, phone, company) VALUES (?, ?, ?, ?, ?)').run(last_name, first_name, e, phone, company);
    return getClient(Number(db.prepare('SELECT last_insert_rowid() AS id').get().id));
  }
  const upd = {};
  if (!c.last_name && last_name) upd.last_name = last_name;
  if (!c.first_name && first_name) upd.first_name = first_name;
  if (!c.email && e) upd.email = e;
  if (!c.phone && phone) upd.phone = phone;
  const keys = Object.keys(upd);
  if (keys.length) db.prepare(`UPDATE clients SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => upd[k]), c.id);
  return keys.length ? getClient(c.id) : c;
}

/** Rattache aux fiches clients les RDV qui n'en ont pas encore (anciens RDV, données de démonstration). */
export function linkOrphans(limit = 1000) {
  const rows = db.prepare('SELECT id, last_name, first_name, email, phone FROM bookings WHERE client_id IS NULL ORDER BY id LIMIT ?').all(limit);
  const set = db.prepare('UPDATE bookings SET client_id = ? WHERE id = ?');
  for (const b of rows) {
    const c = findOrCreateClient(b);
    if (c) set.run(c.id, b.id);
  }
  return rows.length;
}

/** Recherche par nom, prénom, société, téléphone, e-mail ou immatriculation. */
export function searchClients(q, limit = 8) {
  linkOrphans();
  const s = String(q || '').trim();
  if (s.length < 2) return [];
  const like = `%${s}%`;
  const plate = `%${s.replace(/[-\s]/g, '').toUpperCase()}%`;
  const tel = digits(s);
  const ids = db.prepare(`
    SELECT id FROM clients WHERE last_name LIKE ? OR first_name LIKE ? OR company LIKE ? OR email LIKE ? OR (last_name || ' ' || first_name) LIKE ? OR (first_name || ' ' || last_name) LIKE ?
      ${tel.length >= 4 ? "OR replace(replace(replace(phone, ' ', ''), '.', ''), '+33', '0') LIKE ?" : ''}
    UNION SELECT client_id FROM bookings WHERE client_id IS NOT NULL AND replace(replace(plate, '-', ''), ' ', '') LIKE ?
    LIMIT ?`).all(like, like, like, like, like, like, ...(tel.length >= 4 ? [`%${tel}%`] : []), plate, limit).map((r) => r.id);
  return ids.map((id) => summary(getClient(id))).filter(Boolean);
}

/** Véhicules connus d'un client (dernier passage, échéance du prochain contrôle). */
export function vehiclesOf(clientId) {
  const rows = db.prepare(`SELECT plate, vehicle, fuel, service_id, date, status FROM bookings WHERE client_id = ? AND plate != '' ORDER BY date DESC, start_time DESC`).all(clientId);
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.plate)) map.set(r.plate, { plate: r.plate, vehicle: r.vehicle, fuel: r.fuel, visits: 0, lastDone: null, due: null });
    const v = map.get(r.plate);
    v.visits++;
    if (!v.vehicle && r.vehicle) v.vehicle = r.vehicle;
    if (r.status === 'done' && !v.lastDone && r.service_id !== 'contre-visite') {
      v.lastDone = r.date;
      v.due = `${Number(r.date.slice(0, 4)) + (r.service_id === 'collection' ? 5 : 2)}${r.date.slice(4) === '-02-29' ? '-02-28' : r.date.slice(4)}`;
    }
  }
  return [...map.values()];
}

export function historyOf(clientId, limit = 50) {
  return db.prepare(`SELECT b.id, b.ref, b.date, b.start_time, b.status, b.plate, b.vehicle, b.price_cents, b.payment_status, b.deposit_status, b.deposit_cents, b.source, s.name AS service_name
    FROM bookings b JOIN services s ON s.id = b.service_id WHERE b.client_id = ? ORDER BY b.date DESC, b.start_time DESC LIMIT ?`).all(clientId, limit);
}

export function summary(c) {
  if (!c) return null;
  const stats = db.prepare(`SELECT COUNT(*) AS n, SUM(status = 'done') AS done, SUM(status = 'no_show') AS noshow, MAX(CASE WHEN status = 'done' THEN date END) AS last
    FROM bookings WHERE client_id = ?`).get(c.id);
  return {
    id: c.id, type: c.type, company: c.company, last_name: c.last_name, first_name: c.first_name, email: c.email, phone: c.phone,
    deposit_exempt: !!c.deposit_exempt, pro_access: !!c.pro_access, notes: c.notes,
    count: stats.n || 0, done: stats.done || 0, noshow: stats.noshow || 0, last: stats.last || null,
    vehicles: vehiclesOf(c.id),
  };
}

/** Nombre de RDV à venir (non annulés) d'une personne : même fiche, même e-mail ou même téléphone. */
export function activeFutureCount({ clientId = 0, email = '', phone = '' }) {
  const today = parisNow().date;
  const tel = digits(phone);
  return db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE date >= ? AND status NOT IN ('cancelled', 'done', 'no_show')
    AND NOT (status = 'pending' AND created_at < datetime('now', '-35 minutes'))
    AND (client_id = ? OR (? != '' AND lower(email) = ?) OR (? != '' AND replace(replace(replace(phone, ' ', ''), '.', ''), '+33', '0') = ?))`)
    .get(today, clientId, normEmail(email), normEmail(email), tel.length >= 9 ? tel : '', tel).n;
}

// ---------------------------------------------------------------- Espace professionnel
const PRO_TTL = 30 * 24 * 3600 * 1000;

export function proLogin(email, password) {
  const c = db.prepare("SELECT * FROM clients WHERE email = ? AND type = 'pro' AND pro_access = 1 AND pass_hash != '' ORDER BY id LIMIT 1").get(normEmail(email));
  if (!c || !verifyPassword(String(password || ''), c.pass_hash)) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM pro_sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('INSERT INTO pro_sessions (token, client_id, csrf, expires_at) VALUES (?, ?, ?, ?)').run(token, c.id, crypto.randomBytes(24).toString('base64url'), Date.now() + PRO_TTL);
  return { token, maxAge: PRO_TTL / 1000 };
}

export function proSession(token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM pro_sessions WHERE token = ?').get(token);
  if (!s || s.expires_at < Date.now()) return null;
  const c = getClient(s.client_id);
  if (!c || c.type !== 'pro' || !c.pro_access) return null;
  return { ...s, client: c };
}
export const proLogout = (token) => db.prepare('DELETE FROM pro_sessions WHERE token = ?').run(token);

/** Crée ou renouvelle l'accès pro ; renvoie le mot de passe provisoire à communiquer au client. */
export function grantProAccess(clientId) {
  const pw = crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x');
  db.prepare("UPDATE clients SET type = 'pro', pro_access = 1, pass_hash = ? WHERE id = ?").run(hashPassword(pw), clientId);
  db.prepare('DELETE FROM pro_sessions WHERE client_id = ?').run(clientId);
  return pw;
}
export function setProPassword(clientId, pw) {
  db.prepare('UPDATE clients SET pass_hash = ? WHERE id = ?').run(hashPassword(pw), clientId);
}

export const upcomingOf = (clientId) => db.prepare(`SELECT b.*, s.name AS service_name FROM bookings b JOIN services s ON s.id = b.service_id
  WHERE b.client_id = ? AND b.date >= ? AND b.status NOT IN ('cancelled') ORDER BY b.date, b.start_time`).all(clientId, addDays(parisNow().date, 0));
