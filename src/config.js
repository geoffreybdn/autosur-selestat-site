// Informations de l'entreprise. À COMPLÉTER avec les vraies données
// (adresses, téléphones, numéros d'agrément, mentions légales) avant la mise en ligne.
// Les horaires, tarifs et capacités se gèrent depuis l'espace admin (/admin).

export const site = {
  name: 'Autosur Contrôle Technique',
  shortName: 'Autosur Sélestat · Colmar',
  network: 'Autosur',
  // Déposez le logo officiel fourni par le réseau (PNG ou SVG) puis indiquez son chemin, ex. '/assets/img/logo-autosur.png'
  logo: '',
  googleRating: { value: '4,5', count: 229, url: 'https://www.google.com/maps/search/?api=1&query=AUTOSUR+Contr%C3%B4le+Technique+S%C3%A9lestat' },
  baseUrl: (process.env.BASE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`)
    || 'http://localhost:3000').replace(/\/$/, ''),
  // Tant que le site n'a pas son domaine définitif, il n'est pas indexé par Google.
  noindex: !!process.env.NOINDEX || (!!process.env.VERCEL && !process.env.BASE_URL),
  email: 'idealct67@gmail.com',
  payment: ['Carte bancaire', 'Espèces', 'Chèque'],
  legal: {
    company: 'À COMPLÉTER (raison sociale, ex. Idéal CT 67)',
    capital: 'À COMPLÉTER',
    siret: 'À COMPLÉTER',
    rcs: 'À COMPLÉTER',
    address: '5 rue Westrich, 67600 Sélestat',
    director: 'Prénom Nom',
    host: 'Nom de l’hébergeur — adresse — téléphone',
  },
};

export const centers = {
  selestat: {
    id: 'selestat',
    slug: 'controle-technique-selestat',
    name: 'Centre de Sélestat',
    city: 'Sélestat',
    department: 'Bas-Rhin',
    street: '5 rue Westrich',
    zip: '67600',
    phone: '03 88 82 70 40',
    phoneIntl: '+33388827040',
    email: 'idealct67@gmail.com',
    agrement: 'À COMPLÉTER',
    geo: { lat: 48.2510, lng: 7.4610 }, // À VÉRIFIER (coordonnées exactes sur Google Maps)
    formerName: 'Securitest',
    landmark: 'à côté du restaurant Le Royaume des Cigognes',
    access:
      'Rue Westrich, à côté du restaurant Le Royaume des Cigognes, près de la D1083. Parking clients devant le centre. Avec ou sans rendez-vous.',
    areaServed: [
      'Sélestat', 'Châtenois', 'Scherwiller', 'Kintzheim', 'Ebersheim', 'Muttersholtz',
      'Dambach-la-Ville', 'Marckolsheim', 'Sundhouse', 'Benfeld', 'Villé', 'Orschwiller',
    ],
    intro:
      'Le centre Autosur de Sélestat (anciennement Securitest), rue Westrich, accueille les automobilistes du Centre-Alsace, ' +
      'du Ried et du Val de Villé. Nos contrôleurs agréés réalisent le contrôle technique des voitures, utilitaires légers, ' +
      'camping-cars et véhicules de collection, avec ou sans rendez-vous.',
  },
  colmar: {
    id: 'colmar',
    slug: 'controle-technique-colmar',
    name: 'Centre de Colmar',
    city: 'Colmar',
    department: 'Haut-Rhin',
    street: 'À COMPLÉTER (adresse)',
    zip: '68000',
    phone: '03 89 00 00 00', // À COMPLÉTER
    phoneIntl: '+33389000000', // À COMPLÉTER
    email: 'idealct67@gmail.com',
    agrement: 'À COMPLÉTER',
    geo: { lat: 48.0939, lng: 7.3711 },
    access:
      'À COMPLÉTER : accès, parking, repères. Avec ou sans rendez-vous.',
    areaServed: [
      'Colmar', 'Horbourg-Wihr', 'Wintzenheim', 'Ingersheim', 'Turckheim', 'Houssen',
      'Sainte-Croix-en-Plaine', 'Andolsheim', 'Bischwihr', 'Kaysersberg', 'Munster', 'Riquewihr',
    ],
    intro:
      'Notre centre Autosur de Colmar dessert Colmar, la vallée de Munster, la route des vins et la plaine du Haut-Rhin. ' +
      'Même équipe, mêmes tarifs et même exigence qu’à Sélestat.',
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
