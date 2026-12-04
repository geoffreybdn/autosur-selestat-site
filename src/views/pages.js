import { site, centers, centerList, FUELS } from '../config.js';
import { esc } from '../http.js';
import { icon } from './icons.js';
import { layout } from './layout.js';
import { listServices, minPrice } from '../db.js';
import { depositActive } from '../payments.js';
import { weekHours, hoursSummary, openingHoursSpec, openNow } from '../slots.js';
import { euros, fmtDateLong, fmtDateNum, fmtHour, parisNow, isoWeekday } from '../time.js';

// ---------------------------------------------------------------- helpers
const PHOTO_SIZES = { facade: [768, 576], ligne: [1600, 608], echappement: [720, 900], chassis: [540, 810], collection: [768, 560], mercedes: [768, 432] };
export function photo(name, alt, { cls = '', eager = false, sizes = '100vw' } = {}) {
  const [w, h] = PHOTO_SIZES[name] || [800, 600];
  return `<picture class="${cls}"><source type="image/webp" srcset="/assets/img/photos/${name}.webp"><img src="/assets/img/photos/${name}.jpg" alt="${esc(alt)}" width="${w}" height="${h}" sizes="${sizes}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async"></picture>`;
}

/** Carte Google Maps (recherche par adresse : le repère tombe exactement sur le centre). */
export function mapEmbed(c, { title = true } = {}) {
  const q = encodeURIComponent(`${site.name}, ${c.street}, ${c.zip} ${c.city}`);
  return `<div class="map-block">
    ${title ? `<div class="map-head"><h2>Plan d’accès</h2><p>${icon('pin')} <strong>${esc(c.street)}, ${esc(c.zip)} ${esc(c.city)}</strong>${c.landmark ? ` — ${esc(c.landmark)}` : ''}</p></div>` : ''}
    <div class="map-frame">
      <iframe src="https://maps.google.com/maps?q=${q}&amp;z=15&amp;hl=fr&amp;output=embed" title="Carte : ${esc(site.name)}, ${esc(c.street)} à ${esc(c.city)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" allowfullscreen></iframe>
    </div>
    <div class="map-actions">
      <a class="btn btn-primary" href="${mapsUrl(c)}" target="_blank" rel="noopener">${icon('pin')} Itinéraire Google Maps</a>
      <a class="btn btn-ghost" href="https://waze.com/ul?q=${q}&amp;navigate=yes" target="_blank" rel="noopener">Ouvrir dans Waze</a>
      <a class="btn btn-ghost" href="tel:${c.phoneIntl}">${icon('phone')} ${esc(c.phone)}</a>
    </div>
  </div>`;
}

const gallery = () => `
<section class="section section-dark">
  <div class="wrap">
    <div class="section-head">
      <p class="eyebrow eyebrow-inv">L’atelier</p>
      <h2>Un centre équipé, rue de la Fecht</h2>
      <p>Ligne de contrôle complète : banc de freinage, plaque à jeux, fosse, réglophare et analyseur de gaz. De la citadine au véhicule de collection, chaque voiture est inspectée de près.</p>
    </div>
    <div class="gallery">
      ${photo('facade', 'Façade du centre Idéal CT 68, 22 rue de la Fecht à Colmar', { cls: 'g-a', sizes: '(max-width: 760px) 100vw, 50vw' })}
      ${photo('mercedes', 'Mercedes SLS sur la ligne de contrôle technique Idéal CT 68 à Colmar', { cls: 'g-b', sizes: '(max-width: 760px) 100vw, 25vw' })}
      ${photo('collection', 'Contrôle technique d’un véhicule de collection chez Idéal CT 68', { cls: 'g-c', sizes: '(max-width: 760px) 100vw, 25vw' })}
      ${photo('echappement', 'Inspection de la ligne d’échappement et du soubassement sur pont élévateur', { cls: 'g-d', sizes: '(max-width: 760px) 100vw, 25vw' })}
      ${photo('ligne', 'Ligne de contrôle technique avec banc de freinage et plaque à jeux', { cls: 'g-e', sizes: '(max-width: 760px) 100vw, 75vw' })}
    </div>
  </div>
</section>`;
const mapsUrl = (c) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${c.street}, ${c.zip} ${c.city}`)}`;

function businessLd(c) {
  return {
    '@context': 'https://schema.org',
    '@type': 'AutoRepair',
    '@id': `${site.baseUrl}/${c.slug}#centre`,
    name: `${site.name} ${c.city}`,
    ...(c.formerName ? { alternateName: `${c.formerName} ${c.city}` } : {}),
    ...(c.network ? { brand: { '@type': 'Brand', name: c.network } } : {}),
    description: `Centre de contrôle technique automobile agréé à ${c.city} (${c.zip}). Rendez-vous en ligne.`,
    url: `${site.baseUrl}/${c.slug}`,
    telephone: c.phoneIntl,
    email: c.email,
    image: [`${site.baseUrl}/assets/img/photos/facade.jpg`, `${site.baseUrl}/assets/img/photos/ligne.jpg`],
    priceRange: `${euros(minPrice())} – ${euros(Math.max(...listServices().map((s) => s.price_cents)))}`,
    currenciesAccepted: 'EUR',
    paymentAccepted: site.payment.join(', '),
    address: { '@type': 'PostalAddress', streetAddress: c.street, postalCode: c.zip, addressLocality: c.city, addressRegion: 'Grand Est', addressCountry: 'FR' },
    geo: { '@type': 'GeoCoordinates', latitude: c.geo.lat, longitude: c.geo.lng },
    areaServed: c.areaServed.map((n) => ({ '@type': 'City', name: n })),
    openingHoursSpecification: openingHoursSpec(c.id),
    hasOfferCatalog: offerCatalog(),
    potentialAction: { '@type': 'ReserveAction', target: `${site.baseUrl}/rendez-vous?centre=${c.id}`, name: 'Prendre rendez-vous' },
    parentOrganization: { '@id': `${site.baseUrl}/#organisation` },
  };
}

function offerCatalog() {
  return {
    '@type': 'OfferCatalog',
    name: 'Tarifs du contrôle technique',
    itemListElement: listServices().map((s) => ({
      '@type': 'Offer',
      itemOffered: { '@type': 'Service', name: `Contrôle technique – ${s.name}` },
      price: (s.price_cents / 100).toFixed(2),
      priceCurrency: 'EUR',
    })),
  };
}

const orgLd = () => ({
  '@context': 'https://schema.org',
  '@type': 'Organization',
  '@id': `${site.baseUrl}/#organisation`,
  name: site.name,
  url: site.baseUrl,
  logo: `${site.baseUrl}/assets/img/favicon.svg`,
  email: site.email,
  department: centerList.map((c) => ({ '@id': `${site.baseUrl}/${c.slug}#centre` })),
});

function faqLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/<[^>]+>/g, '') } })),
  };
}

const faqList = (items) => `<div class="faq">${items.map(([q, a]) => `
  <details><summary>${esc(q)}</summary><div class="faq-a"><p>${a}</p></div></details>`).join('')}</div>`;

function priceTable(services = listServices(), { compact = false } = {}) {
  return `<table class="prices${compact ? ' prices-compact' : ''}">
  <caption class="sr">Tarifs du contrôle technique</caption>
  <thead><tr><th scope="col">Prestation</th>${compact ? '' : '<th scope="col" class="hide-sm">Durée</th>'}<th scope="col" class="num">Prix TTC</th></tr></thead>
  <tbody>${services.map((s) => `<tr>
    <th scope="row"><span class="p-name">${esc(s.name)}</span>${compact ? '' : `<span class="p-desc">${esc(s.description)}</span>`}</th>
    ${compact ? '' : `<td class="hide-sm">${s.duration_min} min</td>`}
    <td class="num"><strong>${euros(s.price_cents)}</strong></td></tr>`).join('')}
  </tbody></table>`;
}

function hoursTable(centerId) {
  const today = isoWeekday(parisNow().date);
  return `<table class="hours"><tbody>${weekHours(centerId).map((d) => `
    <tr${d.weekday === today ? ' class="is-today"' : ''}><th scope="row">${d.day}</th><td>${d.periods.length ? d.periods.join('<br>') : '<span class="muted">Fermé</span>'}</td></tr>`).join('')}
  </tbody></table>`;
}

function centerCard(c) {
  const st = openNow(c.id);
  return `<article class="center-card">
    ${c.photo ? photo(c.photo, `Façade du centre ${c.name}, ${c.street} à ${c.city}`, { cls: 'center-photo', sizes: '(max-width: 760px) 100vw, 50vw' }) : ''}
    <div class="center-card-head">
      <p class="eyebrow">${esc(c.department)} · ${esc(c.zip.slice(0, 2))}</p>
      <h3><a href="/${c.slug}">Contrôle technique ${esc(c.city)}</a></h3>
      <span class="status ${st.open ? 'is-open' : ''}">${esc(st.label)}</span>
    </div>
    <ul class="center-facts">
      <li>${icon('pin')}<span>${esc(c.street)}<br>${esc(c.zip)} ${esc(c.city)}</span></li>
      <li>${icon('phone')}<a href="tel:${c.phoneIntl}">${esc(c.phone)}</a></li>
      <li>${icon('clock')}<span>${hoursSummary(c.id).map((h) => `${esc(h.days)} : ${esc(h.hours)}`).join('<br>')}</span></li>
    </ul>
    <p class="next-slot" data-next="${c.id}"><span class="muted">Prochain créneau libre…</span></p>
    <div class="center-card-actions">
      <a class="btn btn-primary" href="/rendez-vous?centre=${c.id}">Réserver à ${esc(c.city)}</a>
      <a class="btn btn-ghost" href="/${c.slug}">Infos et accès</a>
    </div>
  </article>`;
}

