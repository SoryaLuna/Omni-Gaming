'use strict';
// Omni Gaming 1.3.12 : le robot de visite, gardé de l'audit (demandé : « Oui corrige tout », point N5).
// Il ouvre Omni avec une fausse bibliothèque (titres piégés compris), dans un dossier provisoire, puis il :
//   1. affiche chaque page du bureau en trois tailles de fenêtre ;
//   2. clique une fois sur chaque bouton visible, et dans chaque petite fenêtre qui s'ouvre ;
//   3. se promène en mode console avec les touches de la manette.
// Il relève : les erreurs, ce qui dépasse de l'écran, les boutons sans nom pour un lecteur d'écran, le choix perdu en mode console
// et, en anglais, les textes restés en français. Rien de réel n'est touché : aucun programme lancé, aucun lien ouvert, aucune connexion.
//
//   node scripts/visite.js [fr|en] [secondes de clics, 240 au départ]
//
// Il faut Playwright (npm install playwright-core, ou OMNI_PLAYWRIGHT=chemin) et Electron (npm install, ou OMNI_ELECTRON=chemin). Sous Linux
// sans écran : xvfb-run. Le code de sortie vaut 1 s'il a trouvé quelque chose. Il ne fait pas partie de l'application livrée.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const { _electron } = require(process.env.OMNI_PLAYWRIGHT || 'playwright-core');
const { normalizeTitle } = require('../src/core/normalize');
const VERSION = require('../package.json').version;

const EN = process.argv[2] === 'en';
const CLICK_TIME = (Number(process.argv[3]) || 240) * 1000;
const PAGES = ['library', 'collections', 'what', 'roue', 'sources', 'connexion', 'downloads', 'media', 'foryou', 'system', 'social', 'game'];
const SIZES = [[1366, 768], [940, 640], [2560, 1440]];
const LAUNCHERS = ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Ubisoft', 'Battle.net', 'Xbox', 'Rockstar', 'itch.io'];
// Des titres faits pour casser quelque chose : du code, d'autres alphabets, des mots réservés, un titre immense.
const TRAPS = ['<img src=x onerror="window.__piege=1">', '"><script>window.__piege=2</script>', 'L\'été d\'Hélène & Cie', '日本語のゲーム', 'لعبة عربية', '🎮🎲', 'A',
  'x'.repeat(300), '{} {}', '__proto__', 'constructor', 'toString', '%s %d', '../../etc/passwd', '<b>gras</b>', 'Zelda: Édition « spéciale »', '0'];
// Ce que le robot ne presse jamais : fermer, éteindre, effacer, changer de langue.
const NEVER = /éteindre|redémarrer|quitter|shut ?down|restart|quit|power|mode bureau|desktop mode|^français|^english|s-lang|désinstaller|réinstaller|remettre omni|reset omni|uninstall|reinstall|tout effacer/i;
const FRENCH = /\b(le|la|les|des|une|est|sont|pour|avec|dans|sur|pas|ton|tes|jeux?|aucune?|réglages?|choisi[rst]?|ouvrir|fermer|ajouter|installer|bibliothèque|téléchargements?)\b/i;
const FROM_DATA = /Jeu numéro|Description du jeu|Éditeur|Studio \d|L'été d'Hélène|Édition|Mes Données|Sauvegarde jeux|Roue Des choix|\/mnt\/jeux/;   // noms propres et dossiers : normaux en anglais

const problems = new Map();
// Chaque défaut n'est écrit qu'une fois, avec le premier endroit où il a été vu.
const report = (kind, text, place) => { const k = kind + ' : ' + text; if (!problems.has(k)) { problems.set(k, 1); console.log('  ✗ ' + k + (place ? '   (' + place + ')' : '')); } };

