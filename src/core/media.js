'use strict';
// Omni 1.3.5 (demandé) : « Multimédia ». Les plateformes, les navigateurs de l'ordinateur et les réglages.
// Module sans Electron : testé par Node. Omni n'enregistre ni identifiant ni mot de passe : chaque plateforme se connecte
// dans un profil de navigateur à part, que seul le navigateur lit.
const nodePath = require('path');
const { cleanSaved } = require('./screens');

const SITES = [
  { id: 'netflix', name: 'Netflix', url: 'https://www.netflix.com/browse', color: '#8e2630' },
  // 1.4.10 : sous Linux, Prime Video répond « indisponible » quand Omni commande la page (essayé : sans la manette, le site s'ouvre ; sous Windows, les
  // deux marchent). « plainOn » : sur ce système, la page s'ouvre en fenêtre ordinaire, sauf si la personne rallume « Utiliser la manette ».
  { id: 'prime', name: 'Prime Video', url: 'https://www.primevideo.com/', color: '#1b5c85', plainOn: 'linux' },
  { id: 'hbo', name: 'HBO Max', url: 'https://www.hbomax.com/', color: '#49328a' },
  { id: 'disney', name: 'Disney+', url: 'https://www.disneyplus.com/', color: '#1d3f70' },
  { id: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', color: '#1f6b43' }
];
const CUSTOM_COLORS = ['#6b4a1f', '#2f5d62', '#5d3050', '#44506b', '#5a5a2c'];
const MAX_CUSTOM = 24;
const TIMERS = [0, 15, 30, 60, 90, 120];

// pilot : Omni peut commander le navigateur à la manette. engine « gecko » : Firefox (autre protocole, voir core/mediabidi.js). drm : « false » = des vidéos
// protégées peuvent être refusées.
const BROWSERS = [
  { id: 'chrome', name: 'Google Chrome', pilot: true, winget: 'Google.Chrome', reg: /^google chrome$/i, page: 'https://www.google.com/chrome/', flatpak: 'com.google.Chrome', bins: ['google-chrome-stable', 'google-chrome'],
    win: [['PF', 'Google', 'Chrome', 'Application', 'chrome.exe'], ['PF86', 'Google', 'Chrome', 'Application', 'chrome.exe'], ['LOCAL', 'Google', 'Chrome', 'Application', 'chrome.exe']] },
  { id: 'edge', name: 'Microsoft Edge', pilot: true, winget: 'Microsoft.Edge', reg: /^microsoft edge$/i, page: 'https://www.microsoft.com/edge', flatpak: 'com.microsoft.Edge', bins: ['microsoft-edge-stable', 'microsoft-edge'],
    win: [['PF86', 'Microsoft', 'Edge', 'Application', 'msedge.exe'], ['PF', 'Microsoft', 'Edge', 'Application', 'msedge.exe']] },
  { id: 'brave', name: 'Brave', pilot: true, flatpak: 'com.brave.Browser', bins: ['brave-browser', 'brave'],
    win: [['PF', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'], ['PF86', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'], ['LOCAL', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe']] },
  { id: 'vivaldi', name: 'Vivaldi', pilot: true, flatpak: 'com.vivaldi.Vivaldi', bins: ['vivaldi-stable', 'vivaldi'],
    win: [['LOCAL', 'Vivaldi', 'Application', 'vivaldi.exe'], ['PF', 'Vivaldi', 'Application', 'vivaldi.exe']] },
  { id: 'chromium', name: 'Chromium', pilot: true, drm: false, flatpak: 'org.chromium.Chromium', bins: ['chromium', 'chromium-browser'],
    win: [['LOCAL', 'Chromium', 'Application', 'chrome.exe']] },
  { id: 'firefox', name: 'Firefox', pilot: true, engine: 'gecko', winget: 'Mozilla.Firefox', reg: /^mozilla firefox/i, page: 'https://www.mozilla.org/firefox/', flatpak: 'org.mozilla.firefox', bins: ['firefox'],
    win: [['PF', 'Mozilla Firefox', 'firefox.exe'], ['PF86', 'Mozilla Firefox', 'firefox.exe'], ['LOCAL', 'Mozilla Firefox', 'firefox.exe']] }
];
const browser = id => BROWSERS.find(b => b.id === id) || null;

function winRoots(env) {
  const e = env || {};
  return { PF: e.ProgramFiles || e.PROGRAMFILES || 'C:\\Program Files', PF86: e['ProgramFiles(x86)'] || e['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', LOCAL: e.LOCALAPPDATA || '' };
}

// Linux : tous les emplacements possibles d'un navigateur (programmes du système, puis Flatpak).
const systemFiles = (b, o) => [].concat(...b.bins.map(bin => (o.binDirs || []).map(dir => nodePath.posix.join(dir, bin))));
const flatpakDirs = (b, o) => (b.flatpak ? ['/var/lib/flatpak/app/' + b.flatpak].concat(o.home ? [nodePath.posix.join(o.home, '.local/share/flatpak/app', b.flatpak)] : []) : []);

// o : { platform, env, home, exists(p), existsMany(liste) (facultatif), binDirs: [dossiers des programmes (Linux)] }.
// Rend les navigateurs présents, avec la façon de les lancer.
async function detect(o) {
  const out = [];
  const win = o.platform === 'win32';
  const roots = win ? winRoots(o.env) : null;
  let exists = o.exists;
  // Omni en Flatpak : chaque question à l'ordinateur coûte un aller-retour ; tous les emplacements sont demandés en une seule fois.
  if (!win && o.existsMany) {
    const there = await o.existsMany([].concat(...BROWSERS.map(b => systemFiles(b, o).concat(flatpakDirs(b, o)))));
    if (there) exists = async p => there.has(p);
  }
  for (const b of BROWSERS) {
    let found = null;
    if (win) {
      for (const [root, ...parts] of b.win) {
        if (!roots[root]) continue;
        const file = nodePath.win32.join(roots[root], ...parts);
        if (await exists(file)) { found = { file, how: '' }; break; }
      }
    } else {
      for (const file of systemFiles(b, o)) if (await exists(file)) { found = { file, how: '' }; break; }
      if (!found) for (const d of flatpakDirs(b, o)) if (await exists(d)) { found = { file: '', how: 'Flatpak' }; break; }
    }
    if (found) out.push({ id: b.id, name: b.name, pilot: b.pilot, engine: b.engine || 'chromium', drm: b.drm !== false, file: found.file, how: found.how, flatpak: found.how === 'Flatpak' ? b.flatpak : '' });
  }
  return out;
}

// Adresse d'un site ajouté par l'utilisateur. « https » obligatoire, sauf pour un serveur de la maison (Jellyfin, Plex…).
// Jamais d'identifiant ni de mot de passe dans l'adresse.
const HOME_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local)$/i;
function cleanUrl(text) {
  let s = String(text || '').trim();
  if (!s || s.length > 500 || /\s/.test(s)) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (e) { return ''; }
  if (u.username || u.password) return '';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && HOME_HOST.test(u.hostname))) return '';
  if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return '';
  return u.href;
}
// 1.4.0 (retour d'essai) : YouTube n'envoie que la première minute environ d'une vidéo quand un programme commande la page, et le navigateur le lui dit dès
// qu'Omni y branche la manette (mesuré avec Chrome et Firefox). Omni ne le cache pas au site : il ouvre YouTube en fenêtre ordinaire, sauf si la
// personne rallume « Utiliser la manette ».
const CUTS = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtubekids\.com|youtu\.be)$/i;
const cutsPiloted = url => { try { return CUTS.test(new URL(url).hostname); } catch (e) { return false; } };
const cleanName = text => String(text || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);

function normalize(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const custom = [];
  for (const c of Array.isArray(r.custom) ? r.custom : []) {
    const id = c && /^c[0-9a-z]{1,12}$/.test(c.id) ? c.id : '';
    const name = cleanName(c && c.name), url = cleanUrl(c && c.url);
    if (id && name && url && !custom.some(x => x.id === id) && custom.length < MAX_CUSTOM) custom.push({ id, name, url });
  }
  const ids = SITES.map(s => s.id).concat(custom.map(c => c.id));
  const strict = new Set(custom.filter(c => cutsPiloted(c.url)).map(c => c.id));
  const optIn = new Set(SITES.filter(s => s.plainOn).map(s => s.id).concat([...strict]));
  const per = {};
  for (const id of ids) {
    const p = r.per && r.per[id];
    if (!p || typeof p !== 'object') continue;
    const one = {};
    if (browser(p.browser)) one.browser = p.browser;
    if (p.pilot === false || (p.pilot === true && optIn.has(id))) one.pilot = p.pilot;   // « vrai » n'est gardé que là où ce n'est pas la règle (YouTube, Prime Video sous Linux)
    if (p.check === true) one.check = true;   // 1.3.13 : ce site demande la vérification « es-tu un humain ? »
    if (Object.keys(one).length) per[id] = one;
  }
  return {
    setup: r.setup === true,
    browser: browser(r.browser) ? r.browser : '',
    hidden: (Array.isArray(r.hidden) ? r.hidden : []).filter(id => SITES.some(s => s.id === id)),
    custom, per,
    fav: (Array.isArray(r.fav) ? r.fav : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i),
    order: (Array.isArray(r.order) ? r.order : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i),   // 1.3.8 : ordre choisi
    nohome: (Array.isArray(r.nohome) ? r.nohome : []).filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i),   // 1.3.8 : pas sur l'accueil
    last: ids.includes(r.last) ? r.last : '',
    screen: cleanSaved(r.screen),   // 1.3.12 : le dernier écran choisi (nom, taille et place), proposé d'abord
    adblock: ['adguard', 'ublock', 'none'].includes(r.adblock) ? r.adblock : 'adguard'   // 1.3.7 : antipub ajouté tout seul
  };
}