const ctaBand = (title = 'Votre contrôle technique, sans attendre', sub = 'Choisissez votre créneau en ligne. Confirmation immédiate, annulation possible jusqu’à la veille.') => `
<section class="cta-band">
  <div class="wrap cta-band-in">
    <div><h2>${title}</h2><p>${sub}</p></div>
    <div class="cta-band-actions">
      <a class="btn btn-primary btn-lg" href="/rendez-vous">Prendre rendez-vous ${icon('arrow')}</a>
    </div>
  </div>
</section>`;

// ---------------------------------------------------------------- FAQ data
export const FAQ = [
  ['Quand dois-je faire le contrôle technique de ma voiture ?',
    'Le premier contrôle technique doit être réalisé dans les 6 mois qui précèdent le 4<sup>e</sup> anniversaire de la première immatriculation. Il est ensuite à renouveler tous les 2 ans. La date limite figure sur le procès-verbal et sur la vignette apposée sur le pare-brise.'],
  ['Quels documents apporter le jour du contrôle ?',
    'L’original du certificat d’immatriculation (carte grise) est obligatoire. Pour une contre-visite, apportez aussi le procès-verbal du premier contrôle. Pensez à libérer l’accès au coffre, à la roue de secours et au bouchon de réservoir.'],
  ['Combien de temps dure un contrôle technique ?',
    'Comptez environ 45 minutes pour une voiture particulière et 1 heure pour un camping-car. Vous pouvez patienter dans notre salle d’attente ; le procès-verbal vous est remis et expliqué à la fin du contrôle.'],
  ['Que se passe-t-il en cas de défaillance majeure ?',
    'Le véhicule doit passer une contre-visite dans un délai de 2 mois. Après ce délai, un nouveau contrôle complet est nécessaire. Seuls les points en défaut sont revérifiés lors de la contre-visite.'],
  ['Et en cas de défaillance critique ?',
    'Le véhicule ne peut circuler que jusqu’à minuit le jour du contrôle, le temps de rejoindre un garage pour les réparations. Une contre-visite est ensuite obligatoire.'],
  ['Puis-je venir sans rendez-vous ?',
    'Oui, dans la limite des places disponibles. Le rendez-vous en ligne vous garantit toutefois d’être pris en charge à l’heure, surtout le samedi matin et en fin de mois.'],
  ['Le contrôle technique est-il obligatoire pour vendre ma voiture ?',
    'Oui. Pour vendre un véhicule de plus de 4 ans à un particulier, vous devez remettre à l’acheteur un procès-verbal de moins de 6 mois (ou de moins de 2 mois s’il prévoyait une contre-visite).'],
  ['Comment annuler ou déplacer mon rendez-vous ?',
    'Utilisez le lien reçu sur la page de confirmation, ou appelez directement le centre concerné. L’annulation est gratuite.'],
  ['Quels moyens de paiement acceptez-vous ?',
    `Nous acceptons ${site.payment.join(', ').toLowerCase()}. Le règlement s’effectue au centre, à la fin du contrôle : rien n’est prélevé lors de la réservation en ligne.`],
  ['Que risque-t-on à rouler sans contrôle technique à jour ?',
    'Une amende forfaitaire de 135 € et la possible immobilisation du véhicule. En cas de sinistre, l’absence de contrôle valide peut aussi compliquer les échanges avec votre assureur.'],
];

// ---------------------------------------------------------------- Accueil
export function homePage() {
  const services = listServices();
  const from = euros(minPrice());
  const body = `
<section class="hero">
  <div class="wrap hero-grid">
    <div class="hero-text">
      <p class="eyebrow">Idéal CT 68 · 22 rue de la Fecht</p>
      <h1>Votre contrôle technique à <span class="hl">Colmar</span></h1>
      <p class="lead">Voitures, utilitaires, camping-cars, hybrides et électriques. Un centre indépendant, des contrôleurs qui prennent le temps d’expliquer. Réservez en ligne en deux minutes, payez sur place.</p>
      <ul class="hero-points">
        <li>${icon('check')} À partir de <strong>${from}</strong> TTC</li>
        <li>${icon('check')} Procès-verbal remis et expliqué sur place</li>
        <li>${icon('check')} Avec ou sans rendez-vous, ouvert le samedi matin</li>
      </ul>
      ${site.googleRating ? `<p class="rating"><a href="${site.googleRating.url}" target="_blank" rel="noopener"><span class="stars" aria-hidden="true">★★★★★</span> <strong>${site.googleRating.value}/5</strong> · ${site.googleRating.count} avis Google ${site.googleRating.label}</a></p>` : ''}
    </div>
    <form class="quickbook" action="/rendez-vous" method="get">
      <h2>Réserver un créneau</h2>
      ${centerList.length > 1 ? `<fieldset>
        <legend>Centre</legend>
        <div class="seg">
          ${centerList.map((c, i) => `<label><input type="radio" name="centre" value="${c.id}"${i === 0 ? ' checked' : ''}><span><strong>${esc(c.city)}</strong><small data-next="${c.id}">&nbsp;</small></span></label>`).join('')}
        </div>
      </fieldset>` : `<input type="hidden" name="centre" value="${centerList[0].id}"><p class="next-slot" data-next="${centerList[0].id}"><span class="muted">Prochain créneau libre…</span></p>`}
      <label class="field">
        <span>Véhicule</span>
        <select name="prestation">
          ${services.map((s) => `<option value="${s.id}">${esc(s.name)} — ${euros(s.price_cents)}</option>`).join('')}
        </select>
      </label>
      <button class="btn btn-primary btn-lg btn-block" type="submit">Voir les disponibilités ${icon('arrow')}</button>
      <p class="quickbook-foot">Sans prépaiement · Annulation gratuite</p>
    </form>
  </div>
</section>

<section class="facts">
  <div class="wrap facts-grid">
    <div><strong>45 min</strong><span>durée moyenne pour une voiture</span></div>
    <div><strong>2 mois</strong><span>pour réaliser la contre-visite</span></div>
    <div><strong>6 jours sur 7</strong><span>du lundi au samedi matin</span></div>
    <div><strong>0 €</strong><span>payé en ligne, règlement au centre</span></div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head">
      <h2>Le centre Idéal CT 68 à Colmar</h2>
      <p>Installé rue de la Fecht, à l’ouest de Colmar, notre atelier accueille les automobilistes de Colmar, de la vallée de Munster, du vignoble et de la plaine, avec ou sans rendez-vous.</p>
    </div>
    <div class="centers-grid">${centerList.map(centerCard).join('')}
      <div class="note-card">
        <h3>${icon('pin')} Communes proches</h3>
        <ul class="tags">${centerList[0].areaServed.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
        <p class="small muted" style="margin-top:16px">Voir aussi : <a href="/controle-technique-kaysersberg-vignoble-rouffach-wintzenheim">Wintzenheim, Kaysersberg, Rouffach</a> · <a href="/controle-technique-orbey-sainte-croix-en-plaine-eguisheim-munster">Munster, Orbey, Eguisheim, Sainte-Croix-en-Plaine</a></p>
      </div>
    </div>
  </div>
</section>

<section class="section section-tight">
  <div class="wrap">${mapEmbed(centerList[0])}</div>
</section>

${gallery()}

<section class="section section-alt">
  <div class="wrap split">
    <div>
      <h2>Tarifs affichés, sans surprise</h2>
      <p>Le prix annoncé est celui que vous payez. Il est le même que vous réserviez en ligne, par téléphone ou que vous passiez sans rendez-vous.</p>
      <p>La contre-visite est facturée ${euros(services.find((s) => s.id === 'contre-visite')?.price_cents ?? 2500)} lorsqu’elle porte sur un contrôle réalisé chez nous.</p>
      <p><a class="link-arrow" href="/tarifs">Détail des tarifs ${icon('arrow')}</a></p>
    </div>
    <div>${priceTable(services, { compact: true })}</div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="section-head">
      <h2>Comment se passe votre contrôle ?</h2>
    </div>
    <ol class="steps">
      <li><span class="step-n">01</span><h3>Vous réservez</h3><p>Choisissez le type de véhicule et l’heure qui vous arrange. La confirmation s’affiche immédiatement.</p></li>
      <li><span class="step-n">02</span><h3>Vous déposez le véhicule</h3><p>Présentez-vous 5 minutes avant avec la carte grise originale. Le contrôleur vérifie plus de 130 points répartis en 9 fonctions.</p></li>
      <li><span class="step-n">03</span><h3>On vous explique le résultat</h3><p>Le procès-verbal vous est remis et commenté. En cas de défaillance majeure, vous avez 2 mois pour la contre-visite.</p></li>
    </ol>
  </div>
</section>

<section class="section section-alt">
  <div class="wrap split split-text">
    <div>
      <h2>Contrôle technique obligatoire : les échéances à connaître</h2>
      <p>Une voiture particulière passe son <strong>premier contrôle technique</strong> dans les 6 mois précédant ses 4 ans, puis <strong>tous les 2 ans</strong>. Les véhicules de collection sont contrôlés tous les 5 ans.</p>
      <p>Avant la vente d’un véhicule d’occasion, le procès-verbal remis à l’acheteur doit avoir moins de 6 mois. Pensez-y si vous mettez votre voiture en vente à Colmar ou ailleurs en Alsace.</p>
      <p><a class="link-arrow" href="/controle-technique">Tout savoir sur le déroulement du contrôle ${icon('arrow')}</a></p>
    </div>
    <div class="note-card">
      <h3>${icon('file')} À apporter</h3>
      <ul class="checklist">
        <li>Certificat d’immatriculation (original)</li>
        <li>Procès-verbal précédent pour une contre-visite</li>
        <li>Écrou antivol de roue, si votre véhicule en est équipé</li>
        <li>Clé du bouchon de réservoir le cas échéant</li>
      </ul>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap narrow">
    <h2>Questions fréquentes</h2>
    ${faqList(FAQ.slice(0, 5))}
    <p><a class="link-arrow" href="/faq">Toutes les questions ${icon('arrow')}</a></p>
  </div>
</section>
${ctaBand()}`;

  return layout({
    title: `Contrôle technique Colmar – Idéal CT 68 | RDV en ligne dès ${from}`,
    description: `Idéal CT 68, contrôle technique à Colmar (22 rue de la Fecht) : voitures, utilitaires, camping-cars, hybrides. Avec ou sans rendez-vous, réservation en ligne, dès ${from}. Proche Wintzenheim, Munster, Kaysersberg.`,
    path: '/',
    body,
    jsonld: [orgLd(), ...centerList.map(businessLd), faqLd(FAQ.slice(0, 5))],
  });
}

