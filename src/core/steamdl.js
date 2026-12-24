'use strict';
// 1.0.2 (test) : Aurelia, le client Steam « sans fenêtre » (celui de Heroic 3.0), télécharge les jeux Steam dans les bibliothèques de Steam.
//
// Ce que fait Omni Gaming avec lui :
//  - connexion (1.1.5, demandé et accepté) : identifiant, mot de passe et code Steam Guard tapés dans Omni. Le mot de passe est donné à Aurelia
//    par une variable d'environnement du seul programme de connexion (jamais sur la ligne de commande), puis oublié : ni enregistré, ni journalisé ;
//  - en second, le QR code (Steam Mobile) ; de secours, une fenêtre noire d'Aurelia où la personne tape elle-même ses identifiants ;
//  - « aurelia install <numéro> --library <dossier> » : le téléchargement ; l'avancement vient de « aurelia install list --json » (octets reçus)
//    et, si possible, des lignes que l'outil écrit ;
//  - jamais d'autre commande qui modifie Steam (la désinstallation et le lancement restent faits par le client Steam : steam://…).
//
// Ce module ne connaît ni la bibliothèque ni l'interface. Le programme, le temps et les fichiers sont injectés : tout est testable sans Internet.
//
// Formats lus (documentés par Aurelia ; non vérifiés sur un vrai téléchargement) :
//  - « account --json » : un objet avec le nom du compte ; sans session : { "error": "not logged in — run `aurelia login` first" } ;
//  - « login --qr --json » : { "event":"qr_challenge","url":"https://s.team/…" }, { "event":"guard_required","type":… }, { "logged_in":true,"account":"…" } ;
//  - « install <id> --dry-run --json » : { "app_id","platform","download_size","disk_size","depot_count" } (octets) ;
//  - « install list --json » : { "app_id","name","downloaded_bytes","total_bytes","percent","status","is_downloading" } (une liste).
const path = require('path');
const fsp = require('fs/promises');
const { spawn } = require('child_process');
const { defaultExec, lastLines, lastJson, anyJson } = require('./exec');
const dlrun = require('./dlrun');
const linuxapps = require('./linuxapps');
const { parseVdf } = require('./vdf');

const APPID_RE = /^[1-9]\d{0,9}$/;
const GUARD_TYPES = ['email', 'device', 'device_confirmation'];
const CODE_RE = /^[A-Za-z0-9]{4,8}$/;
const DONE_STATUS = /(done|complete|completed|finished|installed|success|failed|error|cancel)/i;

// Adresse du QR : seulement le site de Steam (s.team), en https. Rien d'autre n'est dessiné.
function qrUrl(u) {
  try {
    const x = new URL(String(u || ''));
    if (x.protocol !== 'https:' || x.hostname.toLowerCase() !== 's.team' || x.username || x.password) return '';
    const s = x.toString();
    return s.length <= 400 ? s : '';
  } catch (e) {
    return '';
  }
}

// Un objet JSON par ligne : « event » connu ou succès de connexion. Renvoie null pour tout le reste.
function parseLoginLine(line) {
  const t = String(line || '').trim();
  if (t[0] !== '{') return null;
  let j;
  try { j = JSON.parse(t); } catch (e) { return null; }
  if (!j || typeof j !== 'object') return null;
  if (j.event === 'qr_challenge') { const url = qrUrl(j.url); return url ? { type: 'qr', url } : null; }
  if (j.event === 'confirmation_methods') return { type: 'methods', methods: Array.isArray(j.methods) ? j.methods.filter(m => GUARD_TYPES.includes(m)) : [] };
  if (j.event === 'guard_required') return { type: 'guard', guard: GUARD_TYPES.includes(j.type) ? j.type : 'device' };
  if (j.event === 'awaiting_confirmation') return { type: 'wait' };
  if (j.logged_in === true) return { type: 'ok', account: cleanName(j.account) };
  if (typeof j.error === 'string') return { type: 'error', message: j.error.slice(0, 200) };
  return null;
}

