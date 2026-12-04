import { site, centerList } from '../config.js';
import { esc } from '../http.js';
import { icon, logoMark } from './icons.js';
import { hoursSummary } from '../slots.js';

const NAV = [
  ['/controle-technique-colmar', 'Le centre'],
  ['/tarifs', 'Tarifs'],
  ['/controle-technique', 'Le contrôle'],
  ['/contre-visite', 'Contre-visite'],
  ['/faq', 'FAQ'],
  ['/contact', 'Contact'],
];

export function layout({ title, description, path, body, jsonld = [], noindex = false, crumbs = null, ogType = 'website', bodyClass = '' }) {
  const canonical = site.baseUrl + path;
  const ld = [...jsonld];
  if (crumbs) {
    ld.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [['/', 'Accueil'], ...crumbs].map(([url, name], i) => ({
        '@type': 'ListItem', position: i + 1, name, item: site.baseUrl + url,
      })),
    });
  }
  const crumbHtml = crumbs
    ? `<nav class="crumbs wrap" aria-label="Fil d’Ariane"><a href="/">Accueil</a>${crumbs
      .map(([u, n], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${esc(n)}</span>` : `<a href="${u}">${esc(n)}</a>`))
      .join('')}</nav>`
    : '';

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
${noindex || site.noindex ? '<meta name="robots" content="noindex, nofollow">' : '<meta name="robots" content="index, follow, max-image-preview:large">'}
<meta property="og:type" content="${ogType}">
<meta property="og:locale" content="fr_FR">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:image" content="${site.baseUrl}/assets/img/og.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#10213b">
<link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Semi+Condensed:wght@500;600;700&family=Source+Sans+3:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/assets/css/site.css?v=${ASSET_V}">
${ld.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body class="${bodyClass}">
<a class="skip" href="#contenu">Aller au contenu</a>
<div class="topbar">
  <div class="wrap topbar-in">
    <span class="topbar-note">${icon('shield')} Centre agréé à Colmar · avec ou sans rendez-vous${site.googleRating ? ` · <a href="${site.googleRating.url}" target="_blank" rel="noopener">★ ${site.googleRating.value}/5 sur Google ${site.googleRating.label}</a>` : ''}</span>
    <span class="topbar-phones">
      ${centerList.map((c) => `<a href="tel:${c.phoneIntl}">${icon('phone')}<strong>${esc(c.phone)}</strong></a>${c.mobile ? `<a href="tel:${c.mobileIntl}">${icon('phone')}<strong>${esc(c.mobile)}</strong></a>` : ''}`).join('')}
    </span>
  </div>
</div>
<header class="header">
  <div class="wrap header-in">
    <a class="brand" href="/" aria-label="${esc(site.name)}, contrôle technique à Colmar — accueil">${brand()}</a>
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav">${icon('menu')}<span class="sr">Menu</span></button>
    <nav id="nav" class="nav" aria-label="Navigation principale">
      ${NAV.map(([u, n]) => `<a href="${u}"${path === u ? ' aria-current="page"' : ''}>${n}</a>`).join('')}
      <a class="btn btn-primary nav-cta" href="/rendez-vous">${icon('calendar')} Prendre rendez-vous</a>
    </nav>
  </div>
</header>
<noscript><style>.nav{display:flex!important;position:static!important}</style></noscript>
${crumbHtml}
<main id="contenu">
${body}
</main>
${footer()}
<div class="mobilebar" role="navigation" aria-label="Actions rapides">
  ${centerList.map((c) => `<a href="tel:${c.phoneIntl}">${icon('phone')}Fixe</a>${c.mobile ? `<a href="tel:${c.mobileIntl}">${icon('phone')}Portable</a>` : ''}`).join('')}
  <a class="mb-cta" href="/rendez-vous">${icon('calendar')}Rendez-vous</a>
</div>
<script src="/assets/js/site.js?v=${ASSET_V}" defer></script>
</body>
</html>`;
}

export const ASSET_V = Date.now().toString(36);

function footer() {
  return `<footer class="footer">
  <div class="wrap footer-grid">
    <div class="footer-brand">
      <a class="brand brand-inv" href="/">${brand(true)}</a>
      <p>Centre de contrôle technique indépendant, 22 rue de la Fecht à Colmar. Voitures, utilitaires, camping-cars, hybrides, électriques et véhicules de collection, pour tout le secteur de Colmar et de la vallée de Munster.</p>
      <a class="btn btn-primary" href="/rendez-vous">Réserver un créneau</a>
    </div>
    ${centerList.map((c) => `
    <div class="footer-col" itemscope itemtype="https://schema.org/AutoRepair">
      <h2><a href="/${c.slug}" itemprop="url">${esc(c.name)}</a></h2>
      <meta itemprop="name" content="${esc(site.name)} – ${esc(c.city)}">
      <p itemprop="address" itemscope itemtype="https://schema.org/PostalAddress"><span itemprop="streetAddress">${esc(c.street)}</span><br><span itemprop="postalCode">${esc(c.zip)}</span> <span itemprop="addressLocality">${esc(c.city)}</span></p>
      <p><a href="tel:${c.phoneIntl}" itemprop="telephone">${esc(c.phone)}</a>${c.mobile ? `<br><a href="tel:${c.mobileIntl}">${esc(c.mobile)}</a>` : ''}<br><a href="mailto:${c.email}">${esc(c.email)}</a></p>
      <dl class="footer-hours">${hoursSummary(c.id).map((h) => `<div><dt>${esc(h.days)}</dt><dd>${esc(h.hours)}</dd></div>`).join('')}</dl>
    </div>`).join('')}
    <div class="footer-col">
      <h2>Informations</h2>
      <ul>
        <li><a href="/tarifs">Tarifs du contrôle technique</a></li>
        <li><a href="/controle-technique">Déroulement et points de contrôle</a></li>
        <li><a href="/contre-visite">Contre-visite</a></li>
        <li><a href="/faq">Questions fréquentes</a></li>
        <li><a href="/contact">Contact et accès</a></li>
        <li><a href="/controle-technique-kaysersberg-vignoble-rouffach-wintzenheim">Près de Wintzenheim, Kaysersberg, Rouffach</a></li>
        <li><a href="/controle-technique-orbey-sainte-croix-en-plaine-eguisheim-munster">Près de Munster, Orbey, Eguisheim</a></li>
        <li><a href="/mentions-legales">Mentions légales et confidentialité</a></li>
        <li><a href="/pro">Espace professionnel</a></li>
      </ul>
    </div>
  </div>
  <div class="wrap footer-bottom">
    <span>© ${new Date().getFullYear()} ${esc(site.name)}</span>
    <span>Paiement : ${site.payment.join(', ').toLowerCase()}</span>
  </div>
</footer>`;
}

/** Logo officiel si fourni dans config.js, sinon nom en texte (pas d'imitation du logo de la marque). */
export function brand(inv = false) {
  if (site.logo) return `<img class="brand-logo${inv ? ' brand-logo-inv' : ''}" src="${esc(site.logo)}" alt="${esc(site.name)} – contrôle technique automobile" width="88" height="58">`;
  return `${logoMark()}<span class="brand-txt"><strong>Idéal CT</strong><span>Contrôle technique · Colmar</span></span>`;
}