// ---------------------------------------------------------------- Page centre
export function centerPage(id) {
  const c = centers[id];
  const other = centerList.find((x) => x.id !== id);
  const st = openNow(c.id);
  const localFaq = [
    [`Faut-il prendre rendez-vous pour un contrôle technique à ${c.city} ?`,
      `Ce n’est pas obligatoire, mais c’est recommandé : avec un rendez-vous, votre véhicule est pris en charge à l’heure prévue. Vous pouvez réserver en ligne 24h/24 ou appeler le ${c.phone}.`],
    [`Combien coûte un contrôle technique à ${c.city} ?`,
      `Le contrôle d’une voiture particulière coûte ${euros(listServices().find((s) => s.id === 'vl')?.price_cents ?? minPrice())} TTC dans notre centre de ${c.city}. Les tarifs de chaque catégorie sont détaillés sur la page tarifs.`],
    [`Où se garer au centre de ${c.city} ?`, c.access],
    ...(c.formerName ? [[`Le centre ${c.formerName} de ${c.city} existe-t-il toujours ?`,
      `Oui : l’ancien centre ${c.formerName} du ${c.street} est devenu Autosur, exploité par Idéal CT. Même adresse, même équipe et même numéro de téléphone (${c.phone}).`]] : []),
    ['Mon premier contrôle a été fait ailleurs, puis-je faire la contre-visite chez vous ?',
      'Oui, à condition de présenter le procès-verbal du contrôle initial et de venir dans le délai de 2 mois. Appelez-nous pour connaître le tarif dans ce cas.'],
  ];
  const body = `
<section class="page-hero">
  <div class="wrap page-hero-grid">
    <div>
      <p class="eyebrow">${esc(c.department)} · ${esc(c.zip)}</p>
      <h1>Contrôle technique à ${esc(c.city)}</h1>
      <p class="lead">${esc(c.intro)}</p>
      <div class="hero-actions">
        <a class="btn btn-primary btn-lg" href="/rendez-vous?centre=${c.id}">Réserver à ${esc(c.city)} ${icon('arrow')}</a>
        <a class="btn btn-ghost btn-lg" href="tel:${c.phoneIntl}">${icon('phone')} ${esc(c.phone)}</a>
      </div>
      <p class="next-slot next-slot-lg" data-next="${c.id}"><span class="muted">Recherche du prochain créneau…</span></p>
    </div>
    <aside class="info-card" aria-label="Coordonnées du centre">
      ${c.photo ? photo(c.photo, `Façade du centre ${c.name} à ${c.city}`, { cls: 'info-photo', eager: true, sizes: '(max-width: 980px) 100vw, 40vw' }) : ''}
      <div class="info-card-row">
        <span class="status ${st.open ? 'is-open' : ''}">${esc(st.label)}</span>
      </div>
      <address>
        <strong>${esc(site.name)} ${esc(c.city)}</strong><br>${c.formerName ? `<span class="muted">anciennement ${esc(c.formerName)}</span><br>` : ''}
        ${esc(c.street)}<br>${esc(c.zip)} ${esc(c.city)}
      </address>
      <p><a href="tel:${c.phoneIntl}">${esc(c.phone)}</a><br><a href="mailto:${c.email}">${esc(c.email)}</a></p>
      <h2 class="h-small">Horaires d’ouverture</h2>
      ${hoursTable(c.id)}
      <a class="btn btn-ghost btn-block" href="${mapsUrl(c)}" target="_blank" rel="noopener">${icon('pin')} Itinéraire ${icon('external', 'ic ic-sm')}</a>
    </aside>
  </div>
</section>

<section class="section">
  <div class="wrap split split-text">
    <div>
      <h2>Tarifs du contrôle technique à ${esc(c.city)}</h2>
      <p>Prix TTC, réglés au centre après le contrôle. Aucun frais de réservation.</p>
      ${priceTable()}
    </div>
    <div>
      <h2>Accès et stationnement</h2>
      <p>${esc(c.access)}</p>
      <ul class="iconlist">
        <li>${icon('parking')} Parking gratuit sur place</li>
        <li>${icon('card')} ${site.payment.join(', ')}</li>
        <li>${icon('shield')} ${c.network ? `Enseigne ${esc(c.network)} · ` : 'Centre indépendant · '}agrément n° ${esc(c.agrement)}</li>
        ${c.mobile ? `<li>${icon('phone')} Portable : <a href="tel:${c.mobileIntl}">${esc(c.mobile)}</a></li>` : ''}
        ${c.landmark ? `<li>${icon('pin')} ${esc(c.landmark.charAt(0).toUpperCase() + c.landmark.slice(1))}</li>` : ''}
      </ul>
      <h2>Communes desservies</h2>
      <p>Nos clients viennent principalement de :</p>
      <ul class="tags">${c.areaServed.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
    </div>
  </div>
</section>

<section class="section section-tight"><div class="wrap">${mapEmbed(c)}</div></section>
${gallery()}
<section class="section section-alt">
  <div class="wrap narrow">
    <h2>Questions sur notre centre de ${esc(c.city)}</h2>
    ${faqList(localFaq)}
${other ? `<p class="muted">Vous êtes plutôt du côté de ${esc(other.city)} ? Consultez notre <a href="/${other.slug}">centre de ${esc(other.city)}</a>.</p>` : `<p class="muted">Vous venez des environs ? <a href="/controle-technique-kaysersberg-vignoble-rouffach-wintzenheim">Wintzenheim, Kaysersberg, Rouffach</a> · <a href="/controle-technique-orbey-sainte-croix-en-plaine-eguisheim-munster">Munster, Orbey, Eguisheim</a></p>`}
  </div>
</section>
${ctaBand(`Réservez votre contrôle technique à ${esc(c.city)}`)}`;

  return layout({
    title: `Contrôle technique ${c.city} (${c.zip}) – ${c.name.split(' – ')[0]} | RDV en ligne`,
    description: `${c.name.split(' – ')[0]}${c.network ? ` (${c.network})` : ''}, contrôle technique à ${c.city}${c.street.startsWith('À') ? '' : ` : ${c.street}`}${c.formerName ? ` (anciennement ${c.formerName})` : ''}. Voiture, utilitaire, camping-car, avec ou sans rendez-vous. Ouvert du lundi au samedi.`,
    path: `/${c.slug}`,
    crumbs: [[`/${c.slug}`, `Contrôle technique ${c.city}`]],
    body,
    jsonld: [businessLd(c), faqLd(localFaq)],
  });
}

