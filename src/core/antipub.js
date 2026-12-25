'use strict';
// Omni Gaming 1.3.7 (demandé) : un antipub dans les pages Multimédia, ajouté tout seul.
// Omni télécharge l'extension officielle (AdGuard ou uBlock Origin, toutes deux libres) depuis la page de versions de ses auteurs
// (GitHub) ou depuis le magasin de Mozilla, sans témoin ni identifiant, et la garde sur l'ordinateur.
//   Chrome, Edge, Brave… : Omni la charge à chaque ouverture d'une page, par son tube privé (rien n'est écrit dans ton navigateur).
//   Firefox : le fichier signé par Mozilla est posé dans le profil qu'Omni crée (jamais dans le tien).
// Sans Electron : testé par Node.
const nodefs = require('fs');
const nodePath = require('path');
const crypto = require('crypto');
const { readZip } = require('./zip');

const KINDS = {
  adguard: {
    name: 'AdGuard',
    gecko: { id: 'adguardadblocker@adguard.com', url: 'https://addons.mozilla.org/firefox/downloads/latest/adguard-adblocker/latest.xpi' },
    repo: 'AdguardTeam/AdguardBrowserExtension', chrome: /^chrome-mv3\.zip$/, edge: /^edge-mv3\.zip$/
  },
  ublock: {
    name: 'uBlock Origin',
    gecko: { id: 'uBlock0@raymondhill.net', url: 'https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi' },
    repo: 'uBlockOrigin/uBOL-home', chrome: /^uBOLite_[\d.]+\.chromium\.zip$/, edge: /^uBOLite_[\d.]+\.edge\.zip$/
  }
};
const CHOICES = ['adguard', 'ublock', 'none'];
const HOSTS = /^(api\.github\.com|github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|addons\.mozilla\.org|addons\.cdn\.mozilla\.net)$/;
const CHECK = 7 * 24 * 3600 * 1000;   // une nouvelle version est cherchée une fois par semaine
const MAX_BYTES = 90 * 1024 * 1024;
const PREFS = [['extensions.autoDisableScopes', 0], ['extensions.enabledScopes', 15]];   // Firefox : accepter le fichier posé dans le profil

// ---------- les réglages d'AdGuard (1.3.11, demandé) ----------
// AdGuard arrive avec une partie de ses protections éteinte. Omni allume, une seule fois par profil, les cases utiles de sa page d'accueil :
// pisteurs (filtre 3), réseaux sociaux (filtre 4), publicités de recherche (filtre 10) et, sous Firefox, sites malicieux. La version pour
// Chrome et Edge n'a pas cette dernière : le navigateur s'en charge. Les autres cases (statistiques, « fonctionnalités avancées ») restent
// comme AdGuard les met : éteintes. Ensuite, Omni n'y touche plus : la personne peut tout changer.
//   Chrome, Edge… : une page cachée de l'extension lui envoie les messages de ses propres cases.
//   Firefox : il refuse à un pilote l'accès aux pages des extensions (une protection voulue). Omni coche donc les cases sur la page
//   d'accueil d'AdGuard elle-même, dans un onglet en arrière-plan, puis le referme.
async function switches(ids) {
  const send = (type, data) => chrome.runtime.sendMessage({ handlerName: 'app', type, data });
  let up = false;
  for (let i = 0; i < 60 && !up; i++) {
    try { up = !!(await send('getIsAppInitialized')); } catch (e) { /* l'extension se réveille */ }
    if (!up) await new Promise(r => setTimeout(r, 500));
  }
  if (!up) return 'extension pas prête';
  const on = async () => Object.keys((await send('initializeFrameScript')).enabledFilters).map(Number);
  const before = await on();
  for (const id of ids) if (!before.includes(id)) await send('addAndEnableFilter', { filterId: id });
  const after = await on();
  return ids.every(id => after.includes(id)) ? 'ok' : 'cases refusées';
}
const TUNE_SCRIPT = '(' + switches.toString() + ')([3, 4, 10])';
const TUNE_URL = 'https://link.adtidy.org/forward.html?app=browser_extension&action=thank_you_page&from=background';   // le lien de l'extension elle-même
const BOXES = JSON.stringify(['trackingFilterEnabledCheckbox', 'socialFilterEnabledCheckbox', 'allowAcceptableAds', 'safebrowsingEnabledCheckbox']);
const AT_HOME = '/(^|\\.)adguard\\.(com|info|app)$/.test(location.hostname)';
// Un signe par case : « 1 » allumée (AdGuard pose « checked » d'après ses vrais réglages), « 0 » éteinte, « - » absente. Rien sur une page déjà cochée.
const TUNE_READ = AT_HOME + ' && !globalThis.omniVu ? ' + BOXES + '.map(i => { const e = document.getElementById(i); return e ? (e.hasAttribute("checked") ? "1" : "0") : "-"; }).join("") : ""';
const TUNE_TICK = AT_HOME + ' ? (globalThis.omniVu = true, ' + BOXES + '.forEach(i => { const e = document.getElementById(i); if (e && !e.hasAttribute("checked")) { e.checked = false; e.click(); } }), "ok") : ""';

