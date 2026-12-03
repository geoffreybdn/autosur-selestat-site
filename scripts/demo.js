// Remplit la base avec des rendez-vous fictifs sur 3 semaines (démonstration uniquement).
import '../src/payments.js'; // colonnes d'acompte
import { db, getService, newRef, newToken } from '../src/db.js';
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
// Une fermeture d'exemple
const ferme = addDays(now.date, 9);
db.prepare("INSERT INTO closures (center_id, date_from, date_to, start_time, end_time, reason) VALUES ('colmar', ?, ?, '13:30', '18:00', 'Maintenance banc de freinage')").run(ferme, ferme);
console.log(`${n} rendez-vous de démonstration créés.`);