// ---------------------------------------------------------------- Tarifs
export function pricesPage() {
  const services = listServices();
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap">
    <h1>Tarifs du contrôle technique</h1>
    <p class="lead">Tarifs TTC du centre Idéal CT 68 à Colmar, payables sur place à l’issue du contrôle.</p>
  </div>
</section>
<section class="section">
  <div class="wrap split split-wide">
    <div>${priceTable(services)}
      <p class="small muted">Tarifs en vigueur au ${fmtDateLong(parisNow().date)}. Les prix du contrôle technique sont libres en France et doivent être affichés dans chaque centre.</p>
    </div>
    <aside class="note-card">
      <h2 class="h-small">Bon à savoir</h2>
      <ul class="checklist">
        <li>Aucun paiement lors de la réservation en ligne</li>
        <li>Contre-visite dans un délai de 2 mois après le contrôle</li>
        <li>Moyens de paiement : ${site.payment.join(', ').toLowerCase()}</li>
        <li>Facture remise sur demande, au nom de la société si besoin</li>
      </ul>
      <a class="btn btn-primary btn-block" href="/rendez-vous">Réserver un créneau</a>
    </aside>
  </div>
</section>
<section class="section section-alt">
  <div class="wrap split split-wide">
    <div>
    <h2>Quelle catégorie choisir ?</h2>
    <dl class="deflist">
      <div><dt>Voiture particulière</dt><dd>Berline, citadine, break, monospace ou SUV deux roues motrices, essence, diesel ou GPL.</dd></div>
      <div><dt>Hybride ou électrique</dt><dd>Les véhicules électriques ne passent pas de mesure de pollution. Les hybrides sont contrôlés moteur thermique en marche.</dd></div>
      <div><dt>Utilitaire léger / 4x4</dt><dd>Véhicules immatriculés en catégorie N1 (camionnette, fourgon) ou quatre roues motrices, jusqu’à 3,5 t.</dd></div>
      <div><dt>Camping-car</dt><dd>Jusqu’à 3,5 t de PTAC. Prévenez-nous si la hauteur dépasse 3 m pour que nous préparions la ligne.</dd></div>
      <div><dt>Collection</dt><dd>Véhicule portant la mention « véhicule de collection » sur le certificat d’immatriculation.</dd></div>
    </dl>
    </div>
    <figure class="figure">${photo('collection', 'Véhicule de collection au contrôle technique chez Idéal CT 68 à Colmar', { sizes: '(max-width: 980px) 100vw, 35vw' })}<figcaption>Véhicules anciens et de collection : contrôle tous les 5 ans.</figcaption></figure>
  </div>
</section>
${ctaBand()}`;
  return layout({
    title: `Prix du contrôle technique à Colmar – dès ${euros(minPrice())} | Idéal CT 68`,
    description: `Tarifs TTC du contrôle technique : voiture ${euros(services.find((s) => s.id === 'vl')?.price_cents ?? minPrice())}, hybride, utilitaire, camping-car, collection et contre-visite. Centre Idéal CT 68 à Colmar.`,
    path: '/tarifs',
    crumbs: [['/tarifs', 'Tarifs']],
    body,
    jsonld: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Tarifs du contrôle technique', mainEntity: offerCatalog() }],
  });
}

// ---------------------------------------------------------------- Le contrôle
export function guidePage() {
  const fns = [
    ['Identification du véhicule', 'Plaques, numéro de série (VIN), conformité avec la carte grise.'],
    ['Équipements de freinage', 'Efficacité et équilibre au banc, disques, plaquettes, flexibles, frein de stationnement.'],
    ['Direction', 'Jeux dans la crémaillère et les rotules, assistance, volant.'],
    ['Visibilité', 'Pare-brise, vitres, rétroviseurs, essuie-glaces et lave-glace.'],
    ['Éclairage et signalisation', 'Réglage des phares, feux, clignotants, avertisseur sonore, batterie et câblage.'],
    ['Essieux, roues, pneus, suspension', 'Usure et état des pneus, roulements, amortisseurs, silentblocs.'],
    ['Châssis et carrosserie', 'Corrosion, longerons, plancher, ligne d’échappement, réservoir.'],
    ['Autres équipements', 'Ceintures de sécurité, sièges, airbags, compteur de vitesse.'],
    ['Nuisances', 'Émissions polluantes (opacité ou analyse des gaz), fuites de fluides, bruit.'],
  ];
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap">
    <h1>Le contrôle technique automobile, étape par étape</h1>
    <p class="lead">Périodicité, points contrôlés, niveaux de défaillance : ce qu’il faut savoir avant de passer au centre.</p>
  </div>
</section>
<section class="section">
  <div class="wrap prose">
    <h2>À quelle fréquence ?</h2>
    <p>Pour une voiture particulière ou un utilitaire léger, le <strong>premier contrôle</strong> a lieu dans les 6 mois qui précèdent le 4<sup>e</sup> anniversaire de la première mise en circulation. Les contrôles suivants ont lieu <strong>tous les 2 ans</strong>. Un véhicule de collection est contrôlé tous les 5 ans.</p>
    <p>Vous pouvez faire votre contrôle jusqu’à 6 mois avant l’échéance sans perdre de temps sur la validité suivante : la date du prochain contrôle est calculée à partir de l’échéance, pas de la date de passage.</p>

    <figure class="figure figure-wide">${photo('ligne', 'Ligne de contrôle technique : banc de freinage, plaque à jeux et fosse', { sizes: '(max-width: 820px) 100vw, 780px' })}<figcaption>La ligne de contrôle : banc de freinage, plaque à jeux et fosse d’inspection.</figcaption></figure>
    <h2>Les 9 fonctions vérifiées</h2>
    <p>Le contrôleur inspecte plus de 130 points, regroupés en 9 fonctions. L’inspection est visuelle et complétée par des mesures au banc de freinage, au réglophare et à l’analyseur de gaz ou opacimètre.</p>
    <ol class="fn-list">${fns.map(([t, d]) => `<li><strong>${t}</strong><span>${d}</span></li>`).join('')}</ol>

    <h2>Les trois niveaux de défaillance</h2>
    <div class="levels">
      <div class="level level-minor"><h3>Mineure</h3><p>Sans incidence sur la sécurité. Elle est notée sur le procès-verbal, sans contre-visite.</p></div>
      <div class="level level-major"><h3>Majeure</h3><p>Elle peut compromettre la sécurité ou l’environnement. Contre-visite obligatoire sous 2 mois.</p></div>
      <div class="level level-critical"><h3>Critique</h3><p>Danger direct. Le véhicule ne peut circuler que jusqu’à minuit le jour du contrôle.</p></div>
    </div>

    <figure class="figure figure-split">${photo('chassis', 'Inspection du train avant, des pneus et des protections sous caisse', { sizes: '(max-width: 760px) 100vw, 380px' })}${photo('echappement', 'Contrôle de la ligne d’échappement et des fixations sur pont élévateur', { sizes: '(max-width: 760px) 100vw, 380px' })}<figcaption>Liaisons au sol, châssis et échappement sont inspectés véhicule levé.</figcaption></figure>
    <h2>Préparer son véhicule</h2>
    <ul class="checklist">
      <li>Vérifiez que tous les feux fonctionnent, y compris l’éclairage de plaque</li>
      <li>Remplacez les balais d’essuie-glace usés et remplissez le lave-glace</li>
      <li>Un voyant moteur ou airbag allumé entraîne une défaillance : faites-le diagnostiquer avant</li>
      <li>Videz le coffre pour faciliter l’accès à la roue de secours</li>
    </ul>
    <p>Nous ne réalisons pas de réparations : c’est la règle d’indépendance des centres de contrôle technique. Nous pouvons en revanche vous expliquer précisément chaque défaillance pour faciliter le travail de votre garagiste.</p>
  </div>
</section>
${ctaBand()}`;
  return layout({
    title: 'Contrôle technique voiture : périodicité, points de contrôle et défaillances',
    description: 'Quand faire le contrôle technique, les 9 fonctions contrôlées, défaillances mineures, majeures et critiques, préparation du véhicule. Centre Idéal CT 68 à Colmar.',
    path: '/controle-technique',
    crumbs: [['/controle-technique', 'Le contrôle technique']],
    body,
    ogType: 'article',
  });
}

// ---------------------------------------------------------------- Contre-visite
export function recheckPage() {
  const cv = listServices().find((s) => s.id === 'contre-visite');
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap">
    <h1>Contre-visite à Colmar</h1>
    <p class="lead">Votre véhicule présente une défaillance majeure ou critique ? Faites la contre-visite dans les 2 mois${cv ? `, pour ${euros(cv.price_cents)} TTC` : ''}.</p>
  </div>
</section>
<section class="section">
  <div class="wrap split split-text">
    <div class="prose">
      <h2>Comment ça marche ?</h2>
      <p>La contre-visite ne porte que sur les points signalés en défaillance majeure ou critique lors du premier contrôle. Elle dure en général moins de 30 minutes.</p>
      <p>Elle doit être réalisée <strong>avant la fin du délai de 2 mois</strong> indiqué sur le procès-verbal. Passé ce délai, un nouveau contrôle technique complet est obligatoire, au tarif plein.</p>
      <h2>Ce qu’il faut apporter</h2>
      <ul class="checklist">
        <li>Le procès-verbal du contrôle initial</li>
        <li>Le certificat d’immatriculation original</li>
        <li>Les factures de réparation, si vous les avez (facultatif)</li>
      </ul>
      <h2>Contrôle fait dans un autre centre ?</h2>
      <p>Vous pouvez venir chez nous pour la contre-visite même si le premier contrôle a été réalisé ailleurs. Dans ce cas, le tarif peut être différent : appelez-nous pour le connaître avant de venir.</p>
    </div>
    <aside class="note-card">
      <h2 class="h-small">Défaillance critique</h2>
      <p>Avec une défaillance critique, le véhicule ne peut circuler que jusqu’à minuit le jour du contrôle. Faites-le réparer rapidement, puis réservez votre contre-visite.</p>
      <a class="btn btn-primary btn-block" href="/rendez-vous?prestation=contre-visite">Réserver une contre-visite</a>
    </aside>
  </div>
</section>`;
  return layout({
    title: 'Contre-visite contrôle technique Colmar – délai 2 mois | Idéal CT 68',
    description: 'Contre-visite après un contrôle technique : délai de 2 mois, points revérifiés, documents à apporter, tarif. Réservez en ligne chez Idéal CT 68 à Colmar.',
    path: '/contre-visite',
    crumbs: [['/contre-visite', 'Contre-visite']],
    body,
  });
}

// ---------------------------------------------------------------- FAQ
export function faqPage() {
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap"><h1>Questions fréquentes sur le contrôle technique</h1>
  <p class="lead">Vous ne trouvez pas la réponse ? Appelez-nous au ${centerList.map((c) => `<a href="tel:${c.phoneIntl}">${esc(c.phone)}</a>`).join(' ou ')}.</p></div>
</section>
<section class="section"><div class="wrap narrow">${faqList(FAQ)}</div></section>
${ctaBand()}`;
  return layout({
    title: 'FAQ contrôle technique – délais, documents, contre-visite',
    description: 'Réponses aux questions fréquentes : quand faire le contrôle technique, documents à apporter, durée, défaillances, contre-visite, vente du véhicule.',
    path: '/faq',
    crumbs: [['/faq', 'Questions fréquentes']],
    body,
    jsonld: [faqLd(FAQ)],
  });
}