function game(i) {
  const title = i < TRAPS.length ? TRAPS[i] : 'Jeu numéro ' + i;
  const info = { genres: i % 3 ? ['Action'] : ['Stratégie'], tags: [], categories: i % 2 ? ['Solo'] : ['Multijoueur'], developers: ['Studio ' + (i % 9)], publishers: ['Éditeur ' + (i % 5)],
    releaseDate: (1995 + i % 31) + '-05-11', description: 'Description du jeu ' + i + '.', cover: '', coverFallback: '' };
  return Object.assign({ id: crypto.createHash('md5').update('jeu' + i).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), title, key: normalizeTitle(title) || 'x' + i }, info, {
    sources: [{ launcher: LAUNCHERS[i % LAUNCHERS.length], externalId: String(1000 + i), installed: i % 4 === 0, hours: (i * 7) % 300, lastPlayed: null, installPath: '', exe: '', args: '', launchUri: '' }],
    raw: info, user: {}, color: '#6B3B4A', favorite: i % 9 === 0, notes: '', userEdited: {}, meta: {}, addedAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-01-01T10:00:00.000Z', lastLaunchedAt: null });
}

// Un dossier personnel provisoire : Omni y trouve sa bibliothèque et des réglages sans recherche automatique ni mise à jour.
function makeHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-visite-'));
  const data = path.join(home, 'Omni', 'Mes Données');
  fs.mkdirSync(data, { recursive: true });
  fs.mkdirSync(path.join(home, '.config'));
  fs.writeFileSync(path.join(data, 'reglages.json'), JSON.stringify({ lang: EN ? 'en-US' : 'fr', autoSyncStart: false, autoEnrich: false, appAutoUpdate: false, toolsAutoUpdate: false, toolsAutoInstall: false, consoleParticles: false,
    whatsNewSeen: VERSION, onboarding: { v: 2, startedIn: VERSION, startedFor: 0, testSeen: VERSION, step: 5, done: true, mode: 'desktop', accounts: true } }));
  fs.writeFileSync(path.join(data, 'bibliotheque.json'), JSON.stringify({ version: 2, games: Array.from({ length: 45 }, (_, i) => game(i)) }));
  return { home, data };
}

