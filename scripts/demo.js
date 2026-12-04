// Remplit la base avec des rendez-vous fictifs sur 3 semaines (démonstration uniquement).
import '../src/payments.js'; // colonnes d'acompte
import * as C from '../src/clients.js';
import { db, getService, newRef, newToken, hashPassword } from '../src/db.js';
import { freeTimes } from '../src/slots.js';
import { parisNow, addDays, toMin, fromMin } from '../src/time.js';
import { centerList } from '../src/config.js';

const NOMS = ['Martin', 'Bernard', 'Muller', 'Schmitt', 'Meyer', 'Weber', 'Klein', 'Wagner', 'Fischer', 'Roth', 'Keller', 'Hoffmann', 'Durand', 'Petit', 'Lefebvre', 'Kieffer', 'Ehrhart', 'Zimmermann', 'Huber', 'Wolff'];
const PRENOMS = ['Julien', 'Camille', 'Thomas', 'Léa', 'Nicolas', 'Sarah', 'Mathieu', 'Claire', 'Antoine', 'Laura', 'Pierre', 'Émilie', 'Marc', 'Julie', 'Luc', 'Anne'];
const VEHICULES = ['Peugeot 308', 'Renault Clio', 'Citroën C3', 'Volkswagen Golf', 'Dacia Sandero', 'Toyota Yaris', 'Renault Kangoo', 'Peugeot 3008', 'Skoda Octavia', 'Ford Transit', 'Fiat Ducato (camping-car)'];
const SERVICES = ['vl', 'vl', 'vl', 'vl', 'hybride', 'utilitaire', 'contre-visite', 'vl', 'campingcar'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const plate = () => { const L = 'ABCDEFGHJKLMNPQRSTVWXYZ'; const l = () => L[Math.floor(Math.random() * L.length)]; return `${l()}${l()}-${String(100 + Math.floor(Math.random() * 900))}-${l()}${l()}`; };

const now = parisNow();
let n = 0;
const ins = db.prepare(`INSERT INTO bookings (ref, token, center_id, service_id, date, start_time, end_time, price_cents, status, first_name, last_name, phone, email, plate, vehicle, fuel, source)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
for (let i = -5; i <= 16; i++) {
  const date = addDays(now.date, i);
  for (const c of centerList) {
    const target = 4 + Math.floor(Math.random() * 9);
    for (let k = 0; k < target; k++) {
      const sid = pick(SERVICES);
      const times = freeTimes({ centerId: c.id, serviceId: sid, date, now, enforceWindow: false });
      if (!times.length) continue;
      const t = pick(times);
      const s = getService(sid);
      const past = i < 0 || (i === 0 && toMin(t) < now.minutes);
      const status = past ? (Math.random() < 0.08 ? 'no_show' : 'done') : Math.random() < 0.05 ? 'cancelled' : 'confirmed';
      const nom = pick(NOMS), prenom = pick(PRENOMS);
      ins.run(newRef(c.id), newToken(), c.id, sid, date, t, fromMin(toMin(t) + s.duration_min), s.price_cents, status, prenom, nom,
        `06 ${String(10 + Math.floor(Math.random() * 89))} ${String(10 + Math.floor(Math.random() * 89))} ${String(10 + Math.floor(Math.random() * 89))} ${String(10 + Math.floor(Math.random() * 89))}`,
        `${prenom}.${nom}@exemple.fr`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), plate(), pick(VEHICULES),
        sid === 'hybride' ? 'Hybride' : pick(['Essence', 'Diesel']), Math.random() < 0.35 ? 'admin' : 'web');
      n++;
    }
  }
}
// Contrôles effectués il y a ~2 ans : alimentent la liste des rappels d'échéance
for (let k = 0; k < 14; k++) {
  const date = addDays(now.date, -730 + 3 + k * 4);
  const c = centerList[0];
  const sid = k % 5 === 0 ? 'hybride' : 'vl';
  const times = freeTimes({ centerId: c.id, serviceId: sid, date, now, enforceWindow: false });
  if (!times.length) continue;
  const s = getService(sid);
  const t = times[k % times.length];
  const nom = pick(NOMS), prenom = pick(PRENOMS);
  ins.run(newRef(c.id), newToken(), c.id, sid, date, t, fromMin(toMin(t) + s.duration_min), s.price_cents, 'done', prenom, nom,
    '06 12 34 56 78', `${prenom}.${nom}@exemple.fr`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), plate(), pick(VEHICULES), 'Essence', 'web');
  n++;
}
// Une partie des réservations en ligne à venir ont payé l'acompte
try {
  db.prepare(`UPDATE bookings SET deposit_cents = 2000, deposit_status = 'paid', paid_at = datetime('now'), stripe_payment_intent = 'pi_demo'
    WHERE source = 'web' AND status = 'confirmed' AND (id % 5) IN (0, 2, 3)`).run();
} catch { /* colonnes d'acompte absentes */ }
// Fiches clients, un garage partenaire avec accès à l'espace pro, quelques prestations du catalogue
C.linkOrphans(5000);
db.prepare("INSERT OR IGNORE INTO services (id, name, description, price_cents, duration_min, sort, category, color, visibility) VALUES ('renault', 'Contrôle obligatoire Renault', 'Tarif partenaire concession', 5000, 30, 20, 'Contrôle technique périodique', '#f2d64b', 'pro')").run();
db.prepare("INSERT OR IGNORE INTO services (id, name, description, price_cents, duration_min, sort, category, color, visibility) VALUES ('promo', 'Contrôle réglementaire promo', 'Offre flyer', 5900, 30, 21, 'Offres et promotions', '#f2d64b', 'admin')").run();
db.prepare("INSERT OR IGNORE INTO services (id, name, description, price_cents, duration_min, sort, category, color, visibility) VALUES ('pollution', 'Contrôle pollution', 'Contrôle complémentaire', 3000, 15, 22, 'Contrôle pollution', '#7dd3fc', 'public')").run();
db.prepare("INSERT INTO clients (type, company, last_name, first_name, email, phone, pro_access, pass_hash) VALUES ('pro', 'Garage Renault Colmar', 'Atelier', 'Service', 'atelier@garage-demo.fr', '03 89 00 11 22', 1, ?)").run(hashPassword('demo-pro-2026'));
const proId = Number(db.prepare('SELECT last_insert_rowid() AS id').get().id);
for (let k = 0; k < 6; k++) {
  const date = addDays(now.date, k + 1);
  const times = freeTimes({ centerId: 'colmar', serviceId: 'renault', date, now, enforceWindow: false });
  if (!times.length) continue;
  const t = times[Math.floor(times.length / 2)];
  ins.run(newRef('colmar'), newToken(), 'colmar', 'renault', date, t, fromMin(toMin(t) + 30), 5000, 'confirmed', 'Service', 'Atelier', '03 89 00 11 22', 'atelier@garage-demo.fr', plate(), pick(['Renault Clio', 'Renault Captur', 'Renault Megane', 'Dacia Duster']), 'Diesel', 'pro');
  db.prepare('UPDATE bookings SET client_id = ? WHERE id = last_insert_rowid()').run(proId);
  n++;
}
db.prepare("UPDATE bookings SET status = 'arrived' WHERE date = ? AND status = 'confirmed' AND id % 3 = 0").run(now.date);
db.prepare("UPDATE bookings SET payment_status = 'paid' WHERE status = 'done' AND id % 2 = 0").run();
// Une fermeture d'exemple
const ferme = addDays(now.date, 9);
db.prepare("INSERT INTO closures (center_id, date_from, date_to, start_time, end_time, reason) VALUES ('colmar', ?, ?, '13:30', '18:00', 'Maintenance banc de freinage')").run(ferme, ferme);
console.log(`${n} rendez-vous de démonstration créés.`);