// ---------------------------------------------------------------- Contact
export function contactPage() {
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap"><h1>Contact et accès</h1>
  <p class="lead">Une question sur votre véhicule, un devis pour une flotte d’entreprise ? Appelez le centre le plus proche.</p></div>
</section>
<section class="section">
  <div class="wrap centers-grid">
    ${centerList.map((c) => `<article class="center-card">
      <div class="center-card-head"><p class="eyebrow">${esc(c.department)}</p><h2><a href="/${c.slug}">${esc(c.name)}</a></h2></div>
      <ul class="center-facts">
        <li>${icon('pin')}<span>${esc(c.street)}<br>${esc(c.zip)} ${esc(c.city)}</span></li>
        <li>${icon('phone')}<a href="tel:${c.phoneIntl}">${esc(c.phone)}</a></li>
        <li>${icon('file')}<a href="mailto:${c.email}">${esc(c.email)}</a></li>
      </ul>
      ${hoursTable(c.id)}
      <div class="center-card-actions">
        <a class="btn btn-primary" href="/rendez-vous?centre=${c.id}">Prendre rendez-vous</a>
        <a class="btn btn-ghost" href="${mapsUrl(c)}" target="_blank" rel="noopener">Itinéraire</a>
      </div>
    </article>`).join('')}
  </div>
</section>
<section class="section section-tight"><div class="wrap">${centerList.map((c) => mapEmbed(c)).join('')}</div></section>
<section class="section section-alt">
  <div class="wrap narrow">
    <h2>Professionnels et flottes</h2>
    <p>Garages, concessions, loueurs, artisans : nous regroupons les contrôles de vos véhicules sur des créneaux dédiés et éditons une facture mensuelle. Écrivez-nous à <a href="mailto:${site.email}">${esc(site.email)}</a> en précisant le nombre de véhicules.</p>
  </div>
</section>`;
  return layout({
    title: 'Contact et accès – Idéal CT 68, contrôle technique Colmar',
    description: `Adresse, téléphones et horaires d’Idéal CT 68 : 22 rue de la Fecht, 68000 Colmar – ${centers.colmar.phone} / ${centers.colmar.mobile}.`,
    path: '/contact',
    crumbs: [['/contact', 'Contact']],
    body,
  });
}

// ---------------------------------------------------------------- Mentions légales
export function legalPage() {
  const l = site.legal;
  const body = `
<section class="page-hero page-hero-slim"><div class="wrap"><h1>Mentions légales et confidentialité</h1></div></section>
<section class="section"><div class="wrap prose">
  <h2>Éditeur du site</h2>
  <p>${esc(l.company)}, au capital de ${esc(l.capital)}<br>${esc(l.address)}<br>SIRET ${esc(l.siret)} – ${esc(l.rcs)}<br>Directeur de la publication : ${esc(l.director)}<br>Contact : <a href="mailto:${site.email}">${esc(site.email)}</a></p>
  <h2>Agréments</h2>
  <p>${centerList.map((c) => `${esc(c.name)} : agrément préfectoral n° ${esc(c.agrement)}`).join('<br>')}</p>
  <h2>Hébergement</h2>
  <p>${esc(l.host)}</p>
  <h2>Conditions de réservation en ligne</h2>
  <p>La réservation en ligne peut nécessiter le paiement d’un acompte par carte bancaire (paiement sécurisé par Stripe). Le rendez-vous n’est confirmé qu’après ce paiement ; sans paiement, le créneau est libéré au bout de 35 minutes. L’acompte est déduit du prix du contrôle, réglé au centre.</p>
  <p>En cas d’annulation en ligne jusqu’à 24 heures avant le rendez-vous (délai indiqué lors de la réservation), l’acompte est intégralement remboursé sur la carte utilisée. En cas d’annulation plus tardive ou d’absence, l’acompte reste acquis au centre. Le déplacement d’un rendez-vous peut être demandé par téléphone.</p>
  <h2>Données personnelles</h2>
  <p>Les informations saisies lors de la prise de rendez-vous (nom, téléphone, e-mail, immatriculation, véhicule) sont utilisées uniquement pour organiser votre contrôle technique et vous contacter à son sujet. Elles ne sont ni vendues ni transmises à des tiers.</p>
  <p>Votre rendez-vous est également inscrit dans l’agenda Google du centre, utilisé par le personnel pour organiser les contrôles. Elles sont conservées 3 ans après votre dernier rendez-vous, puis supprimées. Conformément au RGPD, vous pouvez demander l’accès, la rectification ou la suppression de vos données en écrivant à <a href="mailto:${site.email}">${esc(site.email)}</a>.</p>
  <h2>Cookies</h2>
  <p>Ce site n’utilise aucun cookie publicitaire ni outil de mesure d’audience. Seul un cookie technique est déposé sur l’espace d’administration réservé au personnel.</p>
  <p>Le plan d’accès est une carte Google Maps intégrée : en l’affichant, Google peut déposer ses propres cookies et collecter des données de navigation selon sa <a href="https://policies.google.com/privacy?hl=fr" target="_blank" rel="noopener">politique de confidentialité</a>.</p>
</div></section>`;
  return layout({
    title: 'Mentions légales – Idéal CT',
    description: 'Mentions légales, agréments et politique de confidentialité du site Idéal CT, contrôle technique à Colmar.',
    path: '/mentions-legales',
    crumbs: [['/mentions-legales', 'Mentions légales']],
    body,
  });
}

// ---------------------------------------------------------------- 404
export function notFoundPage() {
  return layout({
    title: 'Page introuvable – Idéal CT',
    description: 'Cette page n’existe pas ou a été déplacée.',
    path: '/404',
    noindex: true,
    body: `<section class="section"><div class="wrap narrow center">
      <p class="eyebrow">Erreur 404</p><h1>Cette page n’existe pas</h1>
      <p>Elle a peut-être été déplacée. Vous pouvez revenir à l’accueil ou réserver directement votre contrôle.</p>
      <p><a class="btn btn-primary" href="/rendez-vous">Prendre rendez-vous</a> <a class="btn btn-ghost" href="/">Accueil</a></p>
    </div></section>`,
  });
}

// ---------------------------------------------------------------- Prise de RDV
export function bookingPage(query, { pro = null } = {}) {
  const services = listServices(false, pro ? 'pro' : 'public');
  const preCenter = centerList.length === 1 ? centerList[0].id : centers[query.get('centre')] ? query.get('centre') : '';
  const preService = services.some((s) => s.id === query.get('prestation')) ? query.get('prestation') : '';
  const depCfg = pro ? null : depositActive();
  // Acompte affiché d'office seulement s'il est demandé à chaque RDV ; sinon le serveur décide (au-delà de N RDV à venir).
  const dep = depCfg && depCfg.mode === 'always' ? depCfg : null;
  const depNote = depCfg && depCfg.mode === 'over_limit'
    ? `Un acompte de ${euros(depCfg.cents)} par carte est demandé à partir du ${depCfg.limit + 1}<sup>e</sup> rendez-vous à venir.` : '';
  const data = {
    centers: centerList.map((c) => ({ id: c.id, city: c.city, street: c.street, zip: c.zip, phone: c.phone })),
    services: services.map((s) => ({ id: s.id, name: s.name, price: euros(s.price_cents), duration: s.duration_min, deposit: dep ? euros(Math.min(dep.cents, s.price_cents)) : '', rest: dep ? euros(s.price_cents - Math.min(dep.cents, s.price_cents)) : '' })),
    pre: { centre: preCenter, prestation: preService },
    deposit: !!dep,
    pro: !!pro,
    fuels: FUELS,
  };
  const body = `
<section class="page-hero page-hero-slim page-hero-booking">
  <div class="wrap">
    <h1>Prendre rendez-vous pour un contrôle technique</h1>
    <p class="lead">${pro ? `Espace professionnel ${esc(pro.company || pro.last_name)} : réservez autant de créneaux que nécessaire, sans acompte. <a href="/pro">Mes rendez-vous</a>` : dep ? `Choisissez votre créneau, puis réglez un acompte de ${euros(dep.cents)} par carte pour le bloquer. Le reste se règle au centre après le contrôle.` : `${centerList.length > 1 ? 'Quatre' : 'Trois'} étapes, aucune carte bancaire demandée. Vous réglez au centre après le contrôle.`}</p>
  </div>
</section>
<section class="section section-booking">
  <div class="wrap booking">
    <form id="booking" class="booking-main" novalidate>
      <fieldset class="bstep" id="step-centre"${centerList.length > 1 ? '' : ' hidden'}>
        <legend><span class="bstep-n">1</span> Centre</legend>
        <div class="choice-grid">
          ${centerList.map((c) => `<label class="choice"><input type="radio" name="centre" value="${c.id}"${preCenter === c.id || centerList.length === 1 ? ' checked' : ''} required>
            <span class="choice-body"><strong>${esc(c.city)}</strong><small>${esc(c.street)}, ${esc(c.zip)}</small></span></label>`).join('')}
        </div>
      </fieldset>

      <fieldset class="bstep" id="step-service">
        <legend><span class="bstep-n">${centerList.length > 1 ? 2 : 1}</span> Type de véhicule</legend>
        <div class="choice-list">
          ${services.map((s) => `<label class="choice choice-row"><input type="radio" name="prestation" value="${s.id}"${preService === s.id ? ' checked' : ''} required>
            <span class="choice-body"><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></span>
            <span class="choice-price">${euros(s.price_cents)}<small>${s.duration_min} min</small></span></label>`).join('')}
        </div>
      </fieldset>

      <fieldset class="bstep" id="step-date" disabled>
        <legend><span class="bstep-n">${centerList.length > 1 ? 3 : 2}</span> Date et heure</legend>
        <p class="bstep-hint" id="date-hint">Choisissez d’abord un centre et un type de véhicule.</p>
        <div class="datepick">
          <div class="cal" id="cal" aria-live="polite"></div>
          <div class="times" id="times" aria-live="polite"></div>
        </div>
      </fieldset>

      <fieldset class="bstep" id="step-info" disabled>
        <legend><span class="bstep-n">${centerList.length > 1 ? 4 : 3}</span> ${pro ? 'Véhicule et contact' : 'Vos coordonnées'}</legend>
        <div class="form-grid">
          <label class="field"><span>Prénom</span><input name="first_name" autocomplete="given-name" required maxlength="60" value="${esc(pro?.first_name || '')}"></label>
          <label class="field"><span>Nom</span><input name="last_name" autocomplete="family-name" required maxlength="60" value="${esc(pro?.last_name || pro?.company || '')}"></label>
          <label class="field"><span>Téléphone mobile</span><input name="phone" type="tel" autocomplete="tel" inputmode="tel" required maxlength="20" placeholder="06 12 34 56 78" value="${esc(pro?.phone || '')}"></label>
          <label class="field"><span>E-mail</span><input name="email" type="email" autocomplete="email" required maxlength="120" value="${esc(pro?.email || '')}"></label>
          <label class="field"><span>Immatriculation</span><input name="plate" required maxlength="12" placeholder="AB-123-CD" autocapitalize="characters" class="input-plate" value="${esc(query.get('plaque') || '')}"></label>
          <label class="field"><span>Énergie</span><select name="fuel"><option value="">—</option>${FUELS.map((f) => `<option>${f}</option>`).join('')}</select></label>
          <label class="field field-full"><span>Marque et modèle <em>(facultatif)</em></span><input name="vehicle" maxlength="80" placeholder="Peugeot 308, Renault Kangoo…"></label>
          <label class="field field-full"><span>Remarque <em>(facultatif)</em></span><textarea name="notes" rows="2" maxlength="500" placeholder="Contre-visite d’un contrôle fait ailleurs, véhicule surbaissé…"></textarea></label>
          ${pro ? '<label class="field field-full"><span>Bon de commande <em>(facultatif)</em></span><input name="po_number" maxlength="40" placeholder="N° de bon de commande, n° de dossier…"></label>' : ''}
          <label class="hp" aria-hidden="true">Site web <input name="website" tabindex="-1" autocomplete="off"></label>
          ${pro ? '<input type="checkbox" name="consent" checked hidden>' : `<label class="check field-full"><input type="checkbox" name="no_reminder"> <span>Je ne souhaite pas recevoir le rappel par e-mail avant l’échéance de mon prochain contrôle technique.</span></label>
          <label class="check field-full"><input type="checkbox" name="consent" required> <span>J’accepte que mes coordonnées soient utilisées pour gérer ce rendez-vous (<a href="/mentions-legales" target="_blank">confidentialité</a>).</span></label>`}
        </div>
      </fieldset>
      <p class="form-error" id="form-error" role="alert" hidden></p>
    </form>

    <aside class="booking-side">
      <div class="summary" id="summary">
        <h2>Votre rendez-vous</h2>
        <dl>
          <div${centerList.length > 1 ? '' : ' hidden'}><dt>Centre</dt><dd data-sum="centre">—</dd></div>
          <div><dt>Véhicule</dt><dd data-sum="prestation">—</dd></div>
          <div><dt>Date</dt><dd data-sum="date">—</dd></div>
          <div><dt>Heure</dt><dd data-sum="time">—</dd></div>
        </dl>
        ${dep ? `<div class="summary-line"><span>Prix du contrôle</span><strong data-sum="price">—</strong></div>
        <div class="summary-total"><span>Acompte à payer maintenant</span><strong data-sum="deposit">—</strong></div>
        <p class="summary-rest">Reste à régler au centre : <strong data-sum="rest">—</strong></p>` : '<div class="summary-total"><span>À régler au centre</span><strong data-sum="price">—</strong></div>'}
        <button class="btn btn-primary btn-lg btn-block" type="submit" form="booking" id="submit" disabled data-label="${dep ? 'Payer l’acompte et réserver' : 'Confirmer le rendez-vous'}">${dep ? `${icon('card')} Payer l’acompte et réserver` : 'Confirmer le rendez-vous'}</button>
        ${depNote ? `<p class="small muted pay-note">${icon('card')} <span>${depNote}</span></p>` : ''}
        ${dep ? `<p class="small muted pay-note">${icon('shield')} Paiement sécurisé par Stripe (carte, Apple Pay, Google Pay). Acompte remboursé en cas d’annulation jusqu’à ${dep.refundHours} h avant le rendez-vous.</p>` : ''}
        <p class="small muted">${dep ? '' : 'Annulation gratuite. '}Une question ? ${centerList.map((c) => `${esc(c.city)} <a href="tel:${c.phoneIntl}">${esc(c.phone)}</a>`).join(' · ')}</p>
      </div>
    </aside>
  </div>
  <noscript><div class="wrap"><p class="form-error">La réservation en ligne nécessite JavaScript. Vous pouvez aussi réserver par téléphone : ${centerList.map((c) => `${esc(c.city)} ${esc(c.phone)}`).join(', ')}.</p></div></noscript>
</section>
<script type="application/json" id="booking-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script src="/assets/js/booking.js" defer></script>`;
  return layout({
    title: pro ? `Espace pro – Nouveau rendez-vous | ${site.name}` : 'Prendre rendez-vous – Contrôle technique Colmar | Idéal CT 68',
    description: 'Réservez votre contrôle technique en ligne à Colmar : choix du créneau en temps réel, confirmation immédiate, paiement au centre.',
    path: pro ? '/pro/rendez-vous' : '/rendez-vous',
    crumbs: pro ? [['/pro', 'Espace pro'], ['/pro/rendez-vous', 'Nouveau rendez-vous']] : [['/rendez-vous', 'Prendre rendez-vous']],
    noindex: !!pro,
    body,
    bodyClass: 'page-booking',
  });
}

