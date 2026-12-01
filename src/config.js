// Informations de l'entreprise. À COMPLÉTER avec les vraies données
// (adresses, téléphones, numéros d'agrément, mentions légales) avant la mise en ligne.
// Les horaires, tarifs et capacités se gèrent depuis l'espace admin (/admin).

export const site = {
  name: 'Idéal CT',
  shortName: 'Idéal CT 67 · 68',
  // Logo du client (récupéré sur controletechnique-colmar.fr) — remplacer par un fichier HD si disponible
  logo: '/assets/img/logo-ideal-ct.jpg',
  // Note Google du centre de Sélestat — à mettre à jour de temps en temps
  googleRating: { value: '4,5', count: 229, label: 'à Sélestat', url: 'https://www.google.com/maps/search/?api=1&query=AUTOSUR+Contr%C3%B4le+Technique+S%C3%A9lestat' },
  baseUrl: (process.env.BASE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    || 'http://localhost:3000').replace(/\/$/, ''),
  // Tant que le site n'a pas son domaine définitif (BASE_URL), il n'est pas indexé par Google.
  noindex: !!process.env.NOINDEX || (!!process.env.VERCEL && !process.env.BASE_URL),
  email: 'idealct68@gmail.com',
  payment: ['Carte bancaire', 'Espèces', 'Chèque'],
  legal: {
    company: 'IDEAL CT 68',
    capital: 'À COMPLÉTER',
    siret: '825 210 826 00012',
    rcs: 'À COMPLÉTER',
    address: '22 rue de la Fecht, 68000 Colmar',
    director: 'À COMPLÉTER',
    host: 'Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis',
    selestatCompany: 'IDEAL CT 67 (à confirmer) — SIRET à compléter',
  },
};

export const centers = {
  colmar: {
    id: 'colmar',
    slug: 'controle-technique-colmar',
    name: 'Idéal CT 68 – Colmar',
    city: 'Colmar',
    department: 'Haut-Rhin',
    street: '22 rue de la Fecht',
    zip: '68000',
    phone: '03 89 41 39 38',
    phoneIntl: '+33389413938',
    mobile: '06 98 26 12 23',
    mobileIntl: '+33698261223',
    email: 'idealct68@gmail.com',
    agrement: 'À COMPLÉTER',
    geo: { lat: 48.0805, lng: 7.3405 }, // À VÉRIFIER sur Google Maps
    access:
      'Rue de la Fecht, à l’ouest de Colmar, accès rapide depuis la route de Munster et la rocade. Parking clients devant l’atelier.',
    areaServed: [
      'Colmar', 'Wintzenheim', 'Ingersheim', 'Turckheim', 'Eguisheim', 'Munster', 'Orbey',
      'Kaysersberg-Vignoble', 'Rouffach', 'Sainte-Croix-en-Plaine', 'Horbourg-Wihr', 'Houssen',
    ],
    intro:
      'Idéal CT 68 est un centre de contrôle technique indépendant installé rue de la Fecht à Colmar. ' +
      'L’équipe contrôle voitures, utilitaires légers, camping-cars et véhicules de collection, et prend le temps ' +
      'd’expliquer chaque point du procès-verbal. Clients de Wintzenheim, Munster, Kaysersberg ou Rouffach : vous êtes à quelques minutes.',
  },
  selestat: {
    id: 'selestat',
    slug: 'controle-technique-selestat',
    name: 'Idéal CT 67 – Sélestat',
    city: 'Sélestat',
    department: 'Bas-Rhin',
    street: '5 rue Westrich',
    zip: '67600',
    phone: '03 88 82 70 40',
    phoneIntl: '+33388827040',
    email: 'idealct67@gmail.com',
    agrement: 'À COMPLÉTER',
    network: 'Autosur',
    formerName: 'Securitest',
    geo: { lat: 48.2510, lng: 7.4610 }, // À VÉRIFIER sur Google Maps
    landmark: 'à côté du restaurant Le Royaume des Cigognes',
    access:
      'Rue Westrich, à côté du restaurant Le Royaume des Cigognes, près de la D1083. Parking clients devant le centre.',
    areaServed: [
      'Sélestat', 'Châtenois', 'Scherwiller', 'Kintzheim', 'Ebersheim', 'Muttersholtz',
      'Dambach-la-Ville', 'Marckolsheim', 'Sundhouse', 'Benfeld', 'Villé', 'Orschwiller',
    ],
    intro:
      'Notre centre de Sélestat (enseigne Autosur, anciennement Securitest), rue Westrich, accueille les automobilistes du Centre-Alsace, ' +
      'du Ried et du Val de Villé, avec ou sans rendez-vous. Même équipe et même exigence qu’à Colmar.',
  },
};

export const centerList = Object.values(centers);

export const STATUS = {
  confirmed: 'Confirmé',
  done: 'Effectué',
  no_show: 'Absent',
  cancelled: 'Annulé',
};

export const FUELS = ['Essence', 'Diesel', 'Hybride', 'Électrique', 'GPL / GNV', 'Autre'];
