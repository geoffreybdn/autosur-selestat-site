# Idéal CT — Contrôle technique Colmar & Sélestat

Site vitrine optimisé pour le référencement local, avec prise de rendez-vous en ligne et espace d'administration.
Il ne dépend d'aucun paquet npm : Node.js ≥ 22.13 suffit, avec SQLite intégré.

## Démarrer

```bash
ADMIN_PASSWORD="un-mot-de-passe-solide" npm start     # http://localhost:3000
npm run demo                                          # (facultatif) charge des RDV fictifs
```

Admin : `/admin` (identifiant `admin`). Si `ADMIN_PASSWORD` n'est pas défini au premier lancement, un mot de passe est généré et affiché dans la console.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `BASE_URL` | URL publique, ex. `https://www.votre-domaine.fr`. Elle sert aux balises canonical, au sitemap et aux données schema.org. **Obligatoire en production.** |
| `PORT` | Port d'écoute (3000 par défaut) |
| `NODE_ENV=production` | Active le cookie `Secure` et le cache des fichiers statiques |
| `TRUST_PROXY=1` | À activer derrière Nginx ou Caddy, pour lire l'IP réelle et limiter le débit |
| `DATA_DIR` | Dossier de la base SQLite (`./data` par défaut) : **à sauvegarder** |

## À personnaliser avant la mise en ligne

`src/config.js` : nom, adresses, téléphones, e-mails, numéros d'agrément, coordonnées GPS, communes desservies, mentions légales.
Les horaires, tarifs, capacités et fermetures se gèrent dans l'admin.

## Fonctionnalités

**Site public**
- Pages : accueil, page de chaque centre, tarifs, guide du contrôle, contre-visite, FAQ, contact et mentions légales.
- SEO : balises title, description et canonical uniques, Open Graph, sitemap.xml et robots.txt.
- Données structurées JSON-LD : `AutoRepair` avec horaires issus de la base, `OfferCatalog` (prix), `FAQPage` et `BreadcrumbList`.
- Rendu côté serveur, sans framework JS. Pages légères et accessibles (clavier, contrastes, `prefers-reduced-motion`).
- Prise de RDV en 4 étapes : centre, véhicule, calendrier avec créneaux en temps réel, coordonnées.
- Page de confirmation avec export agenda (.ics) et annulation par le client, possible jusqu'à 2 h avant le RDV.
- Anti-spam : pot de miel, délai minimal de saisie, limitation de débit, contrôle d'origine.

**Admin**
- Tableau de bord : RDV du jour, taux de remplissage, chiffre d'affaires prévu et encaissé, 7 prochains jours.
- Agenda hebdomadaire par centre, une colonne par ligne de contrôle. Un clic sur un créneau vide crée un RDV pris par téléphone.
- Fiche RDV : déplacement, changement de prestation et de prix, statut (confirmé, effectué, absent, annulé). Option « forcer » pour un RDV en surnombre.
- Liste avec recherche (nom, téléphone, plaque, référence), filtres et export CSV compatible Excel.
- Horaires par jour (matin et après-midi), nombre de lignes, pas des créneaux, délai minimum, horizon de réservation, activation ou suspension de la réservation en ligne.
- Fermetures : journée entière ou plage horaire, par centre ou pour tous. Les RDV à prévenir sont signalés.
- Tarifs et prestations modifiables : la mise à jour est immédiate sur le site et dans les données Google.
- Sécurité : mot de passe haché avec scrypt, session HttpOnly, protection CSRF, limitation des tentatives de connexion.

## Déploiement (VPS)

```bash
# derrière Caddy/Nginx en HTTPS
BASE_URL=https://www.exemple.fr NODE_ENV=production TRUST_PROXY=1 ADMIN_PASSWORD=... node --disable-warning=ExperimentalWarning server.js
```
Utilisez systemd ou pm2 pour le redémarrage automatique, et sauvegardez chaque jour `data/ct.sqlite`.

## Pistes suivantes
- E-mail ou SMS de confirmation et de rappel la veille (SMTP, Brevo, Twilio…).
- Vraies photos des centres sur les pages des centres, avec texte alternatif.
- Fiches Google Business Profile reliées aux pages `/controle-technique-selestat` et `/controle-technique-colmar`.

## Informations à compléter (src/config.js)
- Coordonnées GPS exactes des deux centres.
- Numéros d'agrément des deux centres, raison sociale, SIRET et RCS (mentions légales).
- Logo en haute définition (le fichier actuel vient de l’ancien site, 369 × 243 px).
- Tarifs actuels et horaires exacts : à régler dans l'admin.
- Note Google (`site.googleRating`) : à mettre à jour de temps en temps.

## Reprise de l'ancien site controletechnique-colmar.fr
Les URL de l'ancien site sont conservées ou redirigées en 301 :
- `/controle-technique-kaysersberg-vignoble-rouffach-wintzenheim/` et `/controle-technique-orbey-sainte-croix-en-plaine-eguisheim-munster/` : pages locales réécrites ;
- `/nos-prestations/` → `/tarifs` ; `/contact/` → `/contact` ; `/politique-de-confidentialite/` → `/mentions-legales`.

