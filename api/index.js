// Point d'entrée Vercel : toutes les requêtes passent par le même routeur que le serveur local.
import { db } from '../src/db.js';
import { handler } from '../server.js';
import { withStore, init, remoteEnabled } from '../src/store.js';

if (remoteEnabled) {
  // Base permanente (Turso) : chargement des données au démarrage de l'instance.
  await init();
} else if (process.env.DEMO !== '0' && !db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n) {
  // Sans base permanente : base éphémère remplie de RDV fictifs pour la démonstration.
  await import('../scripts/demo.js');
}

export default withStore(handler);
