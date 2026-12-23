'use strict';
// Boutiques des launchers : adresses officielles, ouvertes dans le navigateur par défaut. Rien n'est affiché ni
// connecté à l'intérieur de l'application ; une recherche ouvre simplement la recherche de la boutique.

const SHOPS = [
  { id: 'steam', launcher: 'Steam', label: 'Steam', about: 'La plus grande boutique de jeux PC.', home: 'https://store.steampowered.com/', search: 'https://store.steampowered.com/search/?term=', en: { home: 'https://store.steampowered.com/?l=english', search: 'https://store.steampowered.com/search/?l=english&term=' }, fr: { home: 'https://store.steampowered.com/?l=french', search: 'https://store.steampowered.com/search/?l=french&term=' } },
  { id: 'epic', launcher: 'Epic', label: 'Epic Games Store', about: 'Jeux gratuits chaque semaine et exclusivités.', home: 'https://store.epicgames.com/fr/', search: 'https://store.epicgames.com/fr/browse?q=', en: { home: 'https://store.epicgames.com/en-US/', search: 'https://store.epicgames.com/en-US/browse?q=' } },
  { id: 'gog', launcher: 'GOG', label: 'GOG', about: 'Jeux sans protection (DRM), classiques inclus.', home: 'https://www.gog.com/fr/', search: 'https://www.gog.com/fr/games?query=', en: { home: 'https://www.gog.com/en/', search: 'https://www.gog.com/en/games?query=' } },
  { id: 'amazon', launcher: 'Amazon', label: 'Amazon Games (Prime Gaming)', about: 'Jeux offerts avec Prime Gaming.', home: 'https://gaming.amazon.com/', search: '' },
  { id: 'ea', launcher: 'EA', label: 'EA', about: 'Les jeux d\'Electronic Arts et l\'abonnement EA Play.', home: 'https://www.ea.com/fr-fr/games', search: '', en: { home: 'https://www.ea.com/games', search: '' } },
  { id: 'ubisoft', launcher: 'Ubisoft', label: 'Ubisoft Store', about: 'Les jeux Ubisoft et Ubisoft+.', home: 'https://store.ubisoft.com/fr/', search: 'https://store.ubisoft.com/fr/search?q=', en: { home: 'https://store.ubisoft.com/us/', search: 'https://store.ubisoft.com/us/search?q=' } },
  { id: 'battlenet', launcher: 'Battle.net', label: 'Battle.net', about: 'Les jeux Blizzard et Activision.', home: 'https://shop.battle.net/fr-fr', search: '', en: { home: 'https://shop.battle.net/en-us', search: '' } },
  { id: 'rockstar', launcher: 'Rockstar', label: 'Rockstar Games Store', about: 'Les jeux Rockstar (GTA, Red Dead…).', home: 'https://store.rockstargames.com/fr/view-all-games', search: '', en: { home: 'https://store.rockstargames.com/view-all-games', search: '' } },
  { id: 'xbox', launcher: 'Xbox', label: 'Xbox / Microsoft Store', about: 'Jeux PC, dont ceux du Xbox Game Pass.', home: 'https://www.xbox.com/fr-FR/games/all-games/pc?PlayWith=PC,CloudGaming,XboxPlayAnywhere', search: '', en: { home: 'https://www.xbox.com/en-US/games/all-games/pc?PlayWith=PC,CloudGaming,XboxPlayAnywhere', search: '' } },
  // 1.0 : itch.io (jeux indépendants) : le site n'existe qu'en anglais, la page est la même dans les deux langues.
  { id: 'itch', launcher: 'itch.io', label: 'itch.io', about: 'Jeux indépendants, souvent gratuits ou à prix libre.', home: 'https://itch.io/games', search: 'https://itch.io/search?q=', en: { home: 'https://itch.io/games', search: 'https://itch.io/search?q=' } },
  // Boutique indépendante des launchers (revendeur de clés) : elle a sa propre page dans la barre. Le lien porte l'identifiant partenaire de l'auteur.
  { id: 'instant', launcher: '', standalone: true, label: 'Instant Gaming', about: 'Clés de jeux à prix réduit, à activer dans le launcher du jeu. Lien partenaire : un achat soutient le développeur d\'Omni Gaming.', home: 'https://www.instant-gaming.com/?igr=SoryaLuna', search: 'https://www.instant-gaming.com/fr/rechercher/?q=', en: { home: 'https://www.instant-gaming.com/en/?igr=SoryaLuna', search: 'https://www.instant-gaming.com/en/search/?q=' } },
  // Discord : pas une boutique, mais une page web comme les autres (session séparée). Seul le micro est autorisé, et seulement pour cette page.
  { id: 'discord', launcher: '', standalone: true, label: 'Discord', about: 'Messages et salons vocaux, dans une page à part. Ta connexion reste dans cette page : Omni Gaming ne la voit pas.', home: 'https://discord.com/app', search: '', permissions: ['microphone', 'screen'] }
];

