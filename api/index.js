// Point d'entrée Vercel : toutes les requêtes passent par le même routeur que le serveur local.
import { db } from '../src/db.js';
import { handler } from '../server.js';

// Base éphémère sur Vercel : on la remplit de RDV fictifs au démarrage pour la démonstration.
if (process.env.DEMO !== '0' && !db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n) {
  await import('../scripts/demo.js');
}

export default handler;