const variantOf = b => (b.engine === 'gecko' ? 'firefox' : b.id === 'edge' ? 'edge' : 'chrome');
// Un nom venu d'une archive ne sort jamais de son dossier.
const safeName = n => !!n && !/^[\/]|\\|:|\0/.test(n) && !n.split('/').includes('..');

// o : { dir (dossier d'Omni), fetch(url, init), fs, log, now(), onReady(nom) }
function createAdblock(o) {
  const fsp = (o.fs || nodefs).promises;
  const log = o.log || (() => {});
  const now = o.now || Date.now;
  const idleMs = o.idleMs || 45000;
  const jobs = new Map(), failed = new Map();
  const folder = (kind, variant) => nodePath.join(o.dir, kind + '-' + variant);

  async function meta(dir) {
    try {
      const m = JSON.parse(await fsp.readFile(nodePath.join(dir, 'omni.json'), 'utf8'));
      return m && typeof m.version === 'string' ? m : null;
    } catch (e) { return null; }
  }

  // 1.3.12 (audit B10) : la limite porte sur l'attente entre deux morceaux, plus sur le téléchargement entier (3 minutes) : une connexion lente peut finir.
  async function get(url, max, accept) {
    const stop = new AbortController();
    let t = null;
    const wait = () => { clearTimeout(t); t = setTimeout(() => stop.abort(new Error('le serveur ne répond plus')), idleMs); };
    wait();
    try {
      const res = await o.fetch(url, { redirect: 'follow', credentials: 'omit', signal: stop.signal, headers: { accept: accept || '*/*' } });
      if (!res.ok) throw new Error('réponse ' + res.status);
      const last = new URL(res.url || url);
      if (last.protocol !== 'https:' || !HOSTS.test(last.hostname)) throw new Error('adresse refusée');
      const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
      if (!reader) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > max) throw new Error('fichier trop gros');
        return buf;
      }
      const parts = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return Buffer.concat(parts);
        wait();
        size += value.length;
        if (size > max) { stop.abort(); throw new Error('fichier trop gros'); }
        parts.push(Buffer.from(value));
      }
    } finally { clearTimeout(t); }
  }

  async function write(file, data) {
    await fsp.mkdir(nodePath.dirname(file), { recursive: true });
    await fsp.writeFile(file, data);
  }

  // La nouvelle version est préparée à côté, puis mise à la place de l'ancienne : un téléchargement coupé ne casse rien.
  async function swap(tmp, dir) {
    await fsp.rm(dir, { recursive: true, force: true });
    await fsp.rename(tmp, dir);
  }

  async function downloadChromium(kind, variant, have) {
    const k = KINDS[kind];
    const rel = JSON.parse((await get('https://api.github.com/repos/' + k.repo + '/releases/latest', 2 * 1024 * 1024, 'application/vnd.github+json')).toString('utf8'));
    const asset = (rel.assets || []).find(a => k[variant].test(String(a.name)));
    const version = String(rel.tag_name || '');
    if (!asset || !version) throw new Error('version introuvable');
    if (have && have.version === version) return have;
    if (!/^https:\/\/github\.com\//.test(String(asset.browser_download_url))) throw new Error('adresse refusée');
    const zip = await get(asset.browser_download_url, MAX_BYTES);
    const sum = /^sha256:([0-9a-f]{64})$/i.exec(String(asset.digest || ''));
    if (sum && crypto.createHash('sha256').update(zip).digest('hex') !== sum[1].toLowerCase()) throw new Error('fichier abîmé');
    const files = readZip(zip);
    const manifest = files.find(f => f.name === 'manifest.json');
    if (!manifest || JSON.parse(manifest.data.toString('utf8')).manifest_version !== 3 || !files.every(f => safeName(f.name))) throw new Error('archive inattendue');
    const dir = folder(kind, variant), tmp = dir + '.neuf';
    await fsp.rm(tmp, { recursive: true, force: true });
    for (const f of files) await write(nodePath.join(tmp, ...f.name.split('/')), f.data);
    const m = { version, at: now() };
    await write(nodePath.join(tmp, 'omni.json'), JSON.stringify(m));
    await swap(tmp, dir);
    return m;
  }

  async function downloadGecko(kind, have) {
    const k = KINDS[kind].gecko;
    const xpi = await get(k.url, MAX_BYTES);
    const files = readZip(xpi);
    const manifest = files.find(f => f.name === 'manifest.json');
    const m = manifest ? JSON.parse(manifest.data.toString('utf8')) : {};
    const id = ((m.browser_specific_settings || m.applications || {}).gecko || {}).id;
    // Signé par Mozilla (Firefox le vérifie lui-même avant de l'activer) et bien l'extension attendue.
    if (id !== k.id || !files.some(f => /^META-INF\/(mozilla\.rsa|cose\.sig)$/.test(f.name))) throw new Error('fichier inattendu');
    const version = String(m.version || '');
    if (have && have.version === version) return have;
    const dir = folder(kind, 'firefox'), tmp = dir + '.neuf';
    await fsp.rm(tmp, { recursive: true, force: true });
    const info = { version, at: now() };
    await write(nodePath.join(tmp, 'addon.xpi'), xpi);
    await write(nodePath.join(tmp, 'omni.json'), JSON.stringify(info));
    await swap(tmp, dir);
    return info;
  }

  // Télécharge s'il manque, ou cherche une version plus récente une fois par semaine. Ne fait jamais attendre quand une version est déjà là.
  function fetchNew(kind, variant, have) {
    const key = kind + '-' + variant;
    if (jobs.has(key)) return jobs.get(key);
    const job = (async () => {
      try {
        const m = variant === 'firefox' ? await downloadGecko(kind, have) : await downloadChromium(kind, variant, have);
        if (have && m === have) await write(nodePath.join(folder(kind, variant), 'omni.json'), JSON.stringify({ version: have.version, at: now() }));
        failed.delete(key);
        if (!have) { log('Multimédia : antipub ' + KINDS[kind].name + ' téléchargé (' + m.version + ').'); if (o.onReady) o.onReady(KINDS[kind].name); }
      } catch (e) {
        failed.set(key, now());
        log('Multimédia : l\'antipub ' + KINDS[kind].name + ' n\'a pas pu être téléchargé (' + e.message + ').');
      } finally { jobs.delete(key); }
    })();
    jobs.set(key, job);
    return job;
  }

  // 'ready' | 'loading' | 'error' | 'off'
  async function prepare(kind, browser) {
    if (!KINDS[kind]) return 'off';
    const variant = variantOf(browser), key = kind + '-' + variant;
    const have = await meta(folder(kind, variant));
    const recent = failed.has(key) && now() - failed.get(key) < 10 * 60 * 1000;
    if ((!have || now() - (have.at || 0) > CHECK) && !recent) fetchNew(kind, variant, have);
    if (have) return 'ready';
    return jobs.has(key) ? 'loading' : 'error';
  }
  const wait = (kind, browser) => jobs.get(kind + '-' + variantOf(browser)) || Promise.resolve();

  // 1.3.11 : les réglages d'AdGuard ont-ils déjà été allumés dans ce profil ? (petit fichier d'Omni, à côté)
  const notebook = profile => nodePath.join(profile, 'omni-antipub.json');
  async function note(profile) {
    try { return JSON.parse(await fsp.readFile(notebook(profile), 'utf8')) || {}; } catch (e) { return {}; }
  }
  // Ce qu'il faut au pilote pour les allumer, ou null : c'est fait, ou deux essais ont échoué depuis moins d'une semaine.
  async function tuning(kind, browser, profile) {
    if (kind !== 'adguard') return null;
    const n = await note(profile);
    if (n.done || (n.tries >= 2 && now() - (n.at || 0) < CHECK)) return null;
    if (variantOf(browser) === 'firefox') return { url: TUNE_URL, read: TUNE_READ, tick: TUNE_TICK };
    const page = (JSON.parse(await fsp.readFile(nodePath.join(profile, 'omni-antipub', kind, 'manifest.json'), 'utf8')).action || {}).default_popup;
    return typeof page === 'string' && safeName(page) ? { page, script: TUNE_SCRIPT } : null;
  }
  async function tuned(profile, ok) {
    const n = await note(profile);
    await fsp.writeFile(notebook(profile), JSON.stringify(ok ? { done: true, at: now() } : { tries: n.tries >= 2 ? 1 : (n.tries || 0) + 1, at: now() }));
  }
  const isTuned = async profile => !!(await note(profile)).done;

  // Met l'antipub choisi dans le profil du navigateur d'Omni, et retire l'autre. Chromium : renvoie le dossier à charger (ou '').
  // « onlyIfThere » (Firefox) : ne l'ajoute pas maintenant s'il n'y est pas encore.
  async function install(kind, browser, profile, onlyIfThere) {
    const variant = variantOf(browser);
    const have = KINDS[kind] ? await meta(folder(kind, variant)) : null;
    if (variant === 'firefox') {
      for (const other of Object.keys(KINDS)) if (other !== kind) await fsp.rm(nodePath.join(profile, 'extensions', KINDS[other].gecko.id + '.xpi'), { force: true });
      if (!have) return '';
      const dest = nodePath.join(profile, 'extensions', KINDS[kind].gecko.id + '.xpi');
      // Déjà là : on n'y touche plus, Firefox le met à jour lui-même.
      try { await fsp.access(dest); } catch (e) {
        if (onlyIfThere) return '';
        await fsp.rm(notebook(profile), { force: true });   // il arrive neuf : ses réglages sont à refaire
        await write(dest, await fsp.readFile(nodePath.join(folder(kind, variant), 'addon.xpi')));
      }
      return dest;
    }
    const root = nodePath.join(profile, 'omni-antipub');
    for (const other of Object.keys(KINDS)) if (other !== kind) await fsp.rm(nodePath.join(root, other), { recursive: true, force: true });
    if (!have) return '';
    // Le même emplacement d'une version à l'autre : l'extension garde ses réglages. Dans le profil, un navigateur Flatpak peut le lire.
    const dest = nodePath.join(root, kind);
    const there = await meta(dest);
    if (!there) await fsp.rm(notebook(profile), { force: true });
    if (!there || there.version !== have.version) {
      await fsp.rm(dest, { recursive: true, force: true });
      await fsp.mkdir(root, { recursive: true });
      await fsp.cp(folder(kind, variant), dest, { recursive: true });
    }
    return dest;
  }

  return { prepare, install, wait, tuning, tuned, isTuned, busy: () => jobs.size > 0 };
}

module.exports = { createAdblock, KINDS, CHOICES, PREFS, variantOf, safeName, TUNE_SCRIPT, TUNE_URL, TUNE_READ, TUNE_TICK };
