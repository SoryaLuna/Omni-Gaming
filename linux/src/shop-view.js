'use strict';
// Boutiques affichées dans la fenêtre de l'application (comme dans Heroic) : chaque boutique est une vraie page web
// dans une vue séparée posée sur la zone de la page « Boutiques », avec sa propre session de connexion (cookies à part),
// sans accès à Omni ni à Node. Seul https est permis ; rien n'est téléchargé ; aucune permission n'est accordée.
// Les dépendances d'Electron sont passées en paramètre (voir main.js) pour pouvoir tester sans Electron.
const shops = require('./core/shops');
const { showSite } = require('./core/sitetitle');
const adblock = require('./core/adblock');
const discordCore = require('./core/discordpage');
const storageDiag = require('./core/storagediag');

const NAV_ACTIONS = ['back', 'forward', 'reload', 'stop', 'home', 'browser'];
const FLUSH_AFTER_MS = 4000;   // après un chargement ou un changement de page, la connexion est écrite sur le disque 4 s plus tard (Discord la garde dans le stockage de la page)

// Discord (page web) garde sa connexion dans le stockage de la page (« token »). Deux faits, tirés du journal d'un testeur (0.30) et de la page de Discord :
//  - Elle l'EFFACE de ce stockage dès qu'elle croit que les outils de développement sont ouverts (elle compare la taille de la fenêtre et celle de la
//    page : au-delà de 160 pixels d'écart, c'est « ouvert »). Dans Omni la page est plus petite que la fenêtre (menu à gauche) : Discord se
//    trompait, effaçait sa connexion, et ne la remettait qu'à la fermeture. Le petit script discord-preload.js rend à la page une taille de fenêtre
//    égale à la sienne : la connexion reste dans le stockage, donc sur le disque (même si le programme est tué).
//  - Elle ne remet sa connexion qu'au « beforeunload » VRAI (event.isTrusted) : un événement fabriqué par un script est ignoré. C'est pourquoi
//    l'ancien envoi d'un faux « beforeunload » (0.29 / 0.30) ne servait à rien. Avant de quitter, on ferme donc la page pour de vrai (navigation vers
//    une page vide), puis on écrit le stockage sur le disque.
// La connexion est-elle dans le stockage de la page ? Réponse « vrai / faux / inconnu » SEULEMENT : la valeur
// ne quitte jamais la page. (Discord retire « localStorage » de sa propre page : on lit celui d'un cadre vide du même site, qui partage le même stockage.)
const TOKEN_PRESENT_JS = '(function(){try{var f=document.createElement("iframe");f.style.display="none";document.body.appendChild(f);var v=f.contentWindow.localStorage.getItem("token");f.parentNode.removeChild(f);return v!==null&&v!==undefined&&String(v).length>0;}catch(e){return null;}})()';
const DISCORD_NOTE_DELAY_MS = 8000;
const SAVE_LOGIN_EVERY_MS = 5 * 60 * 1000;
// 1.0 (audit P2) : une boutique que l'utilisateur a quittée depuis plus de 10 minutes est fermée pour rendre sa mémoire (une page web ouverte pèse
// facilement 150 Mo ou plus). La connexion est gardée (même session) : en revenant, la boutique se rouvre sur son accueil.
// Jamais fermées : une page qui joue du son ; Discord et Element pendant qu'ils utilisent le micro, ou quand « Rester ouvert » est activé.
const IDLE_CLOSE_MS = 10 * 60 * 1000;
const SWEEP_EVERY_MS = 60 * 1000;
const keepsAlive = (id) => id === 'discord' || id === 'element';
const canStayOpen = (id) => keepsAlive(id) || id === 'soc-steam';   // 1.1.3 : le chat Steam peut aussi « Rester ouvert »
// 1.1.7 (demandé) : avec le pop-up des messages, une page de discussion déjà ouverte n'est plus fermée (sinon rien n'arrivait après 10 minutes).
const chatKeptOpen = (settings, id) => !!settings && (settings.msgPopup !== false || !!settings[(id === 'soc-steam' ? 'steamChat' : String(id)) + 'KeepOpen']);
// 1.1.2 : un appel ne doit pas être coupé, même quand personne ne parle au moment du contrôle : la page note les micros ouverts
// (Discord le fait déjà pour son interrupteur « Micro » ; Element reçoit ce petit script). Omni ne lit qu'un oui ou un non.
const MIC_WATCH_JS = '(function(){try{if(window.__omniMic)return;var live=window.__omniMic=[];var md=navigator.mediaDevices;if(!md||!md.getUserMedia)return;var g=md.getUserMedia.bind(md);md.getUserMedia=function(c){return g(c).then(function(s){try{s.getAudioTracks().forEach(function(t){live.push(t);});}catch(e){}return s;});};}catch(e){}})()';
const MIC_CHECK_JS = '(function(){try{var a=(window.__omni&&window.__omni.tracks)||window.__omniMic||[];return a.some(function(t){return t.readyState==="live";});}catch(e){return false;}})()';
const UNLOAD_WAIT_MS = 1200;       // fermeture « pour de vrai » de la page de Discord avant de quitter : on attend 1,2 s au plus
const DIAG_PREFIX = '[omni-diag] ';
const MSG_PREFIX = '[omni-msg] ';   // 1.1.3 : notification préparée par une page sociale (voir social-preload.js)
const MSG_PAGES = ['discord', 'element', 'soc-steam'];
// 1.2.13 : beaucoup de pages annoncent les messages non lus dans leur titre, même quand elles n'envoient aucune notification (réglage
// éteint côté site) : « (2) Discord | … », « Element [1] | … ». Rend ce nombre, ou 0 (un simple point « • » ne compte pas : trop fréquent).
function titleCount(title) {
  const t = String(title == null ? '' : title);
  const m = /^\s*\((\d{1,4})\+?\)/.exec(t) || /\[(\d{1,4})\+?\]/.exec(t.split('|')[0]);
  return m ? Number(m[1]) : 0;
}
const TITLE_SETTLE_MS = 20000;   // après un chargement, les messages déjà non lus ne sont pas annoncés comme « nouveaux »
const TITLE_DELAY_MS = 3000;     // on laisse d'abord passer la notification de la page, quand elle en envoie une

// Titre et début d'un message reçu, nettoyés (une ligne, sans caractères de contrôle), ou null.
function parseMessage(text) {
  const t = String(text == null ? '' : text);
  if (!t.startsWith(MSG_PREFIX)) return null;
  let o;
  try { o = JSON.parse(t.slice(MSG_PREFIX.length)); } catch (e) { return null; }
  const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, ' ').trim().slice(0, n);
  const title = o && typeof o === 'object' ? clean(o.t, 120) : '';
  return title ? { title, body: clean(o.b, 300) } : null;
}
// Secours si le script de démarrage n'a pas pu s'exécuter : même correction de taille, appliquée dès que le document est prêt.
const PAGE_SIZE_FIX_JS = '(function(){try{["Width","Height"].forEach(function(k){Object.defineProperty(window,"outer"+k,{configurable:true,enumerable:true,get:function(){return window["inner"+k];},set:function(){}});});}catch(e){}return true;})()';

// Ligne de mesure écrite par discord-preload.js (« [omni-diag] gdm ok {...} ») -> phrase pour le journal. Rien d'autre n'est accepté.
function describeDiag(text) {
  const t = String(text == null ? '' : text);
  if (!t.startsWith(DIAG_PREFIX)) return null;
  const m = /^(win|gdm call|gdm ok|gdm error|gdm ended|gdm state|gdm level|gdm send|gdm devices) (\{.*\})$/.exec(t.slice(DIAG_PREFIX.length));
  if (!m) return null;
  let o;
  try { o = JSON.parse(m[2]); } catch (e) { return null; }
  if (!o || typeof o !== 'object') return null;
  const n = v => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : '?');
  const w = v => String(v == null ? '' : v).replace(/[^A-Za-z0-9 _.:,()\-]/g, '').slice(0, 100);
  if (m[1] === 'win') return { kind: 'win', text: 'Discord : écart de taille vu par la page entre la fenêtre et la page : ' + n(o.w) + ' × ' + n(o.h) + ' px (Discord croit « outils de développement ouverts » au-delà de 160 : ' + (n(o.w) > 160 || n(o.h) > 160 ? 'sans la correction d\'Omni, la connexion aurait été effacée' : 'pas de risque') + ').' };
  const seen = o2 => (o2.vis ? ' ; page ' + (o2.vis === 'visible' ? 'visible' : 'CACHÉE') + (o2.foc === true ? ', au premier plan' : o2.foc === false ? ', sans le focus' : '') : '');
  // Quel essai (0.32) : A = la demande telle quelle ; B = sans les options « sans écho » ; C = sans le son ; R (0.34) = avec le son, autre méthode de capture.
  const stage = v => (v === 'B' ? ', essai sans les options « sans écho »' : v === 'C' ? ', essai SANS le son' : v === 'R' ? ', nouvel essai avec le son (autre méthode)' : '');
  const keys = v => String(v == null ? '' : v).replace(/[^A-Za-z,:]/g, '').slice(0, 120);
  if (m[1] === 'gdm call') return { kind: 'call', text: 'Discord : partage d\'écran, la page demande le flux (demande ' + w(o.want) + (keys(o.ak) ? ', options du son : ' + keys(o.ak) : '') + (Number(o.strip) === 1 ? ' ; Omni retire les options « sans écho »' : '') + ')' + seen(o) + '.' };
  if (m[1] === 'gdm ok') return { kind: 'ok', audio: Number(o.a) > 0, wantsAudio: /a[o1]$/.test(String(o.want || '')), text: 'Discord : partage d\'écran, la page a reçu le flux (demande ' + w(o.want) + stage(o.st) + ', vidéo : ' + n(o.v) + ', son : ' + n(o.a) + ', ' + n(o.w) + '×' + n(o.h) + ', ' + n(o.fps) + ' images/s, type « ' + w(o.surface) + ' »' + (n(o.a) > 0 && o.al ? ', piste son « ' + w(o.al) + ' »' + (Number(o.am) === 1 ? ' muette' : '') : '') + ')' + seen(o) + '.' };
  if (m[1] === 'gdm error') return { kind: 'error', wantsAudio: /a[o1]$/.test(String(o.want || '')), retry: Number(o.retry) === 1, text: 'Discord : partage d\'écran, la page a reçu une ERREUR (demande ' + w(o.want) + stage(o.st) + ') : ' + w(o.name) + ' — ' + w(o.msg) + '.' };
  if (m[1] === 'gdm ended') return { kind: 'ended', text: 'Discord : partage d\'écran, la piste « ' + w(o.kind) + ' » s\'est arrêtée au bout de ' + n(o.after) + ' s.' };
  // 0.33 : où le son se perd-il ? niveau reçu de l'ordinateur (0 à 1000, silence = 0), piste branchée par la page, octets de son envoyés.
  if (m[1] === 'gdm level') {
    if (o.err) return { kind: 'level', text: 'Discord : partage d\'écran, mesure du son impossible (' + w(o.err) + ').' };
    if (o.peak === undefined) return { kind: 'level', text: 'Discord : partage d\'écran, mesure du son impossible (piste « ' + w(o.live) + ' »).' };
    return { kind: 'level', peak: n(o.peak), text: 'Discord : partage d\'écran, niveau du son de l\'ordinateur reçu (' + (Number(o.t) >= 10 ? 'vers 10 s' : 'au début') + ') : crête ' + n(o.peak) + ' sur 1000, moyenne ' + n(o.avg) + ' (' + n(o.n) + ' mesures, piste « ' + w(o.live) + ' »)' + (n(o.peak) === 0 ? ' : SILENCE reçu (rien ne jouait, ou le son n\'arrive pas)' : '') + '.' };
  }
  // 0.33.1 : sorties son vues par la page quand le son de l'ordinateur n'a pas pu démarrer (d = sortie par défaut de Windows, c = sortie « communications »).
  if (m[1] === 'gdm devices') {
    const outs = Array.isArray(o.out) ? o.out.slice(0, 6) : [];
    const one = x => ((x && x.d === 'd') ? 'PAR DÉFAUT' : (x && x.d === 'c') ? 'communications' : 'autre') + ' « ' + w(x && x.l) + ' »';
    return { kind: 'devices', text: 'Discord : partage d\'écran, sorties son vues par la page : ' + n(o.n) + (outs.length ? ' (' + outs.map(one).join(' ; ') + ')' : ' (noms cachés par Windows ou par la page)') + ', entrées (micros) : ' + n(o.i) + '.' };
  }
  if (m[1] === 'gdm send') {
    if (o.ev) return { kind: 'send', text: 'Discord : partage d\'écran, la page a branché la piste son sur une connexion (' + w(o.ev) + (Number(o.sender) === 1 ? '' : ', sans émetteur lisible') + ').' };
    return { kind: 'send', bytes: n(o.bytes), text: 'Discord : partage d\'écran, son envoyé vers Discord ' + n(o.after) + ' s plus tard : ' + n(o.bytes) + ' octets, ' + n(o.packets) + ' paquets' + (n(o.bytes) <= 0 ? ' (RIEN n\'est envoyé)' : '') + '.' };
  }
  return { kind: 'state', text: 'Discord : partage d\'écran, ' + n(o.after) + ' s après le début : piste vidéo « ' + w(o.v) + ' »' + (o.muted === true ? ' (sans image reçue)' : '') + ', piste son « ' + w(o.a) + ' »' + (Number(o.am) === 1 ? ' (muette : aucun son reçu pour l\'instant)' : '') + '.' };
}