// Le navigateur utilisé pour une plateforme : celui choisi pour elle, sinon le choix général, sinon le premier qui sait être piloté.
function browserFor(config, siteId, found) {
  const has = id => found.find(b => b.id === id) || null;
  const own = config.per[siteId] && config.per[siteId].browser;
  return (own && has(own)) || (config.browser && has(config.browser)) || found.find(b => b.pilot && b.drm) || found.find(b => b.pilot) || found[0] || null;
}

// Les tuiles à afficher : l'ordre choisi (écran « Ranger ») ; tant que rien n'est rangé, favoris d'abord puis l'ordre d'origine.
// « all » : aussi les plateformes masquées (fenêtre de choix). « platform » : le système (certaines plateformes s'y ouvrent autrement).
function siteList(config, all, platform) {
  const list = SITES.map(s => Object.assign({ custom: false }, s))
    .concat(config.custom.map((c, i) => ({ id: c.id, name: c.name, url: c.url, color: CUSTOM_COLORS[i % CUSTOM_COLORS.length], custom: true })))
    .filter(s => all || !config.hidden.includes(s.id))
    .map(s => {
      const own = config.per[s.id] || {}, strict = s.custom && cutsPiloted(s.url), refused = !!s.plainOn && s.plainOn === platform;
      return Object.assign(s, {
        fav: config.fav.includes(s.id), hidden: config.hidden.includes(s.id), home: !(config.nohome || []).includes(s.id),
        browser: own.browser || '', check: !!own.check, strict, refused,
        // 1.3.13 : après une vérification Cloudflare, le site s'ouvre sans pilotage (fenêtre ordinaire en plein écran) ; YouTube, toujours (1.4.0).
        pilot: own.pilot !== false && !own.check && (!(strict || refused) || own.pilot === true)
      });
    });
  const order = config.order || [];
  if (!order.length) return list.filter(s => s.fav).concat(list.filter(s => !s.fav));
  const at = s => { const i = order.indexOf(s.id); return i < 0 ? order.length : i; };   // une plateforme ajoutée après va à la fin
  return list.sort((a, b) => at(a) - at(b));
}