export function confirmationPage(b, { justBooked = false, cancelled = false, canCancel = false, deposit = null, hoursBefore = 0 } = {}) {
  const paid = b.deposit_status === 'paid';
  const late = paid && deposit && hoursBefore < deposit.refundHours;
  const c = centers[b.center_id];
  const isCancelled = b.status === 'cancelled';
  const body = `
<section class="section">
  <div class="wrap narrow">
    <div class="confirm ${isCancelled ? 'confirm-cancelled' : ''}">
      <div class="confirm-head">
        <span class="confirm-icon">${icon(isCancelled ? 'ban' : 'check')}</span>
        <div>
          <p class="eyebrow">Référence ${esc(b.ref)}</p>
          <h1>${isCancelled ? (cancelled ? 'Votre rendez-vous est annulé' : 'Ce rendez-vous a été annulé') : justBooked ? 'Rendez-vous confirmé' : 'Votre rendez-vous'}</h1>
        </div>
      </div>
      <dl class="confirm-dl">
        <div><dt>Date</dt><dd>${esc(fmtDateLong(b.date))}</dd></div>
        <div><dt>Heure</dt><dd>${esc(fmtHour(b.start_time))} <span class="muted">(présentez-vous 5 min avant)</span></dd></div>
        <div><dt>Centre</dt><dd>${esc(site.name)} – ${esc(c.city)}<br>${esc(c.street)}, ${esc(c.zip)} ${esc(c.city)}</dd></div>
        <div><dt>Prestation</dt><dd>${esc(b.service_name)} – <strong>${euros(b.price_cents)}</strong>${b.deposit_cents && b.deposit_status ? '' : ' à régler sur place'}</dd></div>
        ${b.deposit_cents && b.deposit_status ? `<div><dt>Acompte</dt><dd>${euros(b.deposit_cents)} — ${{ paid: '<strong class="txt-ok">payé en ligne</strong>', refunded: 'remboursé', kept: 'conservé (annulation tardive)', unpaid: 'non payé', pending: 'en attente' }[b.deposit_status] || ''}${paid && !isCancelled ? `<br>Reste à régler au centre : <strong>${euros(b.price_cents - b.deposit_cents)}</strong>` : ''}</dd></div>` : ''}
        <div><dt>Véhicule</dt><dd>${esc(b.plate)}${b.vehicle ? ` · ${esc(b.vehicle)}` : ''}</dd></div>
        <div><dt>Contact</dt><dd>${esc(b.first_name)} ${esc(b.last_name)} · ${esc(b.phone)}</dd></div>
      </dl>
      ${isCancelled ? `<p><a class="btn btn-primary" href="/rendez-vous?centre=${c.id}">Reprendre un rendez-vous</a></p>` : `
      <div class="confirm-actions">
        <a class="btn btn-primary" href="/rendez-vous/ics/${esc(b.token)}">${icon('calendar')} Ajouter à mon agenda</a>
        <a class="btn btn-ghost" href="${mapsUrl(c)}" target="_blank" rel="noopener">${icon('pin')} Itinéraire</a>
      </div>
      ${mapEmbed(c, { title: false })}
      <div class="note-card">
        <h2 class="h-small">${icon('file')} N’oubliez pas</h2>
        <ul class="checklist"><li>La carte grise originale</li><li>Le procès-verbal précédent s’il s’agit d’une contre-visite</li></ul>
      </div>
      <p class="small muted">Conservez cette page dans vos favoris : elle vous permet de retrouver ou d’annuler votre rendez-vous.</p>
      ${canCancel ? `<form method="post" action="/rendez-vous/gerer/${esc(b.token)}/annuler" class="cancel-form" data-confirm="${paid ? (late ? `Annuler ce rendez-vous ? Il reste moins de ${deposit.refundHours} h : l’acompte de ${euros(b.deposit_cents)} ne sera pas remboursé.` : `Annuler ce rendez-vous ? L’acompte de ${euros(b.deposit_cents)} vous sera remboursé sur votre carte sous 5 à 10 jours.`) : 'Annuler ce rendez-vous ?'}">
        <button class="btn btn-danger-ghost" type="submit">Annuler ce rendez-vous</button>
        <span class="small muted">${paid ? (late ? `Annulation à moins de ${deposit.refundHours} h : l’acompte est conservé. ` : `Annulation gratuite jusqu’à ${deposit?.refundHours ?? 24} h avant : acompte remboursé. `) : ''}Pour déplacer le RDV sans perdre l’acompte, appelez le <a href="tel:${c.phoneIntl}">${esc(c.phone)}</a>.</span>
      </form>` : `<p class="small muted">Pour toute modification, appelez le centre au <a href="tel:${c.phoneIntl}">${esc(c.phone)}</a>.</p>`}`}
    </div>
  </div>
</section>`;
  return layout({ title: `Rendez-vous ${b.ref} – ${site.name}`, description: 'Détail de votre rendez-vous de contrôle technique.', path: `/rendez-vous/gerer/${b.token}`, noindex: true, body });
}