async function main() {
  const { home, data } = makeHome();
  const app = await _electron.launch({ executablePath: process.env.OMNI_ELECTRON || require('electron'), args: [ROOT, '--no-sandbox'], timeout: 90000,
    env: Object.assign({}, process.env, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, '.config'), XDG_CONFIG_HOME: path.join(home, '.config'), OMNI_SANS_GPU: '1' }) });
  const win = await app.firstWindow();
  let where = 'démarrage';
  win.on('pageerror', e => report('erreur', String(e.stack || e.message).split('\n').slice(0, 2).join(' ').slice(0, 260), where));
  win.on('console', m => { if (m.type() === 'error' && !/ERR_|net::|Blocked autofocusing/.test(m.text())) report('erreur', m.text().slice(0, 260), where); });
  await win.waitForFunction(() => window.LudoApp && document.querySelector('#main') && document.querySelector('#main').childElementCount > 0, null, { timeout: 60000 });
  // Rien ne sort d'Omni : ni fenêtre du système, ni lien, ni dossier, ni fermeture.
  await app.evaluate(({ dialog, shell, app: a }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    dialog.showSaveDialog = async () => ({ canceled: true });
    dialog.showMessageBox = async () => ({ response: 0 });
    shell.openExternal = async () => {};
    shell.openPath = async () => '';
    a.relaunch = a.quit = a.exit = () => {};
  });

  const show = async page => {
    await win.evaluate(p => {
      document.querySelectorAll('.overlay').forEach(e => e.remove());
      const A = window.LudoApp;
      if (p === 'game') A.openGame(A.S.games[25].id); else A.showView(p);
    }, page);
    await win.waitForTimeout(page === 'system' || page === 'roue' ? 1200 : 400);
  };
  const look = async () => {
    const r = await win.evaluate(() => {
      const seen = e => e.checkVisibility();   // faux aussi dans une rubrique repliée
      const W = document.documentElement.clientWidth;
      const texts = [];
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { const t = walk.currentNode.data.trim(); if (t.length > 3 && walk.currentNode.parentElement && seen(walk.currentNode.parentElement)) texts.push(t); }
      for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]')) for (const k of ['title', 'aria-label', 'placeholder']) if (e.getAttribute(k)) texts.push(e.getAttribute(k));
      const nameless = Array.from(document.querySelectorAll('button, [role=button]')).filter(e => seen(e) && !e.closest('[aria-hidden=true]') && !(e.getAttribute('aria-label') || e.title || e.innerText || '').trim()
        && !e.querySelector('img[alt]:not([alt=""]), svg title')).map(e => e.id || String(e.className));
      return { texts, nameless, over: document.documentElement.scrollWidth - W, trap: window.__piege || 0 };
    });
    if (r.over > 2) report('dépasse de l\'écran', where + ' de ' + r.over + ' points');
    for (const n of r.nameless) report('bouton sans nom', n, where);
    if (r.trap) report('code exécuté', 'un titre de jeu a été pris pour du code (' + where + ')');
    if (EN) for (const t of r.texts) if (FRENCH.test(t) && !FROM_DATA.test(t)) report('resté en français', t.slice(0, 200), where);
  };

  console.log('1. Les pages du bureau');
  for (const [w, h] of SIZES) {
    await app.evaluate(({ BrowserWindow }, s) => { const b = BrowserWindow.getAllWindows()[0]; b.setMinimumSize(100, 100); b.setContentSize(s[0], s[1]); }, [w, h]);
    for (const p of PAGES) { where = p + ' ' + w + '×' + h; await show(p); await look(); }
  }

  console.log('2. Tous les boutons');
  const done = new Set(), end = Date.now() + CLICK_TIME;
  let clicks = 0;
  const opened = () => win.evaluate(() => document.querySelectorAll('.overlay').length);
  const buttons = () => win.evaluate(() => {
    document.querySelectorAll('[data-visite]').forEach(e => e.removeAttribute('data-visite'));
    const root = Array.from(document.querySelectorAll('.overlay')).pop() || document.querySelector('#main');
    return Array.from(root.querySelectorAll('button, [role=button], [role=tab], summary, select, input[type=checkbox]')).filter(e => !e.disabled && e.checkVisibility()).map((e, i) => {
      e.setAttribute('data-visite', String(i));
      const label = (e.getAttribute('aria-label') || e.textContent || e.title || '').trim().slice(0, 60);
      return { i, label, id: e.id, key: (e.id || e.className) + '|' + label.replace(/\d+/g, '#') };
    });
  });
  const press = async (page, depth) => {
    while (Date.now() < end) {
      const next = (await buttons()).find(b => !done.has(page + b.key) && !NEVER.test(b.label + ' ' + b.id));
      if (!next) return;
      done.add(page + next.key);
      where = page + ' › ' + (next.id || next.label);
      const before = await opened();
      await win.evaluate(i => {
        const e = document.querySelector('[data-visite="' + i + '"]');
        if (e && e.tagName === 'SELECT') { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; e.dispatchEvent(new Event('change', { bubbles: true })); } else if (e) e.click();
      }, next.i);
      clicks++;
      await win.waitForTimeout(110);
      await look();
      if (await opened() > before && depth < 2) { await press(page, depth + 1); await win.evaluate(n => Array.from(document.querySelectorAll('.overlay')).slice(n).forEach(e => e.remove()), before); }
      const now = await win.evaluate(() => ({ view: window.LudoApp.S.view, console: window.LudoApp.S.console }));
      if (now.console) { await win.evaluate(() => window.LudoApp.setConsole(false)); await win.waitForTimeout(1500); }
      if (now.view !== page) await show(page);
    }
  };
  for (const p of PAGES.filter(x => x !== 'roue' && x !== 'social')) { await show(p); await press(p, 0); }
  console.log('   ' + clicks + ' clics' + (Date.now() >= end ? ' (temps écoulé : relance avec plus de secondes pour tout voir)' : ''));

  console.log('3. Le mode console');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080));
  await win.evaluate(() => { document.querySelectorAll('.overlay').forEach(e => e.remove()); window.LudoApp.setConsole(true); });
  await win.waitForTimeout(2500);
  const KEYS = ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'm', 'e', 'a', 'PageDown', 'PageUp'];
  let seed = 7;   // toujours la même promenade : un défaut trouvé se retrouve
  for (const p of ['home', 'library', 'collections', 'what', 'sources', 'connexion', 'downloads', 'media', 'foryou', 'system', 'game']) {
    await show(p);
    for (let i = 0; i < 40; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const k = KEYS[seed % KEYS.length];
      const label = await win.evaluate(() => { const e = document.activeElement; return e ? (e.textContent || '') + ' ' + e.id : ''; });
      if (k === 'Enter' && NEVER.test(label)) continue;
      await win.keyboard.press(k);
      await win.waitForTimeout(90);
      const f = await win.evaluate(() => {
        const e = document.activeElement, b = e && e !== document.body ? e.getBoundingClientRect() : null;
        return { console: window.LudoApp.S.console, view: window.LudoApp.S.view, name: e ? e.id || String(e.className).split(' ')[0] : '', lost: !b || !b.width, out: !!b && (b.right <= 0 || b.bottom <= 0 || b.left >= innerWidth || b.top >= innerHeight) };
      });
      where = 'console ' + f.view + ' après ' + k;
      if (!f.console) { await win.evaluate(() => window.LudoApp.setConsole(true)); await win.waitForTimeout(1800); continue; }
      if (f.lost) report('choix perdu', where);
      if (f.out) report('choix hors de l\'écran', where + ' (' + f.name + ')');
    }
    where = 'console ' + p;
    await look();
  }

  let journal = '';
  try { journal = fs.readFileSync(path.join(data, 'journal.txt'), 'utf8'); } catch (e) { /* pas de journal */ }
  for (const l of journal.split('\n')) if (/Erreur dans|inattendue|is not a function|Cannot read|TypeError|ReferenceError/.test(l)) report('journal', l.slice(0, 260));
  await Promise.race([app.evaluate(() => process.exit(0)).catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  console.log(problems.size ? problems.size + ' chose(s) à regarder.' : 'Rien à signaler.');
  process.exit(problems.size ? 1 : 0);
}

main().catch(e => { console.log('La visite s\'est arrêtée : ' + (e.stack || e)); process.exit(1); });