// Coin « Social » : la page de discussions de Steam, posée dans la fenêtre comme les boutiques. Elle utilise la MÊME session de connexion que la boutique
// Steam (partition indiquée) : une seule connexion pour les deux. Elle n'est pas dans SHOPS (le sessionkeeper et les onglets Boutiques l'ignorent) et n'a
// pas de bloqueur de publicités.
const SOCIAL = [
  // 0.37 : Element (réseau Matrix) pour ceux qui l'utilisent à la place de Discord. Session à part (« persist:shop-element ») : la connexion est gardée
  // d'un démarrage à l'autre. Aucune permission (ni micro, ni caméra, ni partage d'écran) : c'est le chat écrit d'Element.
  // 0.39 : micro, partage d'écran (l'image ; le son de l'ordinateur seulement sous Windows) et notifications, comme pour Discord. Jamais la caméra.
  // permissionHosts : Element ouvre ses appels de groupe dans une page Jitsi (autre domaine) à l'intérieur de la page ; ces domaines-là reçoivent les mêmes droits.
  { id: 'element', launcher: '', label: 'Element', social: true, home: 'https://app.element.io/', permissions: ['microphone', 'screen', 'notifications'], permissionHosts: ['element.io', 'riot.im', 'jit.si'], about: 'Element (réseau Matrix), une messagerie ouverte : ta connexion reste dans la page, Omni Gaming ne la voit pas.' },
  { id: 'soc-steam', launcher: 'Steam', label: 'Steam', partition: 'persist:shop-steam', social: true, home: 'https://steamcommunity.com/chat/', about: 'Tes amis Steam et leurs discussions (le « chat Steam » du site). Connecte-toi une fois : la connexion est celle de la boutique Steam.' }
];

// Les autres launchers. Avec « uri » : leurs amis et leurs discussions sont dans leur application, qu'Omni Gaming peut ouvrir.
// Avec « unavailable » : pas disponible dans Omni Gaming (la carte le dit, sans bouton).
const SOCIAL_APPS = [
  { launcher: 'Steam', label: 'Steam', uri: 'steam://open/friends', note: 'Ouvre la fenêtre « Amis et discussions » de Steam (Steam doit être installé).' },
  { launcher: 'Epic', label: 'Epic Games', uri: 'com.epicgames.launcher://apps', note: 'Les amis d\'Epic n\'existent que dans l\'Epic Games Launcher (icône « personnes » en haut à droite) et l\'application mobile : pas sur le site.' },
  { launcher: 'Ubisoft', label: 'Ubisoft Connect', uri: 'uplay://', note: 'Les amis et le chat d\'Ubisoft Connect sont dans l\'application Ubisoft Connect (pas de page web).' },
  { launcher: 'EA', label: 'EA app', uri: 'origin2://', note: 'Les amis de l\'EA app sont dans l\'application EA (pas de page web).' },
  { launcher: 'Battle.net', label: 'Battle.net', uri: 'battlenet://', note: 'La liste d\'amis de Battle.net est dans l\'application Battle.net (panneau « Amis » en bas à droite).' },
  { launcher: 'GOG', label: 'GOG', unavailable: true, note: 'Pas disponible dans Omni Gaming.' },
  { launcher: 'Xbox', label: 'Xbox', unavailable: true, note: 'Pas disponible dans Omni Gaming.' },
  { launcher: 'Rockstar', label: 'Rockstar', unavailable: true, note: 'Pas disponible dans Omni Gaming.' }
];

const HOSTS = Array.from(new Set(SHOPS.concat(SOCIAL).flatMap(s => [s.home, s.search, s.en && s.en.home, s.en && s.en.search, s.fr && s.fr.home, s.fr && s.fr.search].filter(Boolean).map(u => new URL(u).hostname))));

// Une boutique ou une page sociale, par identifiant.
function findShop(id) { return SHOPS.find(x => x.id === id) || SOCIAL.find(x => x.id === id) || null; }
// Session (partition) d'une vue : celle de la boutique, ou celle indiquée par la page sociale.
function partitionOf(id) { const x = findShop(id); return (x && x.partition) || 'persist:shop-' + id; }