// ---------------------------------------------------------------- Pages de proximité (URL reprises de l'ancien site)
export const ZONES = [
  {
    slug: 'controle-technique-kaysersberg-vignoble-rouffach-wintzenheim',
    towns: [['Wintzenheim', 6], ['Kaysersberg-Vignoble', 12], ['Rouffach', 16]],
    intro: 'Vous habitez Wintzenheim, Kaysersberg-Vignoble ou Rouffach ? Notre centre Idéal CT 68, rue de la Fecht à Colmar, est sur votre route : côté ouest de Colmar, il évite de traverser le centre-ville.',
    route: 'Depuis Wintzenheim et Kaysersberg, prenez la route de Colmar (D83 / D415) : le centre est à l’entrée ouest de la ville. Depuis Rouffach, suivez la D83 vers le nord puis la rocade ouest.',
  },
  {
    slug: 'controle-technique-orbey-sainte-croix-en-plaine-eguisheim-munster',
    towns: [['Eguisheim', 7], ['Sainte-Croix-en-Plaine', 9], ['Munster', 19], ['Orbey', 21]],
    intro: 'Depuis la vallée de Munster, le canton d’Orbey ou le vignoble d’Eguisheim, Idéal CT 68 est le centre de contrôle technique le plus simple d’accès : il se trouve rue de la Fecht, à l’ouest de Colmar.',
    route: 'Depuis Munster, descendez la vallée par la D417 jusqu’à Colmar. Depuis Orbey, la D415 rejoint Kaysersberg puis Colmar. Depuis Sainte-Croix-en-Plaine, prenez l’A35 sortie Colmar puis la rocade ouest.',
  },
];

export function zonePage(z) {
  const c = centers.colmar;
  const names = z.towns.map(([t]) => t);
  const list = names.slice(0, -1).join(', ') + ' et ' + names[names.length - 1];
  const vl = listServices().find((s) => s.id === 'vl');
  const faq = [
    [`Où faire son contrôle technique près de ${names[0]} ?`, `Au centre Idéal CT 68, ${c.street} à Colmar, à environ ${z.towns[0][1]} km de ${names[0]}. Réservation en ligne ou au ${c.phone}.`],
    ['Faut-il prendre rendez-vous ?', 'Ce n’est pas obligatoire, mais le rendez-vous en ligne vous garantit d’être pris à l’heure, sans attente.'],
    ['Combien coûte le contrôle technique ?', `Le contrôle d’une voiture particulière est à ${vl ? euros(vl.price_cents) : '—'} TTC. Tous les tarifs sont affichés sur la page tarifs.`],
  ];
  const body = `
<section class="page-hero page-hero-slim">
  <div class="wrap">
    <h1>Contrôle technique près de ${esc(list)}</h1>
    <p class="lead">${esc(z.intro)}</p>
    <div class="hero-actions">
      <a class="btn btn-primary btn-lg" href="/rendez-vous?centre=colmar">Réserver à Colmar ${icon('arrow')}</a>
      <a class="btn btn-ghost btn-lg" href="tel:${c.phoneIntl}">${icon('phone')} ${esc(c.phone)}</a>
    </div>
  </div>
</section>
<section class="section">
  <div class="wrap split split-text">
    <div>
      <h2>À quelques minutes de chez vous</h2>
      <table class="hours"><tbody>${z.towns.map(([t, km]) => `<tr><th scope="row">${esc(t)}</th><td>environ ${km} km du centre</td></tr>`).join('')}</tbody></table>
      <p>${esc(z.route)}</p>
      <p>${esc(c.access)}</p>
      <h2>Tarifs</h2>
      ${priceTable(listServices(), { compact: true })}
    </div>
    <aside class="info-card">
      <address><strong>${esc(c.name)}</strong><br>${esc(c.street)}<br>${esc(c.zip)} ${esc(c.city)}</address>
      <p><a href="tel:${c.phoneIntl}">${esc(c.phone)}</a>${c.mobile ? ` · <a href="tel:${c.mobileIntl}">${esc(c.mobile)}</a>` : ''}</p>
      <h2 class="h-small">Horaires</h2>
      ${hoursTable(c.id)}
      <a class="btn btn-ghost btn-block" href="${mapsUrl(c)}" target="_blank" rel="noopener">${icon('pin')} Itinéraire</a>
    </aside>
  </div>
</section>
<section class="section section-tight"><div class="wrap">${mapEmbed(c)}</div></section>
<section class="section section-alt"><div class="wrap narrow"><h2>Questions fréquentes</h2>${faqList(faq)}
  <p class="muted">Voir aussi : <a href="/controle-technique-colmar">notre centre de Colmar</a> · <a href="/controle-technique">le déroulement du contrôle</a> · <a href="/contre-visite">la contre-visite</a>.</p></div></section>
${ctaBand(`Votre contrôle technique à côté de ${esc(names[0])}`)}`;
  return layout({
    title: `Contrôle technique ${names.join(', ')} – Idéal CT 68 Colmar`,
    description: `Centre de contrôle technique proche de ${list} : Idéal CT 68, ${c.street} à Colmar. Avec ou sans rendez-vous, réservation en ligne, tarifs affichés.`,
    path: `/${z.slug}`,
    crumbs: [['/controle-technique-colmar', 'Colmar'], [`/${z.slug}`, `Près de ${names.join(', ')}`]],
    body,
    jsonld: [faqLd(faq)],
  });
}