// Lignes que la page de Discord écrit elle-même dans sa console au sujet de la voix et du partage (état de la connexion, erreurs du flux) :
// seulement celles qui parlent de ces sujets, sans adresses, sans nombres longs ni suites de lettres longues (identifiants, jetons), 110 signes au plus.
const PAGE_LOG_TOPIC = /rtc|voice|stream|screen ?share|go ?live|display ?media|capture|\b(?:ice|dtls|sdp)\b/i;
function describePageLog(text, level) {
  let t = String(text == null ? '' : text);
  if (t.startsWith(DIAG_PREFIX) || t.startsWith(MSG_PREFIX) || !PAGE_LOG_TOPIC.test(t) || /token|authorization|password|cookie/i.test(t)) return null;
  t = t.replace(/https?:\/\/([^\/\s:?#]+)[^\s]*/gi, '$1')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, 'x.x.x.x')
    .replace(/[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}/gi, 'ipv6')
    .replace(/[A-Za-z0-9_+\/=-]{16,}/g, '…')
    .replace(/\d{6,}/g, '#')
    .replace(/%c/g, '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
  if (!t) return null;
  const lv = level === 3 || level === 'error' ? 'erreur' : (level === 2 || level === 'warning' ? 'avertissement' : '');
  return 'Discord (page' + (lv ? ', ' + lv : '') + ') : ' + t;
}

// Où en est la page de Discord, en un mot (début du chemin seulement, jamais l'adresse entière) : pour comprendre d'après le journal si elle est
// connectée ou revenue sur l'écran de connexion.
function discordPageKind(url) {
  let seg = '';
  try { seg = String(new URL(String(url)).pathname.split('/')[1] || ''); } catch (e) { return 'illisible'; }
  if (seg === 'login' || seg === 'register') return 'sur l\'écran de connexion (non connectée)';
  if (seg === 'channels' || seg === 'app' || seg === 'activity' || seg === 'discovery') return 'connectée (' + seg + ')';
  return /^[a-z-]{1,20}$/.test(seg) ? 'sur « /' + seg + ' »' : 'sur la page d\'accueil';
}
const SAVE_LOGIN_SETTLE_MS = 250;   // la page écrit le stockage, puis le moteur le transmet : on lui laisse ce court instant avant l'écriture sur disque

// Écrit sur le disque les cookies et le stockage de la page d'une session (rien ne se perd si le programme se ferme juste après).
async function flushSession(ses) {
  try {
    if (!ses) return;
    if (typeof ses.flushStorageData === 'function') ses.flushStorageData();
    if (ses.cookies && typeof ses.cookies.flushStore === 'function') await ses.cookies.flushStore();
  } catch (e) { /* sans gravité : la prochaine écriture suivra */ }
}

function isHttps(url) {
  try { return new URL(String(url)).protocol === 'https:'; } catch (e) { return false; }
}

// La page doit se présenter comme un navigateur ordinaire : certains sites refusent un agent « Electron ».
function browserAgent(ua) {
  return String(ua || '').replace(/\s?Electron\/\S+/i, '').replace(/\s?(?:ma-ludotheque|omni-?gaming)\/\S+/i, '').trim();
}

// Erreurs réseau passagères (connexion coupée, délai, protocole) : la page est rechargée une fois toute seule.
const TRANSIENT = new Set([-7, -100, -101, -102, -103, -104, -105, -106, -109, -118, -324, -337, -355]);
// 1.3.12 (audit B1) : nouveaux essais tout seuls après un échec passager, de plus en plus espacés (puis toutes les minutes). Sans réseau du tout,
// Omni n'essaie pas : il regarde seulement s'il revient, et recharge la page aussitôt.
const RETRY_MS = [1500, 5000, 15000, 30000, 60000];
const ONLINE_CHECK_MS = 3000;

// 1.1.2 (demandé) : dans le chat Steam, « Jouer » sur une invitation ouvre le lien du jeu avec Steam. Seules ces formes exactes passent.
const STEAM_JOIN = [
  /^steam:\/\/joinlobby\/\d{1,10}\/\d{1,20}(\/\d{1,20})?\/?$/,
  /^steam:\/\/rungameid\/\d{1,20}\/?$/,
  /^steam:\/\/run\/\d{1,10}(\/\/[A-Za-z0-9_+.:=%-]{0,200})?\/?$/,
  /^steam:\/\/rungame\/\d{1,10}\/\d{1,20}(\/[A-Za-z0-9_+.:=%-]{0,200})?\/?$/,
  /^steam:\/\/connect\/[A-Za-z0-9.-]{1,100}(:\d{1,5})?\/?$/
];
function isSteamInvite(url) {
  const u = String(url || '');
  return u.length <= 300 && !u.includes('..') && STEAM_JOIN.some(re => re.test(u));
}

// 1.3.1 (demandé) : un lien cliqué dans Discord, Element ou le chat Steam part dans le navigateur de l'ordinateur, la page de discussion reste en place.
const CHAT_PAGES = ['discord', 'element', 'soc-steam'];
// L'adresse à donner au navigateur, ou '' si ce n'est pas une page web ordinaire (http ou https, sans identifiant dans l'adresse).
// « $ » est codé : sous Linux l'adresse passe par « systemd-run », qui remplacerait sinon « ${NOM} » par un réglage de l'ordinateur.
function webLink(url) {
  try {
    const u = new URL(String(url));
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password) return '';
    const href = u.href.replace(/\$/g, '%24');
    return href.length <= 2000 ? href : '';
  } catch (e) { return ''; }
}

// La page appartient-elle au site de cette boutique (https, même domaine ou sous-domaine) ?
function sameSite(shop, url) {
  if (!isHttps(url)) return false;
  let host;
  try { host = new URL(String(url)).hostname; } catch (e) { return false; }
  let home;
  try { home = new URL(shop.home).hostname; } catch (e) { return false; }
  return host === home || host.endsWith('.' + home);
}

// 0.39 : la page appartient-elle au site de la boutique OU à l'un de ses domaines associés (« permissionHosts », ex. Jitsi pour les appels de groupe d'Element) ?
function siteAllowed(shop, url) {
  if (sameSite(shop, url)) return true;
  if (!isHttps(url) || !Array.isArray(shop.permissionHosts)) return false;
  let host;
  try { host = new URL(String(url)).hostname; } catch (e) { return false; }
  return shop.permissionHosts.some(h => host === h || host.endsWith('.' + h));
}

// Permissions d'une page sociale autre que Discord (Element) : exactement ce que sa définition annonce (« permissions »), seulement pour une page https de ses
// domaines. Le micro = « media » en audio seulement (jamais la caméra) ; le partage d'écran = « display-capture » (la source se choisit dans Omni) ;
// « notifications » = les notifications du système quand un message arrive.
function socialAllowed(shop, perm, url, types) {
  const perms = Array.isArray(shop.permissions) ? shop.permissions : [];
  if (!siteAllowed(shop, url)) return false;
  if (perm === 'media') return perms.includes('microphone') && (Array.isArray(types) ? types : []).every(t => t === 'audio' || t === 'unknown');
  if (perm === 'speaker-selection') return perms.includes('microphone');
  if (perm === 'display-capture') return perms.includes('screen');
  if (perm === 'notifications') return perms.includes('notifications');
  return false;
}

// Le micro (« media » en audio seulement) pour la boutique qui le demande dans sa définition ; tout le reste est refusé.
function micAllowed(allowMic, shop, perm, url, types) {
  if (!allowMic || perm !== 'media' || !sameSite(shop, url)) return false;
  const list = Array.isArray(types) ? types : [];
  return list.every(t => t === 'audio' || t === 'unknown');
}

// Permissions de la page Discord, selon les interrupteurs de la page (micro, sortie audio, partage d'écran) : le micro (« media » en audio
// seulement) si « Accès micro » est actif, le choix de la sortie audio (« speaker-selection ») si « Accès sortie audio » est actif, et la capture
// d'écran (« display-capture ») si « Partage d'écran » est actif. Seulement pour une page https du site de Discord ; tout le reste (caméra,
// notifications…) reste refusé. Pour le partage d'écran, le choix de la source se fait dans Omni, jamais dans la page.
function discordAllowed(prefs, shop, perm, url, types) {
  const p = discordCore.cleanPrefs(prefs);
  if (perm === 'media') return micAllowed(p.mic, shop, perm, url, types);
  if (perm === 'speaker-selection') return p.audio && micAllowed(true, shop, 'media', url, ['audio']);
  if (perm === 'display-capture') return p.screen && sameSite(shop, url);
  return false;
}

function cleanRect(r) {
  const n = v => Math.max(0, Math.min(20000, Math.round(Number(v) || 0)));
  const o = r && typeof r === 'object' ? r : {};
  return { x: n(o.x), y: n(o.y), width: n(o.width), height: n(o.height) };
}

// deps : { WebContentsView, session, getWindow, openExternal(url), openWebLink(url), emit(channel, payload), log }
function createShopView(deps) {
  const d = deps || {};
  const log = d.log || (() => {});
  const emit = d.emit || (() => {});
  const views = new Map();   // id de boutique -> { view, loaded, hiddenAt }
  const now = typeof d.now === 'function' ? d.now : () => Date.now();
  // 1.1.1 : Discord et Element sont « gardés ouverts » seulement si la personne l'a demandé (« Rester ouvert ») ; sans réglage fourni (tests), l'ancien comportement : toujours.
  const keepsOpen = (id) => canStayOpen(id) && (typeof d.getKeepOpen === 'function' ? !!d.getKeepOpen(id) : keepsAlive(id));
  const idleMs = Number(d.idleCloseMs) >= 0 && d.idleCloseMs != null ? Number(d.idleCloseMs) : IDLE_CLOSE_MS;
  const sweepMs = Number(d.sweepEveryMs) > 0 ? Number(d.sweepEveryMs) : SWEEP_EVERY_MS;
  let sweeper = null;
  let discordNow = null;     // réglages Discord (micro, sortie audio, zoom) ; lus dans les réglages de l'utilisateur au premier besoin
  const discordPrefs = () => {
    if (!discordNow) discordNow = discordCore.cleanPrefs(typeof d.getDiscordPrefs === 'function' ? d.getDiscordPrefs() : null);
    return discordNow;
  };
  let current = null;        // id de la boutique affichée
  let parked = false;        // vue de Discord poussée hors de l'écran pendant le choix du partage d'écran (voir park)
  let covered = false;       // vue garée pendant qu'un menu d'Omni passe par-dessus (voir cover)
  const pictureMs = Number(d.pictureMs) > 0 ? Number(d.pictureMs) : 1500;   // jamais d'attente sans fin pour l'image de la page
  let rect = { x: 0, y: 0, width: 0, height: 0 };

  // ---- Partage d'écran (Discord) ----
  // La page demande « getDisplayMedia » : on liste les écrans et fenêtres, on envoie la liste à la fenêtre d'Omni (qui montre son propre choix),
  // puis on répond à la page avec la source choisie. Rien n'est capturé avant ce choix. Le son de l'ordinateur ne se capte qu'en entier
  // (« loopback », Windows) : il contient donc aussi la voix des autres dans Discord.
  const PICK_TIMEOUT_MS = Number.isFinite(d.screenPickTimeoutMs) ? d.screenPickTimeoutMs : 120000;
  let pick = null;      // demande en attente : { token, callback, sources, timer, answerTimer }
  let pickSeq = 0;
  let audioFailed = false;   // le dernier partage AVEC le son a échoué côté page : la case « son » est décochée la fois suivante
  let lastShare = null;      // dernier partage lancé AVEC le son : { src, at, retried, used } ; sert à le relancer sans le son s'il échoue (0.32)
  const RETRY_WINDOW_MS = Number.isFinite(d.screenRetryWindowMs) ? d.screenRetryWindowMs : 10000;
  // Son de l'ordinateur (0.34). Windows sait capter le son de deux façons :
  //  - « loopback » : toute la sortie son de la carte audio par défaut. Échoue (« Could not start audio source ») sur certains casques / cartes qui
  //    annoncent un son surround (7.1) : Chromium ouvre alors la capture en stéréo et Windows la refuse ;
  //  - « loopbackWithoutChrome » : le son de toutes les applications SAUF celui d'Omni (donc sans la voix des autres dans Discord : pas d'écho
  //    chez ceux qui regardent). Windows convertit lui-même le format, donc le surround ne gêne pas. Demande Windows 11 (build 20348 et plus).
  // On essaie d'abord la méthode par application quand Windows la permet, puis la sortie entière, puis (en dernier) le partage sans le son.
  const winBuild = Number.isFinite(d.winBuild) ? d.winBuild : 0;   // 10.0.22631 -> 22631 ; 0 = inconnu
  const AUDIO_PROCESS = 'loopbackWithoutChrome';
  const AUDIO_DEVICE = 'loopback';
  const audioModes = () => ((d.platform || process.platform) !== 'win32' ? [] : (winBuild >= 20348 ? [AUDIO_PROCESS, AUDIO_DEVICE] : [AUDIO_DEVICE]));
  const modeName = m => (m === AUDIO_PROCESS ? 'son des applications sans celui d\'Omni' : 'toute la sortie son');
  // Ce que la page répond à sa demande (voir discord-preload.js) : sert à décocher le son après un échec, et le journal le raconte.
  // Son de l'ordinateur impossible (0.32) : la page garde sa demande en attente quelques secondes (info.retry) ; Omni lui redonne alors un geste
  // de l'utilisateur (executeJavaScript avec « userGesture ») pour qu'elle relance le même partage SANS le son. Le choix de l'écran n'est pas reposé.
  function screenNote(info, wc) {
    if (!info) return;
    const soon = !!lastShare && !lastShare.retried && Date.now() - lastShare.at < RETRY_WINDOW_MS;
    const canRetry = info.kind === 'error' && info.retry && soon && wc && typeof wc.executeJavaScript === 'function';
    // Une autre méthode de capture du son reste à essayer ? (0.34) Dans ce cas l'échec n'est pas encore définitif.
    const nextMode = canRetry && Array.isArray(lastShare.modes) ? lastShare.modes[lastShare.idx + 1] : '';
    if (info.kind === 'error' && info.wantsAudio && !nextMode && !audioFailed) { audioFailed = true; log('Discord : le partage avec le son de l\'ordinateur a échoué : la case « son » sera décochée la prochaine fois.'); }
    if (canRetry && nextMode) {
      const before = lastShare.modes[lastShare.idx];
      lastShare.idx++;
      lastShare.again = true;
      lastShare.at = Date.now();
      log('Discord : la méthode « ' + modeName(before) + ' » n\'a pas démarré : nouvel essai du son avec la méthode « ' + modeName(nextMode) + ' » (même écran ou fenêtre).');
      try { Promise.resolve(wc.executeJavaScript('(function(){try{if(window.__omniRetry)window.__omniRetry(true);}catch(e){}})()', true)).catch(() => {}); } catch (e) { /* page fermée */ }
    } else if (canRetry) {
      lastShare.retried = true;
      lastShare.again = false;
      lastShare.at = Date.now();
      log('Discord : le son de l\'ordinateur n\'a pas démarré : nouvel essai du partage sans le son (même écran ou fenêtre).');
      try { Promise.resolve(wc.executeJavaScript('(function(){try{if(window.__omniRetry)window.__omniRetry();}catch(e){}})()', true)).catch(() => {}); } catch (e) { /* page fermée */ }
    }
    if (info.kind === 'ok') {
      if (info.audio) {
        audioFailed = false;
        if (lastShare && Array.isArray(lastShare.modes) && lastShare.modes[lastShare.idx]) log('Discord : le son de l\'ordinateur est partagé (méthode « ' + modeName(lastShare.modes[lastShare.idx]) + ' »).');
      }
      if (!lastShare || !lastShare.retried) lastShare = null;
    }
  }
  // Nouvelle demande de la page, avec le son, juste après l'échec d'une méthode : on répond tout de suite avec la méthode suivante, même source.
  function retryWithNextMode(callback) {
    const prev = lastShare;
    prev.again = false;
    const mode = prev.modes[prev.idx];
    try {
      callback({ video: prev.src, audio: mode });
      prev.at = Date.now();
      log('Discord : partage d\'écran relancé avec le son (méthode « ' + modeName(mode) + ' »).');
    } catch (e) {
      log('Discord : nouvel essai du son impossible (' + clipName(e && e.message || e) + ') : partage sans le son.');
      lastShare = { src: prev.src, at: Date.now(), retried: true, modes: [], idx: 0 };
      try { callback({ video: prev.src }); lastShare = null; } catch (e2) { refuse(callback); }
    }
  }
  // Nouvelle demande de la page juste après un échec du son : on répond tout de suite, sans le son, avec la même source.
  function retryWithoutSound(callback) {
    const prev = lastShare;
    lastShare = null;
    try {
      callback({ video: prev.src });
      log('Discord : partage d\'écran relancé SANS le son de l\'ordinateur.');
      try { emit('screenpick', { notice: 'Le son de l\'ordinateur n\'a pas pu être partagé (Windows ou le pilote audio l\'a refusé, même avec la deuxième méthode). L\'image est partagée sans le son. Si ton casque est réglé en surround (7.1), essaie le mode stéréo dans les réglages de son de Windows ; le détail est dans le journal.' }); } catch (e) { /* fenêtre en fermeture */ }
    } catch (e) { log('Discord : nouvel essai sans le son impossible (' + clipName(e && e.message || e) + ').'); refuse(callback); }
  }
  const clipName = t => String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  function refuse(callback) { try { callback({}); } catch (e) { try { callback(null); } catch (e2) { /* déjà répondu */ } } }
  function endPick(reason) {
    if (!pick) return;
    const p = pick; pick = null;
    clearTimeout(p.timer);
    clearTimeout(p.answerTimer);
    refuse(p.callback);
    log('Discord : partage d\'écran ' + (reason || 'annulé') + '.');
    try { emit('screenpick', { token: p.token, close: true }); } catch (e) { /* fenêtre en fermeture */ }
  }
  function thumbOf(img) {
    try {
      if (!img || (typeof img.isEmpty === 'function' && img.isEmpty())) return '';
      if (typeof img.toJPEG === 'function') return 'data:image/jpeg;base64,' + img.toJPEG(60).toString('base64');
      return typeof img.toDataURL === 'function' ? img.toDataURL() : '';
    } catch (e) { return ''; }
  }
  function onDisplayRequest(shop, request, callback) {
    const origin = request && (request.securityOrigin || (request.frame && request.frame.url)) || '';
    const who = shop.label || 'Discord';
    if (shop.id === 'discord' && !discordPrefs().screen) { log('Discord : partage d\'écran refusé (interrupteur « Partage d\'écran » coupé).'); refuse(callback); return; }
    if (!siteAllowed(shop, origin)) { log(who + ' : partage d\'écran refusé (page hors ' + who + ').'); refuse(callback); return; }
    if (!d.desktopCapturer || typeof d.desktopCapturer.getSources !== 'function') { log(who + ' : partage d\'écran impossible (liste des écrans indisponible).'); refuse(callback); return; }
    if (lastShare && lastShare.retried && Date.now() - lastShare.at < RETRY_WINDOW_MS && request && request.audioRequested === false) { retryWithoutSound(callback); return; }
    if (lastShare && lastShare.again && Date.now() - lastShare.at < RETRY_WINDOW_MS && request && request.audioRequested !== false) { retryWithNextMode(callback); return; }
    endPick('remplacé par une nouvelle demande');
    const token = ++pickSeq;
    pick = { token, callback, sources: [], timer: null };
    Promise.resolve(d.desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false })).then(list => {
      if (!pick || pick.token !== token) return;
      const sources = (Array.isArray(list) ? list : []).filter(x => x && typeof x.id === 'string' && (x.id.startsWith('screen:') || clipName(x.name))).slice(0, 30);
      if (!sources.length) { log(who + ' : partage d\'écran : aucun écran ni fenêtre trouvé.'); endPick('annulé (rien à partager)'); return; }
      pick.sources = sources;
      pick.timer = setTimeout(() => endPick('annulé (pas de choix au bout de 2 minutes)'), PICK_TIMEOUT_MS);
      if (pick.timer && typeof pick.timer.unref === 'function') pick.timer.unref();
      const audioOk = (d.platform || process.platform) === 'win32' && !(request && request.audioRequested === false);
      log(who + ' : partage d\'écran demandé (' + sources.length + ' source(s) proposée(s)).');
      emit('screenpick', {
        // 0.32 : la case « son » est de nouveau cochée au départ (si le son n'a pas pu démarrer, Omni relance le partage sans le son) ; décochée après un échec.
        token, audio: audioOk, audioDefault: !audioFailed, audioNote: audioFailed ? 'failed' : '',
        sources: sources.map(x => ({ id: x.id, kind: x.id.startsWith('screen:') ? 'screen' : 'window', name: clipName(x.name) || (x.id.startsWith('screen:') ? 'Écran' : 'Fenêtre'), thumb: thumbOf(x.thumbnail) }))
      });
    }).catch(e => { log('Discord : liste des écrans illisible (' + clipName(e && e.message || e) + ').'); endPick('annulé (liste des écrans illisible)'); });
  }
  // Réponse de la fenêtre d'Omni : sourceId = identifiant choisi (ou rien pour annuler), withAudio = partager aussi le son de l'ordinateur.
  // La réponse à la page part un court instant APRÈS le clic : pendant le choix, la vue de Discord était retirée (la fenêtre de choix passe par-dessus) ;
  // on la laisse revenir au premier plan avant de lui donner le flux, comme dans un navigateur où la page reste visible pendant le partage.
  function resolveScreenPick(token, sourceId, withAudio) {
    if (!pick || pick.token !== Number(token) || pick.chosen) return { ok: false };
    if (!sourceId) { endPick('annulé par l\'utilisateur'); return { ok: true, cancelled: true }; }
    const src = pick.sources.find(x => x.id === String(sourceId));
    if (!src) { endPick('annulé (source introuvable)'); return { ok: false }; }
    const p = pick;
    p.chosen = true;
    clearTimeout(p.timer);
    const modes = withAudio ? audioModes() : [];
    const loop = modes.length > 0;
    const answer = () => {
      if (pick !== p) return;
      pick = null;
      const what = src.id.startsWith('screen:') ? 'un écran' : 'une fenêtre';
      try {
        p.callback(loop ? { video: src, audio: modes[0] } : { video: src });
        log('Discord : partage d\'écran lancé (' + what + ', son de l\'ordinateur : ' + (loop ? 'oui' : 'non') + ')' + (loop ? ' ; méthode « ' + modeName(modes[0]) + ' »' + (winBuild ? ', Windows build ' + winBuild : '') : '') + '.');
        lastShare = loop ? { src, at: Date.now(), retried: false, modes, idx: 0, again: false } : null;
      } catch (e) {
        log('Discord : partage d\'écran impossible (' + clipName(e && e.message || e) + ')' + (loop ? ' : nouvel essai sans le son.' : '.'));
        // Electron refuse la demande avec le son : on donne quand même l'image ; sinon la page resterait à attendre sans fin.
        try {
          if (loop) { p.callback({ video: src }); lastShare = null; audioFailed = true; try { emit('screenpick', { notice: 'Le son de l\'ordinateur n\'a pas pu être partagé. L\'image est partagée sans le son : le détail est dans le journal.' }); } catch (e3) { /* fenêtre en fermeture */ } }
          else refuse(p.callback);
        } catch (e2) { log('Discord : partage d\'écran impossible (' + clipName(e2 && e2.message || e2) + ').'); refuse(p.callback); }
      }
    };
    const delay = Number.isFinite(d.screenAnswerDelayMs) ? d.screenAnswerDelayMs : 450;
    if (delay <= 0) answer();
    else { p.answerTimer = setTimeout(answer, delay); if (p.answerTimer && typeof p.answerTimer.unref === 'function') p.answerTimer.unref(); }
    return { ok: true, audio: loop };
  }

  function history(wc) {
    const h = wc.navigationHistory;
    return {
      back: h && typeof h.canGoBack === 'function' ? h.canGoBack() : !!(wc.canGoBack && wc.canGoBack()),
      forward: h && typeof h.canGoForward === 'function' ? h.canGoForward() : !!(wc.canGoForward && wc.canGoForward())
    };
  }

  function snapshot() {
    if (!current) return { id: null };
    const entry = views.get(current);
    const wc = entry.view.webContents;
    const h = history(wc);
    return {
      id: current, url: String(wc.getURL() || ''), title: String(wc.getTitle() || ''),
      loading: !!wc.isLoading(), canGoBack: h.back, canGoForward: h.forward,
      failed: entry.failed || '', stuck: !!entry.stuck, full: full === current
    };
  }
  const push = () => { try { emit('shop', snapshot()); } catch (e) { /* la fenêtre se ferme */ } };

  // 1.1.10 (audit B2) : une page qui n'a pas pu s'ouvrir restait blanche et cachait tout message. La vue est alors masquée : Omni explique au milieu.
  function setFailed(entry, reason) {
    entry.failed = reason;
    try { if (typeof entry.view.setVisible === 'function') entry.view.setVisible(!reason); } catch (e) { /* sans gravité */ }
  }

  // 1.3.12 (audit B1) : avant, une page impossible à ouvrir était rechargée toutes les 1,5 s sans fin (« did-finish-load » arrive aussi pour la page
  // d'erreur de Chromium et remettait le compteur à zéro). « tries » ne repart de zéro que quand une vraie page s'est ouverte.
  const isOnline = () => { try { return typeof d.isOnline !== 'function' || d.isOnline() !== false; } catch (e) { return true; } };
  const retryMs = Array.isArray(d.retryMs) && d.retryMs.length ? d.retryMs : RETRY_MS;
  const checkMs = Number(d.onlineCheckMs) > 0 ? Number(d.onlineCheckMs) : ONLINE_CHECK_MS;
  function planRetry(entry, id) {
    clearTimeout(entry.retryTimer);
    const delay = retryMs[Math.min(entry.tries, retryMs.length - 1)];
    const longest = retryMs[retryMs.length - 1];
    let waited = 0;
    let cut = false;   // le réseau a manqué pendant l'attente
    const arm = () => {
      const step = Math.max(1, Math.min(checkMs, (cut ? longest : delay) - waited));
      entry.retryTimer = setTimeout(() => {
        entry.retryTimer = null;
        if (views.get(id) !== entry || !entry.failed || !isAlive(entry.view.webContents)) return;
        waited += step;
        const on = isOnline();
        if (on && cut) { retry(entry, 0); return; }   // Internet est revenu
        if (!on) cut = true;
        if (waited >= (on ? delay : longest)) { retry(entry, entry.tries + 1); return; }
        arm();
      }, step);
      if (entry.retryTimer && typeof entry.retryTimer.unref === 'function') entry.retryTimer.unref();
    };
    arm();
  }
  function retry(entry, tries) {
    clearTimeout(entry.retryTimer);
    entry.retryTimer = null;
    entry.tries = tries;
    try { entry.view.webContents.reload(); } catch (e) { /* page fermée entre-temps */ }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // Attend la promesse au plus ms millisecondes ; rend fallback si elle est trop longue (le minuteur est toujours arrêté).
  const withTimeout = (promise, ms, fallback) => new Promise(resolve => {
    const t = setTimeout(() => resolve(fallback), ms);
    Promise.resolve(promise).then(v => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
  const isAlive = wc => !!wc && !(typeof wc.isDestroyed === 'function' && wc.isDestroyed());
  const onDiscordSite = wc => { try { const h = new URL(String(wc.getURL())).hostname; return h === 'discord.com' || h.endsWith('.discord.com'); } catch (e) { return false; } };

  // La connexion est-elle dans le stockage de la page ? vrai / faux / inconnu (null) : jamais la valeur.
  async function probeToken(wc) {
    try {
      if (!isAlive(wc) || typeof wc.executeJavaScript !== 'function' || !onDiscordSite(wc)) return null;
      const t = await withTimeout(wc.executeJavaScript(TOKEN_PRESENT_JS, true), 1000, null);
      return t === true || t === false ? t : null;
    } catch (e) { return null; }
  }
  const tokenWords = t => (t === true ? 'est dans le stockage de la page (oui)' : t === false ? 'n\'est PAS dans le stockage de la page (non)' : 'n\'a pas pu être vérifiée');

  // Enregistre la session de Discord. opts.unload : ferme d'abord la page POUR DE VRAI (navigation vers une page vide : Discord reçoit alors un vrai
  // « beforeunload » et remet sa connexion dans son stockage), à ne faire qu'avant de quitter ou de refaire la page. Sans cela, on ne fait que
  // vérifier (oui / non) et écrire sur le disque. Rend true si la page était bien sur le site de Discord.
  async function saveLogin(entry, opts) {
    const o = opts || {};
    let wc = null;
    let onSite = false;
    try {
      wc = entry && entry.view && entry.view.webContents;
      if (isAlive(wc) && onDiscordSite(wc) && !entry.failed) {   // 1.3.12 (audit B2) : jamais sur la page d'erreur de Chromium
        onSite = true;
        const tok = await probeToken(wc);
        if (o.unload || tok !== entry.tokenNote) {
          entry.tokenNote = tok;
          log('Discord : la connexion ' + tokenWords(tok) + (o.unload ? ' (avant de fermer la page)' : '') + '.');
        }
        if (o.unload && typeof wc.loadURL === 'function') {
          await withTimeout(wc.loadURL('about:blank'), Number(d.unloadWaitMs) >= 0 ? Number(d.unloadWaitMs) : UNLOAD_WAIT_MS, null);
          await sleep(Math.max(0, Number(d.saveLoginSettleMs) >= 0 ? Number(d.saveLoginSettleMs) : SAVE_LOGIN_SETTLE_MS));
        }
      }
    } catch (e) { /* page fermée entre-temps : sans gravité */ }
    if (entry) await flushSession(entry.ses);
    return onSite;
  }

  // Journal : ce que la session de Discord a sur le disque (nombres seulement, aucune valeur) ; voir core/storagediag.js.
  function noteStorage(when, ses) {
    Promise.resolve(storageDiag.summarize(ses, { fs: d.fs })).then(t => log('Discord : session sur le disque ' + when + ' — ' + t + '.')).catch(() => {});
  }

  // 1.0 : langue des sites (en-tête « Accept-Language ») = celle d'Omni.
  const siteLang = () => (typeof d.getLang === 'function' ? (d.getLang() && d.getLang() !== 'fr' ? 'en' : 'fr') : '');   // sans réglage de langue : adresses d'origine, comme avant
  const acceptLanguages = () => (siteLang() === 'en' ? 'en-US,en' : 'fr-FR,fr,en');
  // Changement de langue : en-tête remis à jour, et chaque boutique reprendra sa page d'accueil dans la nouvelle langue à sa prochaine ouverture.
  function setLang() {
    for (const [id, entry] of views) {
      try { const ses = d.session.fromPartition(shops.partitionOf(id)); ses.setUserAgent(ses.getUserAgent(), acceptLanguages()); } catch (e) { /* sans gravité */ }
      if (id !== current) entry.loaded = false;
    }
  }

  const configuredSessions = new WeakSet();   // une page sociale partage la session de la boutique du même launcher : réglée une seule fois

  function create(id) {
    const partition = shops.partitionOf(id);
    const ses = d.session.fromPartition(partition);
    const shop = shops.findShop(id) || {};
    if (!configuredSessions.has(ses)) {
      configuredSessions.add(ses);
      // Aucune permission, sauf (pour Discord seulement) le micro, et seulement pour une page https du site de cette boutique.
      const allowMic = Array.isArray(shop.permissions) && shop.permissions.includes('microphone');
      // 1.3.2 (demandé) : le plein écran (vidéo, partage d'écran) est accordé à toute page https, comme dans un navigateur : il ne donne accès à rien.
      // Avant, il était refusé avec le reste, et le bouton « plein écran » des pages ne faisait rien.
      const allow = (perm, url, types) => (perm === 'fullscreen' ? isHttps(url) : shop.id === 'discord' ? (allowMic ? discordAllowed(discordPrefs(), shop, perm, url, types) : false) : socialAllowed(shop, perm, url, types));
      ses.setPermissionRequestHandler((_wc, perm, cb, details) => cb(allow(perm, details && details.requestingUrl, details && details.mediaTypes)));
      if (ses.setPermissionCheckHandler) ses.setPermissionCheckHandler((_wc, perm, origin, details) => allow(perm, (details && details.requestingUrl) || origin, details && details.mediaType ? [details.mediaType] : null));
      // Partage d'écran : seulement pour une boutique qui le demande dans sa définition (Discord) ; la page ne choisit jamais la source elle-même.
      if (Array.isArray(shop.permissions) && shop.permissions.includes('screen') && typeof ses.setDisplayMediaRequestHandler === 'function') {
        try { ses.setDisplayMediaRequestHandler((request, callback) => onDisplayRequest(shop, request, callback), { useSystemPicker: false }); } catch (e) { log('Discord : partage d\'écran non branché (' + clipName(e && e.message || e) + ').'); }
      }
      ses.on('will-download', e => { e.preventDefault(); log('Boutique ' + id + ' : un téléchargement a été refusé.'); });
      try { ses.setUserAgent(browserAgent(ses.getUserAgent()), acceptLanguages()); } catch (e) { /* agent par défaut */ }
    }
    const prefsWeb = { partition, contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false };
    // Discord seulement : petit script de démarrage (taille de fenêtre vue par la page, mesures du partage d'écran) : voir discord-preload.js.
    // Il n'ouvre aucun accès à l'application : il ne fait qu'exécuter du code dans la page.
    if (id === 'discord' && d.discordPreload) prefsWeb.preload = d.discordPreload;
    else if (MSG_PAGES.includes(id) && d.socialPreload) prefsWeb.preload = d.socialPreload;   // 1.1.3 : messages reçus
    if (keepsAlive(id)) prefsWeb.backgroundThrottling = false;   // 0.39 : Element aussi (appels et notifications gardés vivants)
    if (id === 'soc-steam') prefsWeb.backgroundThrottling = false;   // 1.1.3 : les messages du chat Steam arrivent aussi en arrière-plan   // 0.39 : Element aussi (appels et notifications gardés vivants)
    const view = new d.WebContentsView({ webPreferences: prefsWeb });
    const wc = view.webContents;
    if (typeof d.onCtrlR === 'function' && typeof d.isCtrlR === 'function') wc.on('before-input-event', (e, input) => { if (d.isCtrlR(input)) { e.preventDefault(); d.onCtrlR(); } });   // 1.0 : Ctrl + R = « Redémarrer Omni ? », même dans une boutique
    wc.on('enter-html-full-screen', () => enterFull(id));
    wc.on('leave-html-full-screen', () => leaveFull(id));
    // Bloqueur de publicités et de traqueurs (jamais pour Discord, dont les appels doivent rester intacts) : seulement les requêtes de CETTE vue.
    // Instant Gaming : chaque page ouverte ici porte le lien partenaire (« igr=… » à la fin de l'adresse). Une page qui nous renverrait
    // aussitôt vers la même adresse sans le lien ne provoque jamais de boucle : on ne réécrit pas deux fois la même adresse en 5 secondes.
    let rewrite = null;
    if (id === 'instant') {
      const recent = new Map();
      rewrite = (url) => {
        const to = shops.withAffiliate(url);
        if (to === url) return null;
        const now = Date.now();
        const last = recent.get(url);
        if (last && now - last < 5000) return null;
        if (recent.size > 50) recent.clear();
        recent.set(url, now);
        return to;
      };
    }
    // (pas de bloqueur sur une page sociale : elle partage la session d'une boutique, et une session n'accepte qu'un seul bloqueur)
    if (id !== 'discord' && !shop.social && (typeof d.adblockEnabled === 'function' || rewrite)) {
      try {
        const ownHosts = shops.HOSTS.slice();
        adblock.attach(ses, { enabled: d.adblockEnabled || (() => false), isTarget: wcId => wcId === wc.id, ownHosts, onBlock: d.onAdBlocked, rewrite });
        if (typeof d.adblockEnabled === 'function') wc.on('did-finish-load', () => { adblock.hideSlots(wc, d.adblockEnabled); });
      } catch (e) { log('Boutique ' + id + ' : bloqueur non branché (' + (e && e.message ? e.message : e) + ').'); }
    }
    if (id === 'element') {
      wc.on('dom-ready', () => {
        try { if (typeof wc.executeJavaScript === 'function') Promise.resolve(wc.executeJavaScript(MIC_WATCH_JS, true)).catch(() => {}); } catch (e) { /* page pas prête */ }
      });
    }
    if (id === 'discord') {
      // micro, son et zoom sont rétablis à chaque chargement de la page (Chromium remet le zoom et le micro à zéro à chaque rechargement)
      for (const ev of ['dom-ready', 'did-finish-load']) wc.on(ev, () => applyDiscord());
      // Secours de la correction de taille (le script de démarrage fait déjà la même chose, avant la page).
      wc.on('dom-ready', () => {
        try { if (onDiscordSite(wc) && typeof wc.executeJavaScript === 'function') Promise.resolve(wc.executeJavaScript(PAGE_SIZE_FIX_JS, true)).catch(() => {}); } catch (e) { /* page pas prête */ }
      });
      // Mesures écrites par la page (écart de taille, partage d'écran) : notées dans le journal, 36 lignes au plus par ouverture d'Omni.
      let diagCount = 0;
      let pageLogCount = 0;
      const pageSeen = new Set();
      wc.on('console-message', (ev, level, message) => {
        const text = ev && typeof ev.message === 'string' ? ev.message : message;   // Electron récent : un seul objet ; ancien : (niveau, message)
        const lvl = ev && typeof ev.message === 'string' ? ev.level : level;
        const info = describeDiag(text);
        if (info) {
          if (diagCount >= 60) return;
          diagCount++;
          log(info.text);
          screenNote(info, wc);
          return;
        }
        // Ce que la page dit elle-même de la voix et du partage : 40 lignes différentes au plus par ouverture d'Omni.
        if (pageLogCount >= 40) return;
        const line = describePageLog(text, lvl);
        if (!line || pageSeen.has(line)) return;
        pageSeen.add(line);
        pageLogCount++;
        log(line);
      });
    }
    // Une nouvelle fenêtre demandée par la page s'ouvre dans la même vue (https seulement).
    // 1.1.1 : sauf un vrai pop-up (window.open avec une taille : disposition « new-window ») d'une boutique : il s'ouvre dans une VRAIE petite fenêtre, https seulement,
    // avec la même session et sans aucun accès à l'application. Les pages de paiement (validation dans l'appli du téléphone, 3-D Secure, PayPal…) parlent à la page qui les
    // a ouvertes (window.opener) puis se ferment seules : chargées à la place de la boutique, elles ne pouvaient jamais lui dire « payé », d'où l'absence de confirmation d'achat.
    // Dans une boutique, les liens ordinaires (« nouvel onglet ») continuent de s'ouvrir dans la même vue ; Discord, Element et le chat Steam les envoient au navigateur (1.3.1).
    const kids = new Set();
    const closeKids = () => { for (const k of Array.from(kids)) { try { if (typeof k.isDestroyed !== 'function' || !k.isDestroyed()) k.close(); } catch (e) { /* déjà fermée */ } } kids.clear(); };
    let lastJoin = -1e9;
    // Lien « Jouer » du chat Steam : ouvert avec Steam, seulement depuis la page du chat (steamcommunity.com), une fois toutes les trois secondes au plus.
    const chatLink = (url) => {
      if (id !== 'soc-steam' || !isSteamInvite(url) || typeof wc.getURL !== 'function' || !sameSite(shop, wc.getURL())) return false;
      if (now() - lastJoin < 3000) return true;
      lastJoin = now();
      log('Chat Steam : invitation à jouer ouverte avec Steam.');
      Promise.resolve().then(() => d.openExternal(url)).catch(() => log('Chat Steam : Steam n\'a pas pu être ouvert.'));
      return true;
    };
    // 1.3.1 : dans le chat Steam, les pages de Steam restent dans la vue ; « linkfilter » est la page d'avertissement de Steam avant un autre site.
    const staysInChat = (url) => id === 'soc-steam' && sameSite(shop, url) && !/^\/linkfilter(\/|$)/i.test(new URL(url).pathname);
    let lastWeb = -1e9;
    const openOutside = (href) => {
      if (now() - lastWeb < 1000) return;   // une page ne peut pas ouvrir des onglets en rafale
      lastWeb = now();
      log('Page ' + id + ' : lien ouvert dans le navigateur.');   // jamais l'adresse : elle peut contenir un code
      Promise.resolve().then(() => d.openWebLink(href)).catch(() => log('Page ' + id + ' : le navigateur n\'a pas pu être ouvert.'));
    };
    wc.setWindowOpenHandler(({ url, disposition }) => {
      const href = CHAT_PAGES.includes(id) && typeof d.openWebLink === 'function' && !staysInChat(url) ? webLink(url) : '';
      if (href) { openOutside(href); return { action: 'deny' }; }
      if (!isHttps(url)) { chatLink(url); return { action: 'deny' }; }
      if (disposition === 'new-window' && !keepsAlive(id) && kids.size < 3) {
        const win = d.getWindow();
        return { action: 'allow', overrideBrowserWindowOptions: { parent: win || undefined, width: 520, height: 720, autoHideMenuBar: true, title: 'Omni', webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } } };
      }
      Promise.resolve(wc.loadURL(url)).catch(() => {});
      return { action: 'deny' };
    });
    wc.on('did-create-window', (child, details) => {
      const cwc = child && child.webContents;
      if (!cwc) return;
      kids.add(child);
      showSite(child, 'Omni', details && details.url);   // 1.1.10 (audit S3) : on voit sur quel site on tape
      try { if (typeof child.removeMenu === 'function') child.removeMenu(); } catch (e) { /* sans gravité */ }
      const cguard = (e, url) => { if (!isHttps(url)) { e.preventDefault(); log('Boutique ' + id + ' : navigation refusée dans la fenêtre de paiement (pas en https).'); } };
      cwc.on('will-navigate', cguard);
      cwc.on('will-redirect', cguard);
      cwc.setWindowOpenHandler(({ url }) => { if (isHttps(url)) { Promise.resolve(cwc.loadURL(url)).catch(() => {}); } return { action: 'deny' }; });
      child.on('closed', () => { kids.delete(child); });
      log('Boutique ' + id + ' : une fenêtre de paiement ou de connexion s\'est ouverte.');
    });
    const guard = (e, url) => { if (!isHttps(url)) { e.preventDefault(); if (!chatLink(url)) log('Boutique ' + id + ' : navigation refusée (pas en https).'); } };
    wc.on('will-navigate', guard);
    wc.on('will-redirect', guard);
    wc.on('will-frame-navigate', (e) => { if (e && e.isMainFrame === false && /^steam:/i.test(String(e.url))) { e.preventDefault(); chatLink(e.url); } });   // lien ouvert depuis un cadre de la page
    for (const ev of ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated']) {
      wc.on(ev, () => { if (current === id) push(); });
    }
    // Vérification anti-robot (Cloudflare…) : ce qui coince est noté dans le journal (hôtes et motifs seulement, jamais d'adresse complète ni de jeton),
    // au plus 12 lignes par boutique, pour qu'un blocage puisse être compris d'après le journal.
    let diagLines = 0;
    const diag = (text) => { if (diagLines >= 12) return; diagLines++; log('Boutique ' + id + ' : ' + text); };
    const hostOf = (u) => { try { return new URL(String(u)).hostname; } catch (e) { return '?'; } };
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (isMain || code === -3) return;
      diag('un cadre de la page n\'a pas chargé (' + hostOf(url) + ', ' + (desc || code) + ').');
    });
    wc.on('console-message', (ev, lvl, msg) => {
      // Electron récent : un seul objet { level: 'warning', message } ; ancien : (niveau 0 à 3, message)
      const modern = ev && typeof ev.message === 'string';
      const rawLevel = modern ? ev.level : lvl;
      const level = typeof rawLevel === 'string' ? ({ debug: 0, info: 1, warning: 2, error: 3 }[rawLevel] ?? 1) : Number(rawLevel);
      if (level < 2) return;   // avertissements et erreurs seulement
      const text = String(modern ? ev.message : (msg == null ? '' : msg));
      if (!/cloudflare|turnstile|challenge|captcha/i.test(text)) return;
      diag('message de la vérification : ' + text.replace(/[A-Za-z0-9_\-.]{24,}/g, '…').replace(/\s+/g, ' ').slice(0, 140));
    });
    // 1.2.16 : la page sait si elle est à l'écran (voir tellScreen) ; redit à chaque nouveau document.
    if (MSG_PAGES.includes(id)) for (const ev of ['dom-ready', 'did-finish-load']) wc.on(ev, () => tellScreen(id, true));
    // 1.1.3 (demandé) : message reçu -> pop-up d'Omni. Seulement depuis le site de la page, une fois par seconde au plus ; rien dans le journal.
    if (MSG_PAGES.includes(id) && typeof d.onMessage === 'function') {
      let lastMessage = -1e9;
      // 1.2.13 : le compteur du titre sert de secours quand la page n'a pas envoyé de notification.
      const settle = Number(d.titleSettleMs) >= 0 ? Number(d.titleSettleMs) : TITLE_SETTLE_MS;
      let readyAt = now() + settle;
      let count = 0;
      let told = 0;
      let toldAt = -1e9;
      let titleTimer = null;
      wc.on('did-finish-load', () => { readyAt = now() + settle; });
      wc.on('page-title-updated', (ev, title) => {
        const n = titleCount(typeof title === 'string' ? title : ev && ev.title);
        const more = n > count;
        count = n;
        if (!more) return;
        if (now() < readyAt) { told = n; toldAt = now(); return; }
        if (n <= told && now() - toldAt < 60000) return;   // le même compte réapparaît (changement de salon) : déjà dit
        clearTimeout(titleTimer);
        titleTimer = setTimeout(() => {
          titleTimer = null;
          told = count; toldAt = now();
          if (!count || now() - lastMessage < 10000) return;   // lu entre-temps, ou la page a déjà prévenu
          let url = '';
          try { url = wc.getURL(); } catch (e) { url = ''; }
          if (!siteAllowed(shop, url)) return;
          lastMessage = now();
          d.onMessage({ id, label: shop.label, title: '', body: '', fromTitle: true, visible: current === id && !parked, covered: !!current && !parked });
        }, Number(d.titleDelayMs) >= 0 ? Number(d.titleDelayMs) : TITLE_DELAY_MS);
        if (titleTimer && typeof titleTimer.unref === 'function') titleTimer.unref();
      });
      wc.on('console-message', (ev, lvl, msg) => {
        const m = parseMessage(ev && typeof ev.message === 'string' ? ev.message : msg);
        if (!m || now() - lastMessage < 1000) return;
        let url = '';
        try { url = wc.getURL(); } catch (e) { url = ''; }
        if (!siteAllowed(shop, url)) return;
        lastMessage = now();
        d.onMessage({ id, label: shop.label, title: m.title, body: m.body, visible: current === id && !parked, covered: !!current && !parked });
      });
    }
    wc.on('did-fail-load', (_e, code, desc, url, isMain) => {
      if (!isMain || code === -3) return;
      const e = views.get(id);
      const reason = desc ? String(desc).replace(/^ERR_/, '').toLowerCase().replace(/_/g, ' ') : 'erreur ' + code;
      if (!e || e.failed !== reason) log('Boutique ' + id + ' : page non chargée (' + desc + ', ' + code + ').');   // une ligne par panne, pas une par essai
      if (!e) return;
      setFailed(e, reason);
      if (TRANSIENT.has(code)) planRetry(e, id);
      if (current === id) push();
    });
    const entry = { view, loaded: false, failed: '', stuck: false, tries: 0, retryTimer: null, ses, hiddenAt: 0, closePopups: closeKids };
    // Connexion gardée d'un démarrage à l'autre : cookies ET stockage de la page (là où Discord garde sa connexion) sont écrits sur le disque peu après
    // chaque chargement / changement de page, au lieu d'attendre l'écriture périodique (une fermeture rapide perdait la connexion).
    let flushTimer = null;
    const flushSoon = () => {
      clearTimeout(flushTimer);
      flushTimer = setTimeout(() => { flushTimer = null; flushSession(ses); }, Math.max(0, Number(d.flushAfterMs) >= 0 ? Number(d.flushAfterMs) : FLUSH_AFTER_MS));
      if (flushTimer && typeof flushTimer.unref === 'function') flushTimer.unref();
    };
    for (const ev of ['did-finish-load', 'did-navigate', 'did-navigate-in-page']) wc.on(ev, flushSoon);
    // Page qui ne répond plus ou dont le processus s'est arrêté : l'état est gardé pour que « Accueil » reconstruise la page à neuf.
    wc.on('unresponsive', () => { entry.stuck = true; log('Boutique ' + id + ' : la page ne répond plus.'); if (current === id) push(); });
    wc.on('responsive', () => { entry.stuck = false; if (current === id) push(); });
    wc.on('render-process-gone', (_e, details) => {
      entry.stuck = true;
      leaveFull(id);
      log('Boutique ' + id + ' : le processus de la page s\'est arrêté (' + (details && details.reason ? details.reason : '?') + ').');
      if (current === id) push();
    });
    // Un refus du site (403, 429, 503 : vérification anti-robot, trop de demandes) est noté dans le journal, sans adresse complète.
    wc.on('did-frame-navigate', (_e, url, code, _text, isMain) => {
      if (!isMain) return;
      if (code === 403 || code === 429 || code === 503) log('Boutique ' + id + ' : le site a répondu HTTP ' + code + ' (' + (isHttps(url) ? new URL(url).hostname : '?') + ') : vérification anti-robot ou trop de demandes.');
    });
    // 1.3.12 (audit B1) : le message reste en place pendant un nouvel essai (avant, il clignotait et la manette perdait « Réessayer »). « did-navigate »
    // n'arrive que pour une vraie page, jamais pour la page d'erreur de Chromium.
    wc.on('did-start-navigation', (_e, _url, _inPlace, isMain) => { if (isMain) { clearTimeout(entry.retryTimer); entry.retryTimer = null; } });
    wc.on('did-navigate', () => {
      if (entry.failed) { setFailed(entry, ''); log('Boutique ' + id + ' : la page s\'est ouverte' + (entry.tries > 1 ? ' après ' + entry.tries + ' essais' : '') + '.'); if (current === id) push(); }
      entry.tries = 0;
    });
    if (id === 'discord') {
      // Journal : 8 s après chaque chargement complet, la page est-elle connectée ou sur l'écran de connexion ? (6 lignes au plus)
      let pageNotes = 0;
      let pageTimer = null;
      wc.on('did-finish-load', () => {
        clearTimeout(pageTimer);
        pageTimer = null;
        if (entry.failed) return;   // 1.3.12 (audit B2) : page d'erreur de Chromium : y chercher la connexion arrêtait le processus de la page
        pageTimer = setTimeout(() => {
          pageTimer = null;
          if (entry.failed || pageNotes >= 6 || (typeof wc.isDestroyed === 'function' && wc.isDestroyed())) return;
          pageNotes++;
          const kind = discordPageKind(wc.getURL());
          log('Discord : ' + Math.round((Number(d.pageNoteDelayMs) >= 0 ? Number(d.pageNoteDelayMs) : DISCORD_NOTE_DELAY_MS) / 1000) + ' s après le chargement, la page est ' + kind + '.');
          // Page connectée : la connexion doit être dans le stockage de la page (c'est ce qui la garde d'un démarrage à l'autre).
          if (/^connectée/.test(kind)) probeToken(wc).then(t => { entry.tokenNote = t; log('Discord : page connectée, la connexion ' + tokenWords(t) + '.'); }).catch(() => {});
        }, Number(d.pageNoteDelayMs) >= 0 ? Number(d.pageNoteDelayMs) : DISCORD_NOTE_DELAY_MS);
        if (pageTimer && typeof pageTimer.unref === 'function') pageTimer.unref();
      });
      noteStorage('au démarrage', ses);
      entry.saver = setInterval(() => { saveLogin(entry); }, Math.max(1, Number(d.saveLoginEveryMs) > 0 ? Number(d.saveLoginEveryMs) : SAVE_LOGIN_EVERY_MS));
      if (entry.saver && typeof entry.saver.unref === 'function') entry.saver.unref();
    }
    views.set(id, entry);
    startSweeper();
    return entry;
  }

  function detach() {
    if (!current) return;
    const win = d.getWindow();
    const entry = views.get(current);
    try { if (win && entry) win.contentView.removeChildView(entry.view); } catch (e) { /* déjà retirée */ }
    if (entry) entry.hiddenAt = now();   // 1.0 : depuis quand la boutique n'est plus à l'écran (voir sweepIdle)
    current = null;
    parked = false;
    screenChanged();
  }

  // 1.0 (audit P2) : ferme les boutiques masquées depuis IDLE_CLOSE_MS (sauf Discord, Element et une page qui joue du son). Appelée chaque minute par un
  // minuteur qui ne retient pas le programme ; renvoie les identifiants fermés (pratique pour les tests).
  async function sweepIdle() {
    const closed = [];
    for (const [id, entry] of Array.from(views.entries())) {
      if (id === current || keepsOpen(id) || !entry.hiddenAt || now() - entry.hiddenAt < idleMs) continue;
      const wc = entry.view.webContents;
      let audible = false;
      try { audible = typeof wc.isCurrentlyAudible === 'function' && !!wc.isCurrentlyAudible(); } catch (e) { audible = false; }
      if (audible) {   // de la musique, une vidéo ou un appel joue : on la laisse tranquille
        if (!entry.audibleNoted) { entry.audibleNoted = true; log('Boutique ' + id + ' : reste ouverte (du son est détecté).'); }
        continue;
      }
      entry.audibleNoted = false;
      if (keepsAlive(id) && typeof wc.executeJavaScript === 'function') {   // un appel silencieux à cet instant : le micro reste ouvert
        let talking = false;
        try { talking = (await withTimeout(wc.executeJavaScript(MIC_CHECK_JS, true), 1000, false)) === true; } catch (e) { talking = false; }
        if (id === current || views.get(id) !== entry || !entry.hiddenAt) continue;   // la page est revenue à l'écran pendant la question
        if (talking) {
          if (!entry.micNoted) { entry.micNoted = true; log('Boutique ' + id + ' : reste ouverte (le micro est utilisé).'); }
          continue;
        }
        entry.micNoted = false;
      }
      views.delete(id);
      if (entry.saver) clearInterval(entry.saver);
      await flushSession(entry.ses);   // la connexion est écrite sur le disque avant la fermeture
      try { if (entry.closePopups) entry.closePopups(); wc.close(); } catch (e) { /* déjà fermée */ }
      log('Boutique ' + id + ' : fermée après ' + Math.round((now() - entry.hiddenAt) / 60000) + ' min hors de l\'écran (mémoire rendue ; la connexion est gardée).');
      closed.push(id);
    }
    if (!views.size && sweeper) { clearInterval(sweeper); sweeper = null; }
    return closed;
  }
  function startSweeper() {
    if (sweeper) return;
    sweeper = setInterval(() => { sweepIdle().catch(() => {}); }, sweepMs);
    if (sweeper && typeof sweeper.unref === 'function') sweeper.unref();
  }

  // 1.2.16 : les pages de discussion savent si elles sont à l'écran (window.__omniEcran, voir discord-preload.js et social-preload.js).
  // Sans cela, Discord croyait qu'on regardait la conversation même en arrière-plan : message marqué « lu », aucune notification, aucun pop-up.
  //  - visible : la page est affichée dans la fenêtre d'Omni, qui n'est ni réduite ni cachée ;
  //  - au premier plan : visible, et la fenêtre d'Omni est celle qu'on utilise.
  function tellScreen(id, force) {
    const entry = MSG_PAGES.includes(id) ? views.get(id) : null;
    if (!entry) return;
    const win = d.getWindow();
    const call = (name, fallback) => { try { return win && typeof win[name] === 'function' ? !!win[name]() : fallback; } catch (e) { return fallback; } };
    const visible = current === id && !!win && !call('isMinimized', false) && call('isVisible', true);
    const front = visible && call('isFocused', true);
    const state = visible + ',' + front;
    if (!force && entry.screen === state) return;
    entry.screen = state;
    try {
      const wc = entry.view.webContents;
      if (typeof wc.executeJavaScript === 'function') Promise.resolve(wc.executeJavaScript('window.__omniEcran && window.__omniEcran(' + state + ')')).catch(() => {});
    } catch (e) { /* page fermée entre-temps */ }
  }
  // Appelée quand la page affichée change, ou quand la fenêtre d'Omni passe devant, derrière, est réduite ou cachée.
  function screenChanged() { for (const id of MSG_PAGES) tellScreen(id); }

  // 1.2.13 (demandé) : une page de discussion réglée sur « Rester ouvert » est chargée en arrière-plan au démarrage, sans être affichée,
  // pour recevoir les messages sans avoir à l'ouvrir d'abord.
  function warm(id) {
    const shop = shops.findShop(id);
    if (!shop || !canStayOpen(id) || !d.getWindow()) return { ok: false };
    if (views.has(id)) return { ok: true };
    const entry = create(id);
    entry.hiddenAt = now();
    entry.loaded = true;
    try { entry.view.setBounds({ x: 0, y: 0, width: 1280, height: 720 }); } catch (e) { /* sans gravité */ }
    load(entry, id, shops.shopUrl(id, '', siteLang()));
    log('Boutique ' + id + ' : ouverte en arrière-plan (« Rester ouvert »).');
    return { ok: true };
  }

  // pageUrl (facultatif) : une page précise de CETTE boutique (la fiche d'un jeu), acceptée seulement si elle est en https sur le site de la boutique.
  function show(id, query, r, pageUrl) {
    const win = d.getWindow();
    if (!win) return { ok: false, message: 'La fenêtre n\'est pas prête.' };
    const shop = shops.findShop(id);
    if (!shop) return { ok: false, message: 'Boutique inconnue.' };
    const entry = views.get(id) || create(id);
    entry.hiddenAt = 0;
    const wasAttached = current === id;
    const wasParked = parked && wasAttached;
    parked = false;
    covered = false;
    if (!wasAttached) {
      exitFull();
      detach();
      win.contentView.addChildView(entry.view);
      current = id;
    }
    setBounds(r);
    // Discord : la page reprend le focus quand elle revient (après la fenêtre de choix du partage d'écran, par exemple).
    if (hasScreen(id) && (!wasAttached || wasParked)) { try { if (typeof entry.view.webContents.focus === 'function') entry.view.webContents.focus(); } catch (e) { /* sans gravité */ } }
    const q = String(query == null ? '' : query).trim();
    const go = pageUrl && shops.pageAllowed(id, pageUrl) ? String(pageUrl) : '';
    if (!entry.loaded || q || go) {
      entry.loaded = true;
      load(entry, id, go || shops.shopUrl(id, q, siteLang()));
    } else if (entry.failed && !wasAttached) retry(entry, 0);   // 1.3.12 : on revient sur une page en échec : nouvel essai tout de suite
    screenChanged();
    push();
    return { ok: true, info: snapshot() };
  }

  // Cette page peut-elle partager l'écran (Discord, Element) ? Alors la fenêtre de choix d'Omni passe par-dessus, et la page est « garée » le temps du choix.
  function hasScreen(id) { const x = id && shops.findShop(id); return !!(x && Array.isArray(x.permissions) && x.permissions.includes('screen')); }

  // Charge une adresse dans la vue.
  function load(entry, id, url) {
    return Promise.resolve(entry.view.webContents.loadURL(url)).catch(e => {
      if (e && (e.code === 'ERR_ABORTED' || e.errno === -3)) return;
      log('Boutique ' + id + ' : ouverture impossible (' + (e && e.message ? e.message : e) + ').');
    });
  }

  function setBounds(r) {
    rect = cleanRect(r);
    if (current && !parked && full !== current) views.get(current).view.setBounds(rect);
    return { ok: true };
  }

  // ---------- 1.3.2 (demandé) : vrai plein écran ----------
  // La page est un cadre posé dans la fenêtre d'Omni. Quand une vidéo ou un partage d'écran demande le plein écran, Electron met la fenêtre en plein
  // écran mais laisse le cadre à sa taille : il faut l'agrandir à toute la fenêtre, puis le remettre à sa place à la sortie (Échap, ou B à la manette).
  let full = '';          // id de la page en plein écran, ou ''
  let fullWin = null;     // fenêtre dont on suit la taille pendant ce temps
  let fullTimer = null;
  function fitFull() {
    const entry = full && full === current && !parked && views.get(full);
    const win = d.getWindow();
    if (!entry || !win || typeof win.getContentBounds !== 'function') return;
    const b = win.getContentBounds();
    entry.view.setBounds({ x: 0, y: 0, width: b.width, height: b.height });
  }
  function enterFull(id) {
    if (current !== id || parked) return;
    stopFull();
    full = id;
    fullWin = d.getWindow();
    if (fullWin && typeof fullWin.on === 'function') fullWin.on('resize', fitFull);
    fitFull();
    fullTimer = setTimeout(fitFull, 350);   // la fenêtre finit parfois de s'agrandir après la page
    if (fullTimer && typeof fullTimer.unref === 'function') fullTimer.unref();
    push();
  }
  function stopFull() {
    full = '';
    if (fullTimer) { clearTimeout(fullTimer); fullTimer = null; }
    if (fullWin && typeof fullWin.removeListener === 'function') fullWin.removeListener('resize', fitFull);
    fullWin = null;
  }
  function leaveFull(id) {
    if (full !== id) return;
    stopFull();
    const entry = views.get(id);
    if (entry && current === id && !parked) entry.view.setBounds(rect);
    push();
  }
  // Sortir du plein écran depuis Omni (B à la manette, changement de page, menu par-dessus).
  function exitFull() {
    const id = full;
    const entry = id && views.get(id);
    if (!entry) { stopFull(); return { ok: false }; }
    try { Promise.resolve(entry.view.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()', true)).catch(() => {}); } catch (e) { /* page fermée */ }
    leaveFull(id);
    return { ok: true };
  }

  // Pendant le choix du partage d'écran, la fenêtre de choix d'Omni passe par-dessus la vue de Discord. Avant, la vue était RETIRÉE de la fenêtre :
  // pour Chromium la page devenait « cachée » pendant que sa demande de partage attendait (un navigateur ordinaire ne cache jamais la page à ce
  // moment-là). Maintenant la vue reste dans la fenêtre, simplement poussée hors de l'écran (« garée »), et revient au même endroit après le choix.
  function park(entry) {
    exitFull();
    parked = true;
    try { entry.view.setBounds({ x: -30000, y: 0, width: Math.max(rect.width, 300), height: Math.max(rect.height, 300) }); } catch (e) { /* sans gravité */ }
    // le clavier doit aller à la fenêtre de choix, pas à la page de Discord
    try { const win = d.getWindow(); if (win && win.webContents && typeof win.webContents.focus === 'function') win.webContents.focus(); } catch (e) { /* sans gravité */ }
  }
  // 1.2.14 (demandé) : un menu d'Omni (« Réglages ») doit passer par-dessus la page, qui est une fenêtre native posée au-dessus de l'interface.
  // Pendant que le menu est ouvert, la page est « garée » hors de l'écran (elle reste active : un appel continue) et son image prend sa place.
  // L'image reste en mémoire, pour cet affichage seulement : rien n'est écrit sur le disque, rien n'est lu dedans.
  async function picture() {
    const entry = current && views.get(current);
    // page en échec : sa vue est déjà masquée et Omni explique au milieu (le menu s'ouvre par-dessus sans rien changer)
    if (!entry || parked || entry.failed) return { ok: false, image: '' };
    let image = '';
    try {
      const shot = await withTimeout(entry.view.webContents.capturePage(), pictureMs, null);
      if (shot && !shot.isEmpty()) image = shot.toDataURL();
    } catch (e) { /* page pas prête : le menu s'ouvre sur un fond uni */ }
    return { ok: true, image };
  }
  function cover(on) {
    const entry = current && views.get(current);
    if (on) {
      if (!entry || parked) return { ok: false };
      park(entry);
      covered = true;
      return { ok: true };
    }
    if (!covered) return { ok: true };
    covered = false;
    if (!entry || (pick && !pick.chosen)) return { ok: true };   // la fenêtre de partage d'écran garde la page garée
    parked = false;
    entry.view.setBounds(rect);
    return { ok: true };
  }

  function hide() {
    exitFull();
    const entry = current && views.get(current);
    covered = false;
    if (entry && hasScreen(current) && pick && !pick.chosen) { park(entry); return { ok: true, parked: true }; }
    parked = false;
    detach();
    return { ok: true };
  }

  async function nav(action) {
    if (!NAV_ACTIONS.includes(action)) return { ok: false, message: 'Action inconnue.' };
    if (!current) return { ok: false, message: 'Aucune boutique n\'est affichée.' };
    const wc = views.get(current).view.webContents;
    if (action === 'back') { if (history(wc).back) (wc.navigationHistory ? wc.navigationHistory.goBack() : wc.goBack()); }
    else if (action === 'forward') { if (history(wc).forward) (wc.navigationHistory ? wc.navigationHistory.goForward() : wc.goForward()); }
    else if (action === 'reload') {
      const entry = views.get(current);
      const url = String(wc.getURL() || '');
      entry.tries = 0;   // essai demandé : l'attente entre deux essais repart du début
      // Page vide ou jamais arrivée : « actualiser » repart de l'accueil ; deuxième essai de suite sur une page en échec : sans le cache.
      if (!url || url === 'about:blank') load(entry, current, shops.shopUrl(current, '', siteLang()));
      else if (entry.failed && typeof wc.reloadIgnoringCache === 'function') wc.reloadIgnoringCache();
      else wc.reload();
    }
    else if (action === 'stop') wc.stop();
    else if (action === 'home') {
      // Toujours possible de repartir de l'accueil de la boutique (la connexion est gardée). Si la page ne répond plus ou si son processus
      // s'est arrêté, la vue est reconstruite à neuf (même session, donc même connexion).
      const entry = views.get(current);
      if (entry.stuck) return rebuild(current);
      entry.tries = 0;
      load(entry, current, shops.shopUrl(current, '', siteLang()));
    }
    else if (action === 'browser') {
      // La page en cours si elle est sur un site de boutique connu, sinon l'accueil de la boutique.
      let url = String(wc.getURL() || '');
      let ok = false;
      try { ok = isHttps(url) && shops.HOSTS.includes(new URL(url).hostname); } catch (e) { ok = false; }
      if (!ok) url = shops.shopUrl(current, '', siteLang());
      try { await d.openExternal(url); } catch (e) { return { ok: false, message: 'Je n\'ai pas pu ouvrir le navigateur : ' + (e && e.message ? e.message : e) }; }
    }
    push();
    return { ok: true };
  }

  // Remplace la vue d'une boutique par une neuve (même session de connexion) et affiche l'accueil.
  async function rebuild(id) {
    const win = d.getWindow();
    const old = views.get(id);
    if (!win || !old) return { ok: false, message: 'La fenêtre n\'est pas prête.' };
    const r = rect;
    exitFull();
    detach();
    try { win.contentView.removeChildView(old.view); } catch (e) { /* déjà retirée */ }
    if (old.saver) clearInterval(old.saver);
    views.delete(id);
    // Discord : l'ancienne page est fermée pour de vrai (elle remet sa connexion dans le stockage) AVANT que la nouvelle ne s'ouvre : la nouvelle
    // partage la même session et lirait sinon un stockage encore vide.
    if (id === 'discord') { try { await saveLogin(old, { unload: true }); } catch (e) { /* sans gravité */ } }
    try { if (old.closePopups) old.closePopups(); old.view.webContents.close(); } catch (e) { /* déjà fermée */ }
    log('Boutique ' + id + ' : page reconstruite.');
    return show(id, '', r, '');
  }

  // Applique les réglages Discord à la page (sans la recharger) : son coupé ou non, zoom, micro en sourdine ou non.
  function applyDiscord() {
    const entry = views.get('discord');
    if (!entry) return false;
    const wc = entry.view.webContents;
    const p = discordPrefs();
    try { if (typeof wc.setAudioMuted === 'function') wc.setAudioMuted(!p.audio); } catch (e) { /* sans gravité */ }
    try { if (typeof wc.setZoomFactor === 'function') wc.setZoomFactor(p.zoom); } catch (e) { /* sans gravité */ }
    try { if (typeof wc.executeJavaScript === 'function') Promise.resolve(wc.executeJavaScript(discordCore.micScript(p.mic))).catch(() => {}); } catch (e) { /* page pas prête */ }
    return true;
  }

  // patch : { mic?, audio?, screen?, zoom?, zoomStep? (+1, -1, ou 0 pour revenir à 100 %) }. Renvoie les réglages en vigueur.
  function setDiscord(patch) {
    const cur = discordPrefs();
    const o = patch && typeof patch === 'object' ? patch : {};
    const next = Object.assign({}, cur);
    if (typeof o.mic === 'boolean') next.mic = o.mic;
    if (typeof o.audio === 'boolean') next.audio = o.audio;
    if (typeof o.screen === 'boolean') next.screen = o.screen;
    if (o.zoom != null) next.zoom = discordCore.cleanZoom(o.zoom);
    if (o.zoomStep != null) next.zoom = discordCore.stepZoom(cur.zoom, Math.sign(Number(o.zoomStep)) || 0);
    discordNow = discordCore.cleanPrefs(next);
    if (!discordNow.screen) endPick('annulé (interrupteur coupé)');
    applyDiscord();
    return Object.assign({}, discordNow);
  }

  // Écrit sur le disque les cookies et le stockage de chaque boutique ouverte (appelé avant de quitter).
  async function flushAll() {
    const out = [];
    for (const [id, entry] of views.entries()) {
      if (id === 'discord') out.push(saveLogin(entry, { unload: true }).then(done => { log('Discord : ' + (done ? 'la page a été fermée proprement (elle remet sa connexion dans son stockage)' : 'rien à fermer (page non ouverte sur Discord)') + ' avant la fermeture.'); }));
      else out.push(flushSession(entry.ses));
    }
    await Promise.all(out);
    const dis = views.get('discord');
    if (dis) { await sleep(150); try { log('Discord : session sur le disque avant la fermeture — ' + await storageDiag.summarize(dis.ses, { fs: d.fs }) + '.'); } catch (e) { /* sans gravité */ } }
  }

  function destroy() {
    endPick('annulé (fermeture)');
    stopFull();
    if (sweeper) { clearInterval(sweeper); sweeper = null; }
    detach();
    for (const entry of views.values()) {
      if (entry.saver) clearInterval(entry.saver);
      try { if (entry.closePopups) entry.closePopups(); entry.view.webContents.close(); } catch (e) { /* déjà fermée */ }
    }
    views.clear();
  }

  // ---------- 1.1.3 (demandé) : curseur à la manette dans la page affichée (mode console) ----------
  // La page web est par-dessus l'interface d'Omni : le curseur est donc dessiné DANS la page (un rond sans effet sur les clics), et les
  // clics / le défilement sont envoyés à la vue comme ceux d'une vraie souris. Rien n'est lu dans la page.
  let ptr = null;   // { id, x, y } en points de la vue
  const FIELD_JS = '(function(){var a=document.activeElement;while(a&&a.shadowRoot&&a.shadowRoot.activeElement)a=a.shadowRoot.activeElement;if(!a||a.readOnly||a.disabled)return null;'
    + 'var t=(a.tagName||"").toUpperCase(),k=String((a.getAttribute&&a.getAttribute("type"))||"text").toLowerCase();'
    + 'if(!(a.isContentEditable||t==="TEXTAREA"||(t==="INPUT"&&/^(text|search|email|url|tel|number|password)$/.test(k))))return null;return {editable:true,secret:t==="INPUT"&&k==="password"}})()';

  function pointerDraw(wc, on) {
    const z = typeof wc.getZoomFactor === 'function' ? (wc.getZoomFactor() || 1) : 1;
    const x = ptr ? ptr.x / z : 0, y = ptr ? ptr.y / z : 0;
    const js = on
      ? '(function(){var d=document,r=d.documentElement,e=d.getElementById("__omniPtr");if(!e){e=d.createElement("div");e.id="__omniPtr";var s=e.style;s.position="fixed";s.left="0";s.top="0";s.width="30px";s.height="30px";s.margin="-15px 0 0 -15px";s.borderRadius="50%";s.border="3px solid #7dd3fc";s.background="rgba(125,211,252,.25)";s.boxShadow="0 0 0 2px rgba(0,0,0,.6),0 4px 14px rgba(0,0,0,.45)";s.zIndex="2147483647";s.pointerEvents="none";s.boxSizing="border-box";r.appendChild(e);}var f=d.fullscreenElement;if(f!==(e.__f||null)){e.__f=f;if(e.showPopover){if(e.matches(":popover-open"))e.hidePopover();if(f){e.popover="manual";e.style.inset="0 auto auto 0";e.style.padding="0";e.style.overflow="visible";e.showPopover();}else{e.removeAttribute("popover");}}}e.style.transform="translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)";})()'
      : '(function(){var e=document.getElementById("__omniPtr");if(e)e.remove();})()';
    try { Promise.resolve(wc.executeJavaScript(js, true)).catch(() => {}); } catch (e) { /* page en cours de chargement */ }
  }
  function pointer(action, a, b) {
    const entry = current && views.get(current);
    const wc = entry && !parked && entry.view.webContents;
    if (action === 'hide') {
      const old = ptr && views.get(ptr.id);
      ptr = null;
      if (old) pointerDraw(old.view.webContents, false);
      return { ok: true };
    }
    if (!wc) return { ok: false };
    const box = entry.view.getBounds();
    const clamp = (v, max) => Math.max(1, Math.min(Math.max(1, max - 2), v));
    if (!ptr || ptr.id !== current) ptr = { id: current, x: Math.round(box.width / 2), y: Math.round(box.height / 2) };
    const num = v => Math.max(-2000, Math.min(2000, Number(v) || 0));
    const at = () => ({ x: Math.round(ptr.x), y: Math.round(ptr.y) });
    if (action === 'show' || action === 'move') {
      ptr.x = clamp(ptr.x + num(a), box.width);
      ptr.y = clamp(ptr.y + num(b), box.height);
      pointerDraw(wc, true);
      wc.sendInputEvent(Object.assign({ type: 'mouseMove' }, at()));
    } else if (action === 'click') {
      pointerDraw(wc, true);
      try { wc.focus(); } catch (e) { /* sans gravité */ }   // un champ de texte cliqué doit recevoir le clavier
      wc.sendInputEvent(Object.assign({ type: 'mouseDown', button: 'left', clickCount: 1 }, at()));
      wc.sendInputEvent(Object.assign({ type: 'mouseUp', button: 'left', clickCount: 1 }, at()));
    } else if (action === 'scroll') {
      wc.sendInputEvent(Object.assign({ type: 'mouseWheel', deltaX: 0, deltaY: -num(a), canScroll: true }, at()));
    } else return { ok: false };
    return { ok: true };
  }

  // ---------- 1.4.12 : clavier à l'écran ----------
  // La page dit seulement si le champ choisi est un champ de texte (et si c'est un mot de passe), jamais ce qu'il contient. Ce qui est tapé part dans la page
  // et n'est ni gardé ni écrit dans le journal.
  async function type(action, value) {
    const entry = current && !parked && views.get(current);
    const wc = entry && entry.view.webContents;
    if (!isAlive(wc)) return { ok: false };
    if (action === 'field') {
      const main = wc.mainFrame;
      const frames = (main && main.framesInSubtree) || (main ? [main] : [wc]);   // un champ de connexion peut être dans un cadre
      for (const frame of frames.slice(0, 40)) {
        let r = null;
        try { r = await withTimeout(Promise.resolve(frame.executeJavaScript(FIELD_JS)).catch(() => null), 700, null); } catch (e) { r = null; }
        if (r && r.editable) return { ok: true, editable: true, secret: !!r.secret };
      }
      return { ok: true, editable: false, secret: false };
    }
    try { wc.focus(); } catch (e) { /* sans gravité */ }
    const key = (keyCode, char) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode });
      if (char) wc.sendInputEvent({ type: 'char', keyCode: char });
      wc.sendInputEvent({ type: 'keyUp', keyCode });
    };
    if (action === 'text') { const t = String(value == null ? '' : value).slice(0, 40); if (t) await wc.insertText(t); }
    else if (action === 'erase') key('Backspace');
    else if (action === 'enter') key('Enter', '\r');
    else return { ok: false };
    return { ok: true };
  }

  return { type, exitFull, pointer, show, warm, screenChanged, setBounds, hide, picture, cover, nav, destroy, flushAll, sweepIdle, snapshot, setLang, setDiscord, resolveScreenPick, discordPrefs: () => Object.assign({}, discordPrefs()), _views: views };
}

module.exports = { chatKeptOpen, titleCount, parseMessage, createShopView, browserAgent, cleanRect, isHttps, sameSite, isSteamInvite, webLink, discordPageKind, describeDiag, describePageLog, PAGE_SIZE_FIX_JS, TOKEN_PRESENT_JS, micAllowed, discordAllowed, socialAllowed, siteAllowed, NAV_ACTIONS };