// Lien partenaire d'Instant Gaming : chaque page ouverte dans la fenêtre d'Omni Gaming porte « igr=SoryaLuna » à la fin de son adresse,
// pour que le lien partenaire de l'auteur s'applique réellement (un achat soutient le développeur d'Omni Gaming).
// Pas sur les pages de connexion, de compte, de panier ni de paiement (0.27) : le lien partenaire n'y sert à rien (il est retenu dès la
// première page vue), et l'ajouter à une page de connexion peut la perturber (« Email ou mot de passe incorrect » alors qu'ils sont bons).
const AFFILIATE = {
  hosts: ['www.instant-gaming.com', 'instant-gaming.com'], param: 'igr', value: 'SoryaLuna',
  skipSegments: ['login', 'logout', 'register', 'signup', 'signin', 'account', 'compte', 'cart', 'panier', 'checkout', 'payment', 'paiement', 'password', 'forgot', 'reset', 'api', 'ajax', 'auth', 'oauth', 'connect', 'sso', 'captcha', 'cdn-cgi']
};
function withAffiliate(url) {
  let u;
  try { u = new URL(String(url)); } catch (e) { return String(url); }
  if (u.protocol !== 'https:' || !AFFILIATE.hosts.includes(u.hostname)) return String(url);
  if (u.pathname.split('/').filter(Boolean).some(seg => AFFILIATE.skipSegments.includes(seg.toLowerCase()))) return String(url);
  const href = u.toString();
  const hashAt = href.indexOf('#');
  const hash = hashAt >= 0 ? href.slice(hashAt) : '';
  const base = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const q = base.indexOf('?');
  const path = q >= 0 ? base.slice(0, q) : base;
  const parts = (q >= 0 ? base.slice(q + 1) : '').split('&').filter(Boolean);
  // Une adresse qui porte déjà un identifiant partenaire (le nôtre, ou celui de quelqu'un d'autre) n'est jamais modifiée.
  if (parts.some(x => x.split('=')[0] === AFFILIATE.param)) return href;
  return path + '?' + parts.concat([AFFILIATE.param + '=' + AFFILIATE.value]).join('&') + hash;
}

// Boutiques dont la page ne reçoit AUCUN script de l'application (ni blocage des clés d'accès, voir passkey-preload.js) : leurs protections
// anti-robots (Cloudflare, DataDome…) refusent une page « retouchée » : vérification qui boucle (GOG), connexion refusée (Instant Gaming, Ubisoft, Rockstar).
const UNTOUCHED = ['ubisoft', 'rockstar', 'gog', 'instant'];

// Pages d'une boutique que l'application peut ouvrir directement (la fiche d'un jeu) : https et sur un site de cette boutique seulement.
const PAGE_HOSTS = {
  steam: ['store.steampowered.com'], epic: ['store.epicgames.com'], gog: ['www.gog.com'], amazon: ['luna.amazon.com'],
  'soc-steam': ['steamcommunity.com']
};
function pageAllowed(id, url) {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:') return false;
    const own = (PAGE_HOSTS[id] || []);
    return own.includes(u.hostname);
  } catch (e) { return false; }
}

// 1.1.4 : la page des jeux offerts (bouton « Jeux offerts » de la Boutique).
const FREE_PAGES = {
  epic: { fr: 'https://store.epicgames.com/fr/free-games', en: 'https://store.epicgames.com/en-US/free-games' },
  gog: { fr: 'https://www.gog.com/fr/games?priceRange=0,0&discounted=true', en: 'https://www.gog.com/en/games?priceRange=0,0&discounted=true' },
  amazon: { fr: 'https://luna.amazon.com/claims/home', en: 'https://luna.amazon.com/claims/home' }
};

// Adresse à ouvrir : la recherche de la boutique si elle en a une et qu'un texte est donné, sinon sa page d'accueil.
// 1.0 : lang = 'en' → la version anglaise du site (« en » de la boutique) ; lang = 'fr' → la version française quand elle doit être demandée (Steam, qui retient la langue
// dans un cookie) ; sans langue : l'adresse d'origine (française), comme avant.
function shopUrl(id, query, lang) {
  const shop = findShop(id);
  if (!shop) return '';
  const v = (lang === 'en' && shop.en) || (lang === 'fr' && shop.fr) || shop;
  const q = String(query == null ? '' : query).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 100);
  if (q && v.search) return withAffiliate(v.search + encodeURIComponent(q));
  return withAffiliate(v.home || shop.home);
}

module.exports = { SHOPS, SOCIAL, SOCIAL_APPS, findShop, partitionOf, HOSTS, UNTOUCHED, AFFILIATE, withAffiliate, PAGE_HOSTS, FREE_PAGES, pageAllowed, shopUrl };