// ---------------------------------------------------------------- Désinscription des rappels
export function unsubscribePage({ email, sig, valid, done }) {
  const body = `<section class="section"><div class="wrap narrow"><div class="confirm">
    <h1>${done ? 'C’est noté' : 'Rappels d’échéance'}</h1>
    ${!valid ? '<p>Ce lien n’est pas valide. Écrivez-nous pour ne plus recevoir nos rappels.</p>'
      : done ? `<p>L’adresse <strong>${esc(email)}</strong> ne recevra plus nos rappels d’échéance du contrôle technique. Les e-mails liés à un rendez-vous que vous prenez restent envoyés.</p>`
      : `<p>Vous ne souhaitez plus recevoir les rappels d’échéance du contrôle technique à l’adresse <strong>${esc(email)}</strong> ?</p>
        <form method="post" action="/rappels/desabonner"><input type="hidden" name="e" value="${esc(email)}"><input type="hidden" name="s" value="${esc(sig)}">
        <button class="btn btn-primary" type="submit">Confirmer la désinscription</button></form>`}
    <p style="margin-top:18px"><a href="/">Retour au site</a></p>
  </div></div></section>`;
  return layout({ title: `Rappels e-mail – ${site.name}`, description: 'Gestion des rappels par e-mail.', path: '/rappels/desabonner', noindex: true, body });
}

// ---------------------------------------------------------------- Paiement de l'acompte
export function paymentPage(b, { cancelledPayment = false, waiting = false } = {}) {
  const c = centers[b.center_id];
  const pending = b.status === 'pending';
  const body = `<section class="section"><div class="wrap narrow"><div class="confirm">
    <div class="confirm-head">
      <span class="confirm-icon ${pending ? 'confirm-icon-wait' : 'confirm-icon-off'}">${icon(pending ? 'card' : 'ban')}</span>
      <div><p class="eyebrow">Référence ${esc(b.ref)}</p>
      <h1>${pending ? (waiting ? 'Paiement en cours de vérification' : cancelledPayment ? 'Paiement non finalisé' : 'Acompte à régler') : 'Créneau libéré'}</h1></div>
    </div>
    ${pending ? `
      <p>${waiting ? 'Votre paiement est en cours de confirmation par la banque. Actualisez cette page dans quelques secondes.' : `Votre créneau du <strong>${esc(fmtDateLong(b.date))} à ${esc(fmtHour(b.start_time))}</strong> est réservé pendant quelques minutes. Réglez l’acompte de <strong>${euros(b.deposit_cents)}</strong> pour le confirmer.`}</p>
      <dl class="confirm-dl">
        <div><dt>Prestation</dt><dd>${esc(b.service_name)} – ${euros(b.price_cents)}</dd></div>
        <div><dt>Acompte</dt><dd><strong>${euros(b.deposit_cents)}</strong> maintenant, puis ${euros(b.price_cents - b.deposit_cents)} au centre</dd></div>
        <div><dt>Véhicule</dt><dd>${esc(b.plate)}</dd></div>
      </dl>
      <div class="confirm-actions">
        ${waiting ? `<a class="btn btn-primary" href="/rendez-vous/paiement/${esc(b.token)}">Actualiser</a>` : `<form method="post" action="/rendez-vous/paiement/${esc(b.token)}/relancer"><button class="btn btn-primary btn-lg" type="submit">${icon('card')} Payer l’acompte de ${euros(b.deposit_cents)}</button></form>`}
        <a class="btn btn-ghost" href="/rendez-vous">Choisir un autre créneau</a>
      </div>
      <p class="small muted">Sans paiement, le créneau est libéré automatiquement au bout de 35 minutes.</p>`
    : `<p>L’acompte n’a pas été réglé à temps : le créneau du ${esc(fmtDateLong(b.date))} à ${esc(fmtHour(b.start_time))} a été remis à disposition. Aucun montant n’a été débité.</p>
      <div class="confirm-actions"><a class="btn btn-primary" href="/rendez-vous">Reprendre un rendez-vous</a><a class="btn btn-ghost" href="tel:${c.phoneIntl}">${icon('phone')} ${esc(c.phone)}</a></div>`}
  </div></div></section>`;
  return layout({ title: `Acompte – ${site.name}`, description: 'Paiement de l’acompte de votre rendez-vous.', path: `/rendez-vous/paiement/${b.token}`, noindex: true, body });
}

// ---------------------------------------------------------------- Espace professionnel
export function proLoginPage({ error = '' } = {}) {
  const body = `<section class="section"><div class="wrap narrow"><div class="confirm pro-login">
    <p class="eyebrow">Garages, concessions, flottes</p>
    <h1>Espace professionnel</h1>
    <p>Réservez vos contrôles en ligne sans limite et sans acompte, et retrouvez l’historique de vos véhicules.</p>
    ${error ? `<p class="form-error">${esc(error)}</p>` : ''}
    <form method="post" action="/pro/connexion" class="form-grid">
      <label class="field field-full"><span>E-mail</span><input name="email" type="email" autocomplete="username" required></label>
      <label class="field field-full"><span>Mot de passe</span><input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn btn-primary btn-lg field-full" type="submit">Se connecter</button>
    </form>
    <p class="small muted" style="margin-top:16px">Pas encore d’accès ? Demandez-le au centre : <a href="tel:${centerList[0].phoneIntl}">${esc(centerList[0].phone)}</a> ou <a href="mailto:${site.email}">${esc(site.email)}</a>.</p>
  </div></div></section>`;
  return layout({ title: `Espace professionnel – ${site.name}`, description: 'Accès réservé aux clients professionnels.', path: '/pro/connexion', noindex: true, body });
}

export function proDashboardPage({ client, csrf, upcoming, history, vehicles, msg = '' }) {
  const stat = { confirmed: 'Confirmé', arrived: 'Arrivé', done: 'Effectué', no_show: 'Absent', cancelled: 'Annulé', pending: 'En attente' };
  const body = `<section class="page-hero page-hero-slim"><div class="wrap pro-head">
    <div><p class="eyebrow">Espace professionnel</p><h1>${esc(client.company || `${client.last_name} ${client.first_name}`)}</h1>
    <p class="lead">${upcoming.length} rendez-vous à venir · ${vehicles.length} véhicule${vehicles.length > 1 ? 's' : ''} suivi${vehicles.length > 1 ? 's' : ''}</p></div>
    <div class="hero-actions"><a class="btn btn-primary btn-lg" href="/pro/rendez-vous">${icon('calendar')} Nouveau rendez-vous</a>
    <form method="post" action="/pro/deconnexion"><input type="hidden" name="csrf" value="${esc(csrf)}"><button class="btn btn-ghost btn-lg" type="submit">${icon('logout')} Déconnexion</button></form></div>
  </div></section>
  ${msg ? `<div class="wrap"><p class="next-slot">${esc(msg)}</p></div>` : ''}
  <section class="section"><div class="wrap">
    <h2>Rendez-vous à venir</h2>
    ${upcoming.length ? `<div class="pro-list">${upcoming.map((b) => `<article class="pro-card">
      <div><strong>${esc(fmtDateLong(b.date))} à ${esc(fmtHour(b.start_time))}</strong><br><span class="muted">${esc(b.service_name)} · ${euros(b.price_cents)}${b.po_number ? ` · BC ${esc(b.po_number)}` : ''}</span></div>
      <div><span class="plate-pub">${esc(b.plate)}</span> ${esc(b.vehicle)}</div>
      <div class="pro-actions"><span class="tag-st">${stat[b.status] || b.status}</span>
      ${b.status === 'confirmed' ? `<form method="post" action="/pro/rdv/${b.id}/annuler" data-confirm="Annuler ce rendez-vous ?"><input type="hidden" name="csrf" value="${esc(csrf)}"><button class="btn btn-danger-ghost" type="submit">Annuler</button></form>` : ''}</div>
    </article>`).join('')}</div>` : '<p class="muted">Aucun rendez-vous à venir.</p>'}
    <h2 style="margin-top:48px">Vos véhicules</h2>
    ${vehicles.length ? `<table class="prices"><thead><tr><th>Véhicule</th><th class="hide-sm">Passages</th><th>Dernier contrôle</th><th>Prochaine échéance</th><th></th></tr></thead><tbody>${vehicles.map((v) => `<tr>
      <th scope="row"><span class="plate-pub">${esc(v.plate)}</span> <span class="p-desc">${esc(v.vehicle)}</span></th>
      <td class="hide-sm">${v.visits}</td><td>${v.lastDone ? fmtDateNum(v.lastDone) : '—'}</td><td>${v.due ? `<strong>${fmtDateNum(v.due)}</strong>` : '—'}</td>
      <td class="num"><a class="btn btn-ghost" href="/pro/rendez-vous?plaque=${encodeURIComponent(v.plate)}">Réserver</a></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Vos véhicules apparaîtront ici après votre premier rendez-vous.</p>'}
    <h2 style="margin-top:48px">Historique</h2>
    ${history.length ? `<table class="prices"><thead><tr><th>Date</th><th>Véhicule</th><th class="hide-sm">Prestation</th><th class="num">Prix</th></tr></thead><tbody>${history.map((b) => `<tr>
      <th scope="row">${fmtDateNum(b.date)} <span class="p-desc">${esc(stat[b.status] || b.status)}</span></th><td><span class="plate-pub">${esc(b.plate)}</span></td><td class="hide-sm">${esc(b.service_name)}</td><td class="num">${euros(b.price_cents)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Aucun passage pour le moment.</p>'}
  </div></section>`;
  return layout({ title: `Espace pro – ${site.name}`, description: 'Espace professionnel.', path: '/pro', noindex: true, body });
}