Pour passer en production sur ce domaine : définir `BASE_URL=https://controletechnique-colmar.fr` dans Vercel (ce qui lève le « noindex »), ajouter le domaine au projet et modifier les DNS chez IONOS.

## Google Agenda
Chaque RDV (en ligne ou saisi dans l'admin) est créé, mis à jour, recoloré selon son statut ou supprimé dans le Google Agenda du centre, via un compte de service :
- `GOOGLE_SERVICE_ACCOUNT_JSON` : contenu du fichier de clé JSON (variable « Sensitive » dans Vercel) ;
- `GOOGLE_CALENDAR_ID` : agenda partagé avec l'adresse du compte de service, droit « Apporter des modifications aux événements ».

Le pas-à-pas est affiché dans l'admin (menu « Google Agenda »), qui propose aussi un test de connexion, une resynchronisation des RDV à venir et un lien d'abonnement iCalendar privé (`/agenda/<clé>.ics`, clé fixée par `CALENDAR_FEED_KEY` si besoin).

## Rappels par e-mail
Menu admin « Rappels e-mail » :
- **Envoi automatique** : interrupteurs « Rappel de RDV » et « Relance d’échéance » (15 à 60 jours avant) + bouton « Lancer l’envoi maintenant ».
- **Rappels de RDV** : liste des RDV d'une date (par défaut demain), sélection et envoi. Envoi automatique chaque jour à 16 h UTC (17 h en hiver) via Vercel Cron (`/api/cron/rappels`, protégé par `CRON_SECRET`), un seul rappel par RDV. Bouton « Envoyer le rappel » aussi sur chaque fiche RDV.
- **Échéances** (manuel ou automatique, X jours avant l’échéance) : véhicules dont le dernier contrôle « Effectué » date de presque 2 ans (5 ans pour un véhicule de collection) → relance avec lien de réservation et lien de désinscription.
- **Historique** des envois ; e-mail de confirmation envoyé automatiquement à chaque réservation en ligne.

Variables : `BREVO_API_KEY` (ou `RESEND_API_KEY`), `MAIL_FROM` (ex. `Idéal CT 68 <rdv@controletechnique-colmar.fr>`, domaine vérifié chez le prestataire), `MAIL_REPLY_TO` (facultatif), `CRON_SECRET`.

## Base de données permanente (Neon)
Sur Vercel, le disque est temporaire. Pour conserver tout ce que fait l'administration (RDV, horaires, tarifs, fermetures, réglages, paiements, mots de passe), le site utilise **Neon** (Postgres serverless, offre gratuite) :
1. Vercel → projet → **Storage** → **Create Database** → **Neon** (région Frankfurt `fra1`/`aws-eu-central-1`), connecter au projet : la variable `DATABASE_URL` est ajoutée automatiquement.
2. Redéployer.

Au premier démarrage, les tables sont créées sur Neon avec les tarifs, horaires et le compte admin (`ADMIN_PASSWORD`). Ensuite (`src/store.js`, sans dépendance) : l'application travaille sur une copie SQLite locale ; des déclencheurs notent les lignes modifiées, qui sont enregistrées sur Neon dans une transaction avant l'envoi de la page ; un numéro de version recharge la copie quand une autre instance a écrit. Sans `DATABASE_URL`, le site utilise un fichier SQLite local (développement ou serveur avec disque).

## Acompte en ligne (Stripe)
Menu admin « Acompte en ligne » : activation, montant (20 € par défaut), délai de remboursement (24 h). Le client paie l'acompte sur Stripe Checkout ; le RDV est « Acompte en attente » (créneau bloqué 35 min) puis « Confirmé ». Annulation en ligne dans le délai : remboursement automatique ; au-delà : acompte conservé. Boutons « Rembourser » / « Marquer conservé » sur la fiche RDV.

Variables : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` ; webhook `https://<domaine>/api/stripe/webhook` avec les événements `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`. Sans clé Stripe, la réservation reste sans acompte.

## Clients, historique et espace pro
- **Fiches clients** créées automatiquement à chaque RDV (rattachement par e-mail ou téléphone). Menu « Clients » : recherche, type Particulier / Professionnel, notes, exemption d'acompte, historique et véhicules (avec prochaine échéance).
- **Formulaire RDV de l'admin** : recherche instantanée (nom, prénom, téléphone, e-mail, immatriculation) → remplit la fiche, propose les véhicules du client, onglet « Historique client ». Champs ligne destinée, heure de fin, code promo, bon de commande, statut de paiement, présence (Pas venu / En attente / Parking / Venu).
- **Prestations** : catégorie, couleur et visibilité (site / pros / admin uniquement) pour les tarifs négociés et les offres.
- **Espace pro** (`/pro`) : accès créé depuis la fiche d'un client professionnel (mot de passe provisoire affiché une fois). Réservation illimitée, sans acompte, prestations « pros », bon de commande, liste et annulation des RDV, véhicules et historique.
- **Acompte des particuliers** : à chaque RDV, ou seulement au-delà de N RDV à venir (3 par défaut), réglage dans « Acompte en ligne ».