// Dossier du profil qu'Omni donne au navigateur : jamais le profil habituel de la personne.
function profileDir(found, userData, home) {
  if (found.flatpak) return nodePath.posix.join(home, '.var/app', found.flatpak, 'config', 'omni-multimedia');
  return nodePath.join(userData, 'multimedia', found.id);
}
// Les profils qu'Omni a pu créer chez des navigateurs Flatpak : hors de son dossier, donc à retirer aussi quand tout est effacé.
const flatpakProfiles = home => (home ? BROWSERS.filter(b => b.flatpak).map(b => profileDir(b, '', home)) : []);

// plain : fenêtre ordinaire, sans aucun lien avec Omni (pour se connecter). Le lien de pilotage est ajouté par core/mediapilot.js ou core/mediabidi.js.
// win : sous Windows, Firefox se relance par défaut dans un second processus ; « --wait-for-browser » garde le premier en vie, qu'Omni peut suivre.
function launchArgs(found, o) {
  if (found.engine === 'gecko' || found.id === 'firefox') return ['--no-remote', '--profile', o.profile].concat(o.win ? ['--wait-for-browser'] : [], o.plain ? [o.url] : ['--kiosk', o.url]);
  const args = ['--user-data-dir=' + o.profile, '--no-first-run', '--no-default-browser-check', '--app=' + o.url];
  if (!o.plain) args.push('--start-fullscreen');
  return args;
}

module.exports = { SITES, cutsPiloted, BROWSERS, TIMERS, MAX_CUSTOM, browser, detect, cleanUrl, cleanName, normalize, browserFor, siteList, profileDir, flatpakProfiles, launchArgs, winRoots };