// Ce que Steam répond quand une connexion échoue, en mots simples.
function loginErrorText(message) {
  const m = String(message || '');
  if (/InvalidPassword/i.test(m)) return 'Steam a refusé le nom de compte ou le mot de passe. Il faut le nom de compte, pas l\'adresse e-mail. Vérifie les majuscules et les chiffres, puis réessaie.';
  if (/RateLimit|TooMany|Throttle/i.test(m)) return 'Steam bloque les essais pour un moment (trop de tentatives). Réessaie dans quelques minutes.';
  if (/TwoFactorCodeMismatch|LoginAuthCode|AccountLoginDeniedNeedTwoFactor|invalid.{0,20}code/i.test(m)) return 'Steam a refusé le code Steam Guard. Prends le code affiché à l\'instant et réessaie.';
  if (/approve this login/i.test(m)) return 'Approuve la connexion dans l\'application Steam de ton téléphone, puis réessaie.';
  if (/timed? ?out/i.test(m)) return 'Temps dépassé : approuve la connexion sur ton téléphone ou tape le code, puis réessaie.';
  return '';
}

// Une erreur d'Aurelia qui veut dire « il faut se reconnecter à Steam ».
function needsLogin(text) { return /not logged ?in|aurelia login|InvalidPassword|AccessDenied|session (?:has )?expired|refresh token/i.test(String(text || '')); }

function cleanName(v) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 64); }

// « account --json » : nom du compte (le nom exact du champ n'est pas documenté : on essaie les plus probables).
function parseAccount(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.error === 'string') return { loggedIn: false, account: '' };
  const keys = ['account_name', 'accountName', 'account', 'username', 'name', 'persona_name', 'personaName'];
  let name = '';
  for (const k of keys) if (typeof j[k] === 'string' && j[k].trim()) { name = cleanName(j[k]); break; }
  const hasId = j.steam_id != null || j.steamid != null || j.steamId != null;
  return { loggedIn: !!(name || hasId), account: name };
}

function parseDryRun(j) {
  if (!j || typeof j !== 'object' || typeof j.error === 'string') return null;
  const download = Number(j.download_size), disk = Number(j.disk_size);
  if (!(disk > 0) && !(download > 0)) return null;
  return { downloadBytes: download > 0 ? Math.round(download) : 0, installBytes: disk > 0 ? Math.round(disk) : (download > 0 ? Math.round(download) : 0) };
}

// « list --json » : la bibliothèque du compte. On garde les jeux possédés (pas ceux prêtés par la famille : Aurelia ne sait pas les télécharger),
// sans les bandes-son, DLC et outils. Renvoie la même forme que la connexion à Steam par page web, ou null si la réponse n'est pas une liste.
function parseOwnedList(j) {
  const list = Array.isArray(j) ? j : j && Array.isArray(j.games) ? j.games : null;
  if (!list) return null;
  const out = [];
  for (const g of list) {
    if (!g || g.is_owned === false || g.is_family_shared === true) continue;
    const appid = String(g.app_id == null ? '' : g.app_id);
    const name = typeof g.name === 'string' ? g.name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 200) : '';
    if (!APPID_RE.test(appid) || !name || /^App \d+$/.test(name)) continue;
    if (/^(soundtrack|dlc|tool|video|music|config|hardware)$/i.test(String(g.type || ''))) continue;
    const played = Number(g.last_played) || 0;
    out.push({ appid, name, hours: Math.round((Number(g.playtime_forever_minutes) || 0) / 6) / 10, lastPlayed: played > 0 ? new Date(played * 1000).toISOString() : null });
  }
  return out;
}

// « install list --json » : une liste (ou un objet qui la contient). Renvoie [{ appId, name, done, total, percent, status, active }].
function parseInstallList(j) {
  let list = [];
  if (Array.isArray(j)) list = j;
  else if (j && typeof j === 'object') {
    for (const k of ['installs', 'items', 'downloads', 'queue', 'list']) if (Array.isArray(j[k])) { list = j[k]; break; }
    if (!list.length && j.app_id != null) list = [j];
  }
  const out = [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const id = String(e.app_id != null ? e.app_id : (e.appid != null ? e.appid : '')).trim();
    if (!APPID_RE.test(id)) continue;
    const done = Number(e.downloaded_bytes), total = Number(e.total_bytes);
    const status = typeof e.status === 'string' ? e.status : '';
    out.push({
      appId: id, name: cleanName(e.name), done: done > 0 ? done : 0, total: total > 0 ? total : 0,
      percent: Number.isFinite(Number(e.percent)) ? Number(e.percent) : null,
      status, active: e.is_downloading === true || (!!status && !DONE_STATUS.test(status))
    });
  }
  return out;
}

function progressOf(entry) {
  if (!entry) return null;
  const out = { bytesDone: entry.done };
  if (entry.total > 0) { out.bytesTotal = entry.total; out.percent = Math.max(0, Math.min(100, entry.done / entry.total * 100)); }
  else if (entry.percent !== null && entry.percent > 1) out.percent = Math.max(0, Math.min(100, entry.percent));
  return out;
}

// Un chemin de bibliothèque Steam : absolu (disque:\… sous Windows, /… sous Linux), sans « .. », sans caractère de contrôle, qui ne commence pas par « - ».
function libraryOk(p, platform) {
  const s = String(p == null ? '' : p);
  const absolute = platform === 'linux' ? s.startsWith('/') : /^[A-Za-z]:[\\/]/.test(s);
  if (!absolute || s.startsWith('-') || /[\u0000-\u001f]/.test(s)) return false;
  return !s.split(/[\\/]+/).includes('..') && s.length < 260;   // le « .. » est cherché dans le texte donné (normaliser le ferait disparaître)
}

const buildArgs = build => (build === 'linux' || build === 'windows' ? ['--platform', build] : []);

function createAurelia(opts) {
  const o = opts || {};
  const resolveTool = o.resolveTool;
  const exec = o.exec || defaultExec;
  const configDir = o.configDir;
  const log = o.log || (() => {});
  const fs = o.fs || fsp;
  const platform = o.platform || process.platform;
  // 1.2.2 (Linux) : les variables propres à l'AppImage d'Omni ne sont pas transmises à Aurelia.
  const baseEnv = platform === 'linux' ? linuxapps.cleanEnv(o.env || process.env) : (o.env || process.env);
  const spawnImpl = o.spawn || spawn;
  const pollMs = o.pollMs === undefined ? 2500 : o.pollMs;
  const clock = o.clock || (() => Date.now());
  const sleep = o.sleep || (ms => new Promise(r => setTimeout(r, ms)));
  let used = false;   // Aurelia n'a été lancé par cette session : sinon rien à arrêter à la fermeture

  function env() {
    const e = Object.assign({}, baseEnv, { AURELIA_CONFIG_DIR: configDir, NO_COLOR: '1' });
    delete e.AURELIA_PASSWORD;   // jamais de mot de passe donné à l'outil par Omni Gaming
    return e;
  }

  async function tool() {
    const t = await resolveTool();
    if (!t || !t.ok) { const e = new Error('Aurelia n\'est pas installé.'); e.code = 'notool'; throw e; }
    await fs.mkdir(configDir, { recursive: true });
    used = true;
    return t;
  }

  // 1.1.5 : juste après un arrêt, le programme de fond d'Aurelia refuse tout pendant quelques secondes (« shutting down ») :
  // on attend, puis on lance la commande sans lui.
  const draining = r => r.code !== 0 && /daemon is shutting down/i.test(String(r.stdout) + String(r.stderr));
  async function run(args, timeout, quietCodes) {
    const t = await tool();
    const once = extra => exec(t.path, args, { env: Object.assign(env(), extra), timeout: timeout || 60000 });
    let r = await once();
    for (const wait of [1000, 2000, 3000]) {
      if (!draining(r)) break;
      await sleep(wait);
      r = await once();
    }
    if (draining(r)) r = await once({ AURELIA_NO_DAEMON: '1' });
    if (r.code !== 0 && !(quietCodes && quietCodes.includes(r.code))) log('Aurelia ' + args[0] + (args[1] && !String(args[1]).startsWith('-') && !/^\d+$/.test(args[1]) ? ' ' + args[1] : '') + ' : code ' + r.code + (r.timedOut ? ' (trop long)' : '') + ' — ' + lastLines(r.stderr));
    return r;
  }

  // Connecté à Steam pour les téléchargements ?
  // 1.1.1 : « account --json » répond avec le code 77 quand personne n'est connecté (normal : plus écrit dans le journal comme une erreur) ; la réponse peut tenir sur
  // plusieurs lignes (lue avec anyJson) ; et un code 0 dont la réponse n'est pas reconnue veut dire « connecté » (le journal du 18 déc. : connexion réussie, mais « illisible »).
  async function status() {
    const r = await run(['account', '--json'], 45000, [77]);
    const j = anyJson(r.stdout) || anyJson(r.stderr);
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      if (typeof j.error === 'string') {
        if (/not logged in|log ?in|session|expired|unauthori/i.test(j.error)) return { loggedIn: false, account: '' };
        throw new Error('Aurelia : ' + j.error.slice(0, 120));
      }
      if (r.code === 0) {
        const a = parseAccount(j);
        if (a.loggedIn) return a;
        // Réponse lisible mais sans nom ni identifiant connu : on le dit (les noms des champs seulement, jamais leurs valeurs) pour pouvoir corriger.
        log('Aurelia account : code 0, champs reconnus aucun (' + Object.keys(j).slice(0, 12).join(', ').slice(0, 160) + ') : considéré comme connecté.');
        return { loggedIn: true, account: '' };
      }
    }
    if (r.code === 77) return { loggedIn: false, account: '' };
    if (r.code === 0) {
      const out = String(r.stdout || '').trim();
      log('Aurelia account : code 0, réponse non reconnue (' + out.length + ' caractères, ' + (out ? out.split(/\r?\n/).length : 0) + ' ligne(s), commence par « ' + (out ? out[0].replace(/[A-Za-z0-9]/g, 'a') : '') + ' ») : considéré comme connecté.');
      return { loggedIn: true, account: '' };
    }
    throw new Error('Aurelia ne répond pas (code ' + r.code + ').');
  }

  // 1.1.3 : désinstaller un jeu Steam quand le programme Steam n'est pas là (« aurelia uninstall <jeu> »).
  async function uninstall(appId) {
    if (!/^\d+$/.test(String(appId || ''))) throw new Error('Identifiant de jeu illisible.');
    const r = await run(['uninstall', String(appId), '--json'], 10 * 60000);
    const j = anyJson(r.stdout) || anyJson(r.stderr);
    if (r.code !== 0 || (j && typeof j.error === 'string')) throw new Error(j && typeof j.error === 'string' ? j.error.slice(0, 160) : 'Aurelia a répondu avec le code ' + r.code + '.');
  }

  // Une connexion « --json » : les événements (QR, code demandé…) arrivent sur la sortie d'erreur, le résultat sur la sortie normale
  // (vu dans le code d'Aurelia 0.6.2) : on lit les deux. 1.1.5 : avant, seule la sortie normale était lue, le QR code ne s'affichait donc jamais.
  async function jsonLogin(args, childEnv, handlers, secret, who) {
    const t = await tool();
    let child = null;
    let canceled = false;
    let result = null;
    let awaitingCode = false;
    const tail = [];
    let timer = null;
    // Rien de secret dans le journal : ni le mot de passe, ni l'identifiant, ni une longue suite qui ressemblerait à un jeton.
    const scrub = text => (secret ? String(text).split(secret).join('***') : String(text));
    const forLog = text => (who ? scrub(text).split(who).join('***') : scrub(text)).replace(/[A-Za-z0-9_+\/=.-]{32,}/g, '***');
    const call = (fn, arg) => { if (fn) { try { fn(arg); } catch (e) { /* l'affichage ne doit pas gêner */ } } };
    const done = new Promise(resolve => {
      let finished = false;
      const end = (r) => { if (finished) return; finished = true; awaitingCode = false; if (timer) clearTimeout(timer); resolve(r); };
      try {
        child = spawnImpl(t.path, args, { env: childEnv, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        // 1.1.1 : l'entrée standard reste OUVERTE (Aurelia lit « cancel » ou un code dessus ; fermée, elle arrête la connexion tout de suite : « QR login failed: stdin closed »).
        if (child && child.stdin && typeof child.stdin.on === 'function') child.stdin.on('error', () => { /* l'outil est déjà fini */ });
      } catch (e) { end({ ok: false, message: 'Aurelia n\'a pas pu démarrer.' }); return; }
      const line = (l, isError) => {
        const ev = parseLoginLine(l);
        if (!ev) {
          if (isError && l.trim()) { tail.push(scrub(l.trim()).slice(0, 200)); if (tail.length > 8) tail.shift(); }
          return;
        }
        if (ev.type === 'qr') call(handlers.onQr, ev.url);
        else if (ev.type === 'guard') { awaitingCode = ev.guard !== 'device_confirmation'; call(handlers.onGuard, ev.guard); }
        else if (ev.type === 'wait') call(handlers.onWait);
        else if (ev.type === 'methods') call(handlers.onMethods, ev.methods);
        else if (ev.type === 'ok') result = { ok: true, account: ev.account };
        else if (ev.type === 'error') result = { ok: false, message: scrub(ev.message) };
      };
      const reader = isError => {
        let buf = '';
        return chunk => {
          buf += String(chunk);
          if (buf.length > 20000) buf = buf.slice(-5000);
          const parts = buf.split(/\r\n|\n|\r/);
          buf = parts.pop();
          for (const l of parts) line(l, isError);
        };
      };
      const out = reader(false), err = reader(true);
      if (child.stdout) child.stdout.on('data', out);
      if (child.stderr) child.stderr.on('data', err);
      child.once('error', e => end({ ok: false, message: 'Aurelia n\'a pas pu démarrer : ' + (e && e.message ? e.message : e) }));
      child.once('close', code => {
        out('\n'); err('\n');
        if (canceled) { end({ ok: false, canceled: true, message: 'Connexion annulée.' }); return; }
        if (result && result.ok) { end(result); return; }
        if (code === 0 && !result) { end({ ok: true, account: '' }); return; }
        log('Aurelia login : code ' + code + ' — ' + forLog(result && result.message ? result.message : tail.slice(-3).join(' | ')).slice(0, 300));
        const plain = loginErrorText((result && result.message) || tail.join(' '));
        end({ ok: false, message: plain || (result && result.message ? 'Steam a refusé la connexion : ' + forLog(result.message) : 'La connexion à Steam a échoué ou a expiré.') });
      });
      const limit = o.loginTimeoutMs === undefined ? 5 * 60 * 1000 : o.loginTimeoutMs;
      if (limit > 0) {
        timer = setTimeout(() => { try { dlrun.killTree(child, platform, o.killExec); } catch (e) { /* déjà arrêté */ } }, limit);
        if (timer.unref) timer.unref();
      }
    });
    const write = text => { try { if (child && child.stdin && typeof child.stdin.write === 'function') { child.stdin.write(text + '\n'); return true; } } catch (e) { /* tant pis */ } return false; };
    return {
      done,
      // Le code Steam Guard demandé en cours de route.
      sendCode: code => {
        const c = String(code == null ? '' : code).trim();
        if (!awaitingCode || !CODE_RE.test(c)) return false;
        awaitingCode = false;
        return write(c);
      },
      cancel: () => { canceled = true; write('cancel'); dlrun.killTree(child, platform, o.killExec); }
    };
  }

  // Connexion par QR code. « onQr(url) » est appelé à chaque nouveau QR (Steam en change régulièrement) ; « onGuard(type) » si Steam demande une confirmation.
  async function startQrLogin(cb) {
    return jsonLogin(['login', '--qr', '--json'], env(), cb || {}, '', '');
  }

  // 1.1.5 : connexion avec l'identifiant et le mot de passe tapés dans Omni. Le code Steam Guard se donne ensuite (« sendCode »), dès qu'il arrive :
  //  - Aurelia le demande (e-mail, application sans confirmation) : il est écrit sur son entrée standard ;
  //  - Aurelia attend une confirmation sur le téléphone (elle ne lit alors aucun code) : la connexion est relancée avec « -g <code> » ;
  //  - on ne sait pas encore : le code est gardé jusqu'à ce qu'Aurelia le dise.
  // Le mot de passe reste en mémoire le temps de la connexion seulement.
  async function startPasswordLogin(form, cb) {
    const x = form || {};
    const username = String(x.username == null ? '' : x.username).trim();
    let password = String(x.password == null ? '' : x.password);
    const code = String(x.code == null ? '' : x.code).trim();
    const bad = message => Object.assign(new Error(message), { code: 'invalid' });
    if (!username || username.length > 128 || username.startsWith('-') || /[\u0000-\u001f\u007f]/.test(username)) throw bad('Écris ton identifiant Steam.');
    if (!password || password.length > 256 || /[\u0000\r\n]/.test(password)) throw bad('Écris ton mot de passe Steam.');
    if (code && !CODE_RE.test(code)) throw bad('Le code Steam Guard se compose de 5 lettres ou chiffres.');
    const handlers = cb || {};
    const call = (fn, arg) => { if (fn) { try { fn(arg); } catch (e) { /* l'affichage ne doit pas gêner */ } } };
    let run = null;
    let generation = 0;
    let asked = false;        // Aurelia attend un code sur son entrée standard
    let phone = false;        // Aurelia attend une confirmation sur le téléphone
    let pending = '';
    let given = !!code;       // un code a déjà été donné à cet essai
    let canceled = false;
    let finished = false;
    let settle = null;
    const done = new Promise(resolve => { settle = resolve; });
    const end = r => { if (finished) return; finished = true; password = ''; pending = ''; settle(r); };
    const flush = () => {
      if (!pending || !run || canceled || finished) return;
      if (asked) { if (run.sendCode(pending)) { pending = ''; asked = false; given = true; } return; }
      if (phone && !given) {
        const c = pending;
        pending = '';
        const old = run;
        run = null;
        generation++;
        old.cancel();
        start(c).catch(() => end({ ok: false, message: 'Aurelia n\'a pas pu démarrer.' }));
      }
    };
    async function start(guardCode) {
      const mine = ++generation;
      asked = false; phone = false; given = !!guardCode;
      const current = () => mine === generation;
      // AURELIA_NO_DAEMON : la connexion se fait dans ce programme-là (sinon elle part vers le programme de fond d'Aurelia, qui ne voit pas la variable du mot de passe).
      const childEnv = Object.assign(env(), { AURELIA_PASSWORD: password, AURELIA_NO_DAEMON: '1' });
      const args = ['login', '--json', '-u', username].concat(guardCode ? ['-g', guardCode] : []);
      const next = await jsonLogin(args, childEnv, {
        onWait: () => { if (current()) call(handlers.onWait); },
        onMethods: m => { if (!current()) return; phone = m.includes('device_confirmation'); call(handlers.onMethods, m); flush(); },
        onGuard: g => { if (!current()) return; asked = g !== 'device_confirmation'; call(handlers.onGuard, g); flush(); }
      }, password, username);
      if (!current() || canceled) { next.cancel(); if (canceled) end({ ok: false, canceled: true, message: 'Connexion annulée.' }); return; }
      run = next;
      next.done.then(r => { if (current()) end(r); });
      flush();
    }
    await start(code);
    return {
      done,
      sendCode: value => {
        const c = String(value == null ? '' : value).trim();
        if (finished || canceled || !CODE_RE.test(c) || (given && !asked)) return false;   // un seul code par essai
        pending = c;
        flush();
        return true;
      },
      cancel: () => {
        canceled = true;
        if (run) run.cancel();
        end({ ok: false, canceled: true, message: 'Connexion annulée.' });
      }
    };
  }

  // Secours : une fenêtre noire (celle d'Aurelia) où la personne tape elle-même son nom et son mot de passe. Omni Gaming ne les voit pas.
  async function openLoginWindow() {
    if (platform !== 'win32') return { ok: false, message: 'Cette connexion n\'existe que sous Windows pour l\'instant.' };
    const t = await tool();
    try {
      // cmd /c start "titre" cmd /k ""chemin\aurelia.exe" login" : la fenêtre reste ouverte pour lire le résultat.
      const child = spawnImpl('cmd.exe', ['/d', '/c', 'start', '"Aurelia - Steam"', 'cmd', '/k', '""' + t.path + '" login"'], {
        env: env(), windowsHide: false, detached: true, stdio: 'ignore', windowsVerbatimArguments: true
      });
      if (child && child.unref) child.unref();
    } catch (e) { return { ok: false, message: 'Je n\'ai pas pu ouvrir la fenêtre de connexion : ' + (e && e.message ? e.message : e) }; }
    return { ok: true };
  }

  async function logout() {
    await run(['logout'], 45000);
    return { ok: true };
  }

  // Taille d'un jeu avant téléchargement (rien n'est téléchargé). « build » : « linux » ou « windows » (sinon Aurelia choisit).
  async function sizeOf(appId, build) {
    if (!APPID_RE.test(String(appId || ''))) return null;
    const r = await run(['install', String(appId), '--dry-run', '--json'].concat(buildArgs(build)), 90000);
    return r.code === 0 ? parseDryRun(anyJson(r.stdout)) : null;
  }

  // 1.2.2 (Linux) : les systèmes pour lesquels le jeu existe (« windows », « linux », « macos »), ou null si Aurelia ne le dit pas.
  async function platforms(appId) {
    if (!APPID_RE.test(String(appId || ''))) return null;
    const r = await run(['info', String(appId), '--json'], 90000);
    const j = r.code === 0 ? anyJson(r.stdout) : null;
    const list = j && Array.isArray(j.platforms) ? j.platforms : null;
    return list ? list.map(x => String(x).toLowerCase()) : null;
  }

  // 1.1.3 : numéros des jeux Steam installés qui ont une version plus récente (les jeux « épinglés » sont laissés tels quels).
  async function checkUpdates() {
    const r = await run(['update', '--json'], 300000);
    const j = r.code === 0 ? anyJson(r.stdout) : null;
    if (!j || !Array.isArray(j.updates)) { const e = new Error('Aurelia n\'a pas pu chercher les mises à jour.'); e.tail = lastLines(r.stderr); throw e; }
    return j.updates.map(u => String((u && u.app_id) || '')).filter(x => APPID_RE.test(x));
  }

  // 1.1.6 (demandé) : les jeux possédés, avec la même connexion que les téléchargements.
  async function ownedGames() {
    const r = await run(['list', '--json'], 240000);
    const games = r.code === 0 ? parseOwnedList(anyJson(r.stdout)) : null;
    if (!games || !games.length) { const e = new Error('Aurelia n\'a pas donné la liste de tes jeux.'); e.tail = lastLines(r.stderr); throw e; }
    return games;
  }

  async function listInstalls() {
    const r = await run(['install', 'list', '--json'], 30000);
    return r.code === 0 ? parseInstallList(anyJson(r.stdout)) : [];
  }

  // Le jeu est-il installé pour Steam ? (fichier « appmanifest » de la bibliothèque, drapeau « complètement installé »)
  async function manifestState(appId, library) {
    try {
      const P = platform === 'linux' ? path.posix : path.win32;
      const text = await fs.readFile(P.join(library, 'steamapps', 'appmanifest_' + appId + '.acf'), 'utf8');
      const st = (parseVdf(String(text).replace(/^\uFEFF/, '')).AppState) || {};
      const flags = parseInt(st.StateFlags, 10) || 0;
      return { found: true, installed: (flags & 4) === 4, flags, installDir: String(st.installdir || '') };
    } catch (e) {
      return { found: false, installed: false, flags: 0, installDir: '' };
    }
  }

  // Lance le téléchargement. Retourne { done, cancel } (voir core/dlrun.js).
  async function startInstall(appId, library, onProgress, extra) {
    const id = String(appId == null ? '' : appId);
    if (!APPID_RE.test(id)) { const e = new Error('Numéro de jeu Steam invalide.'); e.code = 'invalid'; throw e; }
    const mode = (extra && extra.mode) || 'install';
    if (mode === 'install' && !libraryOk(library, platform)) { const e = new Error('Bibliothèque Steam invalide.'); e.code = 'invalid'; throw e; }
    const t = await tool();
    const args = mode === 'update' ? ['update', id] : mode === 'repair' ? ['verify', id] : ['install', id, '--library', String(library)].concat(buildArgs(extra && extra.build));
    if (extra && extra.restartSteam && mode !== 'repair') args.push('--restart-steam');
    const run1 = dlrun.runDownload({ file: t.path, args, env: env(), spawn: spawnImpl, parseLine: dlrun.parseLooseProgress, onProgress, log, label: 'Aurelia install', platform, killExec: o.killExec });
    let stopped = false;
    let finished = false;
    let busy = false;
    let last = null;
    let speed = 0;

    // Avancement : « install list » toutes les quelques secondes (octets reçus) ; débit et temps restant calculés ici.
    const pollOnce = async () => {
      if (busy || stopped || finished) return null;
      busy = true;
      try {
        const e = (await listInstalls()).find(x => x.appId === id) || null;
        const p = progressOf(e);
        if (p && onProgress && !stopped && !finished) {
          const now = clock();
          if (last && now > last.at && p.bytesDone >= last.done) {
            const inst = (p.bytesDone - last.done) / ((now - last.at) / 1000);
            speed = speed > 0 ? speed * 0.6 + inst * 0.4 : inst;
            if (p.bytesDone > last.done) last = { done: p.bytesDone, at: now }; else if (now - last.at > 8000) { speed = 0; last = { done: p.bytesDone, at: now }; }
          } else if (!last) last = { done: p.bytesDone, at: now };
          const q = { percent: p.percent, bytesDone: p.bytesDone, bytesTotal: p.bytesTotal, speed: Math.round(speed) };
          if (speed > 0 && p.bytesTotal > p.bytesDone) q.etaSeconds = Math.round((p.bytesTotal - p.bytesDone) / speed);
          try { onProgress(q); } catch (err) { /* l'affichage ne doit jamais arrêter le téléchargement */ }
        }
        return e;
      } catch (e) { return null; } finally { busy = false; }
    };
    (async () => {
      while (pollMs > 0 && !stopped && !finished) { await sleep(pollMs); if (stopped || finished) break; await pollOnce(); }
    })().catch(() => {});

    const verify = async (res) => {
      // Le programme s'est terminé sans erreur : on vérifie que Steam voit bien le jeu installé.
      for (let i = 0; i < 400; i++) {
        const m = await manifestState(id, String(library));
        if (m.installed) return res;
        let e = null;
        try { e = (await listInstalls()).find(x => x.appId === id) || null; } catch (err) { e = null; }
        if (!e || !e.active || stopped) {
          const again = await manifestState(id, String(library));
          if (again.installed) return res;
          return { code: 1, canceled: stopped, tail: (res.tail ? res.tail + '\n' : '') + 'Aurelia a terminé, mais Steam ne voit pas le jeu comme installé (appmanifest ' + (again.found ? 'état ' + again.flags : 'absent') + ').' };
        }
        // Le téléchargement continue dans l'arrière-plan d'Aurelia (le programme s'est détaché) : on continue à le suivre.
        await pollOnce();
        await sleep(Math.max(pollMs, 1000));
      }
      return { code: 1, canceled: false, tail: 'Le téléchargement n\'en finit pas.' };
    };

    const done = run1.done.then(async res => {
      try {
        if (res.canceled || stopped) return Object.assign({}, res, { canceled: true });
        if (res.code !== 0) return res;
        return await verify(res);
      } finally { finished = true; }
    });

    const cancel = () => {
      stopped = true;
      // « install stop » demande à Aurelia d'arrêter ce téléchargement (il tourne dans son arrière-plan) ; puis on arrête le programme lancé.
      run(['install', 'stop', id], 30000).catch(() => {});
      run1.cancel();
    };
    return { done, cancel };
  }

  // À la fermeture d'Omni Gaming : on demande à Aurelia d'arrêter son arrière-plan (sans erreur si ce n'est pas possible).
  async function shutdown() {
    if (!used) return;
    try { const t = await resolveTool(); if (t && t.ok) await exec(t.path, ['daemon', 'stop'], { env: env(), timeout: 8000 }); } catch (e) { /* tant pis */ }
  }

  return { status, startQrLogin, startPasswordLogin, openLoginWindow, logout, sizeOf, platforms, listInstalls, manifestState, startInstall, shutdown, uninstall, checkUpdates, ownedGames };
}

module.exports = { loginErrorText, needsLogin, qrUrl, parseLoginLine, parseAccount, parseDryRun, parseInstallList, parseOwnedList, progressOf, libraryOk, createAurelia, APPID_RE };
