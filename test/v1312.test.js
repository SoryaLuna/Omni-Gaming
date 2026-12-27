'use strict';
// 1.3.12 : les corrections de l'audit (« Oui corrige tout »), un essai par point du rapport, puis « Multimédia » sur l'écran choisi.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-1312-'));
const wait = ms => new Promise(r => setTimeout(r, ms));

// ---------- étape 1 ----------
test('S1 : les outils de fabrication sont figés et ne voient jamais la clé de publication', () => {
  const tools = JSON.parse(read('build/fabrication/package.json'));
  const lock = JSON.parse(read('build/fabrication/package-lock.json'));
  const { freeze } = require('../scripts/figer-outils');
  const next = freeze(JSON.parse(read('package.json')), tools);
  for (const v of Object.values(Object.assign({}, next.dependencies, next.devDependencies))) assert.match(v, /^\d+\.\d+\.\d+$/, 'version exacte');
  for (const [name, p] of Object.entries(lock.packages)) if (name) assert.ok(p.integrity && /^sha512-/.test(p.integrity), name + ' a son empreinte');
  assert.throws(() => freeze({ dependencies: { autre: '^1.0.0' } }, tools), /manque/);
  const yml = read('.github/workflows/release.yml');
  assert.ok(yml.includes('npm ci --ignore-scripts') && !/npx (--yes|-y)|npm (install|i) /.test(yml.replace(/#.*/g, '')), 'aucune installation « du moment »');
  assert.strictEqual((yml.match(/uses: actions\/checkout/g) || []).length, (yml.match(/persist-credentials: false/g) || []).length);
  // L'étape qui fabrique n'a pas la clé dans son environnement.
  for (const step of yml.split(/\n\s+- (?=name:|uses:)/)) if (/npm ci|electron-builder/.test(step)) assert.ok(!/GH_TOKEN|github\.token|secrets\./.test(step), step.slice(0, 80));
});

test('S2 : les interrupteurs d\'Electron sont fermés dans les fichiers livrés', () => {
  const { SWITCHES } = require('../build/linux-afterpack');
  assert.deepStrictEqual(SWITCHES, { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true });
  assert.match(read('build/linux-afterpack.js'), /addElectronFuses\(context, await p\.generateFuseConfig\(SWITCHES\)\);\s+if \(context\.electronPlatformName !== 'linux'\) return;/, 'Windows et Linux');
});

test('S3 : une erreur d\'un outil de magasin passe par le filtre avant le journal', () => {
  const { hideSecrets, lastLines } = require('../src/core/exec');
  const out = lastLines('ok\nHTTPError: 401 for url https://x.test/t?code=ab12cd34ef56&state=1\nAuthorization: bearer eyJhbGciOi.JIUzI1NiIs.InR5cCI6\n');
  assert.ok(!/ab12cd34ef56|eyJhbGciOi|JIUzI1NiIs/.test(out), out);
  assert.match(out, /401/);
  assert.strictEqual(hideSecrets('OSError: /home/moi/Jeux/Un Jeu/data.pak introuvable'), 'OSError: /home/moi/Jeux/Un Jeu/data.pak introuvable', 'un chemin reste lisible');
  for (const f of ['epic', 'gog', 'amazon']) assert.match(read('src/core/' + f + '.js'), /lastLines/, f);
});

test('B3 : une ligne sans vrai titre (« ★★★ ») est ignorée, le reste de l\'import continue', async () => {
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const { emptyLibrary } = require('../src/core/library');
  const dir = tmp();
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), emptyLibrary), settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau'); }, openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true, emit: () => {}, sleep: async () => {}, enrichDelayMs: 0
  });
  await svc.init();
  const p = svc.csvPreview('Name,Sources\nHades,Steam\n★★★,Steam\nCeleste,Epic\n', 'jeux.csv');
  const r = await svc.csvCommit(p.token, p.mapping, {});
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(svc.getState().games.map(g => g.title).sort(), ['Celeste', 'Hades']);
});

test('B4 : les certificats de l\'ordinateur sont ajoutés à ceux de Node, sans rien désactiver', async () => {
  const { createCerts } = require('../src/core/certs');
  let set = null;
  const tls = { getCACertificates: k => (k === 'system' ? ['B', 'ANTIVIRUS'] : set || ['A', 'B']), setDefaultCACertificates: l => { set = l; } };
  const dir = tmp(), file = path.join(dir, 'certificats.pem');
  const c = createCerts({ tls, file, log: () => {} });
  assert.deepStrictEqual(c.toolEnv(), {});
  assert.strictEqual(c.trust(), 1);
  assert.deepStrictEqual(set, ['A', 'B', 'ANTIVIRUS']);
  assert.strictEqual(await c.retry('404 introuvable'), false);
  assert.strictEqual(await c.retry('SSLError: CERTIFICATE_VERIFY_FAILED'), true, 'un seul nouvel essai');
  assert.strictEqual(await c.retry('SSLError: CERTIFICATE_VERIFY_FAILED'), false);
  assert.deepStrictEqual(c.toolEnv(), { REQUESTS_CA_BUNDLE: file, SSL_CERT_FILE: file });
  assert.match(fs.readFileSync(file, 'utf8'), /ANTIVIRUS/);
  for (const f of ['src/main.js', 'src/core/certs.js', 'src/core/webfetch.js']) assert.ok(!/rejectUnauthorized|NODE_TLS_REJECT/.test(read(f)), f);
});

test('B5 : un jeu abîmé est retiré, les autres restent ; un fichier de la mauvaise forme est remplacé par sa copie', async () => {
  const { repair, emptyLibrary } = require('../src/core/library');
  const lib = { version: 2, games: [{ id: 'a', title: 'Hades', key: 'hades', sources: [] }, null, 5, { title: 'Sans sources' }, { id: 'b', title: '', sources: [] }, { title: 1942, sources: [{ launcher: 'Steam', externalId: 7 }, null] }] };
  assert.strictEqual(repair(lib), 4);
  assert.deepStrictEqual(lib.games.map(g => g.title), ['Hades', '1942']);
  assert.strictEqual(lib.games[1].sources[0].externalId, '7');
  assert.ok(lib.games[1].id && lib.games[1].key);
  const { JsonFile } = require('../src/core/store');
  const dir = tmp(), file = path.join(dir, 'bibliotheque.json');
  fs.writeFileSync(file, '[]');
  fs.writeFileSync(file + '.bak', JSON.stringify({ version: 2, games: [{ id: 'a', title: 'Hades', key: 'hades', sources: [] }] }));
  const s = new JsonFile(file, emptyLibrary);
  const d = await s.load();
  assert.strictEqual(d.games.length, 1, 'la copie est reprise');
  assert.ok(fs.readdirSync(dir).some(f => /corrompu/.test(f)), 'l\'original abîmé est mis de côté');
});

test('B6 (Linux) : un reste de téléchargement de Proton est effacé, pas celui en cours', async () => {
  const proton = require('../src/core/proton');
  const home = tmp();
  fs.mkdirSync(path.join(home, '.local/share/Steam/steamapps'), { recursive: true });
  const real = path.join(home, '.local/share/Steam/compatibilitytools.d');
  for (const n of ['.omni-tmp-1-1', '.omni-tmp-2-2', 'GE-Proton10-1']) fs.mkdirSync(path.join(real, n), { recursive: true });
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(real, '.omni-tmp-1-1'), old, old);
  fs.utimesSync(path.join(real, 'GE-Proton10-1'), old, old);
  assert.strictEqual(await proton.sweep({ home }), 1);
  assert.deepStrictEqual(fs.readdirSync(real).sort(), ['.omni-tmp-2-2', 'GE-Proton10-1']);
});

// ---------- étape 2 ----------
test('B7 : une erreur du système est dite simplement, sans chemin ni nom d\'utilisateur ; un dossier disparu est refait', async () => {
  const { plainError } = require('../src/core/plainerror');
  const e = (code, m) => Object.assign(new Error(m), { code });
  assert.match(plainError(e('ENOSPC', 'ENOSPC: no space left on device, write')), /^Le disque est plein/);
  assert.match(plainError(e('EACCES', 'EACCES: permission denied, open \'/home/moi/x\'')), /^Ce dossier est protégé/);
  for (const c of ['ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EBUSY', 'ENOENT']) assert.ok(!/ENO|EAC|EPERM|\/home/.test(plainError(e(c, c + ': bla, open \'/home/moi/x\''))), c);
  const { JsonFile } = require('../src/core/store');
  const dir = path.join(tmp(), 'Mes Données');
  const s = new JsonFile(path.join(dir, 'reglages.json'), () => ({}));
  await s.load();
  fs.rmSync(dir, { recursive: true, force: true });
  s.data = { a: 1 };
  await s.save();
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'reglages.json'), 'utf8')).a, 1);
});

test('B8 : en anglais, ces phrases ne restent plus en français', () => {
  const I = require('../src/shared/i18n');
  I.register('en-US', require('../src/shared/lang-en'));
  I.setLang('en-US');
  const FR = /[éèàùçêâ]|\b(le|la|les|un|une|dans|ton|tes|sur|pas|jeux?)\b/i;
  for (const t of ['Steam n\'a pas été trouvé sur cet ordinateur. Tu peux indiquer son dossier dans « Options ».', 'Trier par taille sur disque (ordre croissant)', 'Trié par : Temps de jeu ▼', 'Liste des jeux', 'Nouvel essai…',
    'Fenêtre sur l\'écran 1 : Omni redessine ses animations à environ 60 images par seconde, la fréquence de cet écran.', 'Sur quel écran ?', '« Netflix » s\'affichera en plein écran sur celui que tu choisis.', 'Omni est ici']) assert.ok(!FR.test(I.t(t)), I.t(t));
  I.setLang('fr');
});

test('B9 : dans le thème clair, l\'orange et le vert se lisent (4,5 au moins) ; le bouton « Console » a un nom', () => {
  const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const rule = /\.t-clair\{([^}]*)\}/.exec(read('src/renderer/styles.css'))[1];
  const v = n => new RegExp('--' + n + ':(#[0-9A-Fa-f]{6})').exec(rule)[1];
  for (const bg of ['#FFFFFF', '#F0EDF8']) for (const n of ['ok', 'warn']) assert.ok(ratio(v(n), bg) >= 4.5, n + ' sur ' + bg + ' : ' + ratio(v(n), bg).toFixed(2));
  assert.match(read('src/renderer/styles.css'), /\.conn-warn\{color:var\(--warn,/);
  assert.match(read('src/renderer/index.html'), /id="btn-console"[^>]*aria-label="Passer en mode console"/);
});

test('B10 : un magasin silencieux est abandonné ; un téléchargement lent, lui, peut finir', async () => {
  const { createWebFetch, START_MS } = require('../src/core/webfetch');
  assert.ok(START_MS <= 60000);
  const never = (u, i) => new Promise((ok, ko) => i.signal.addEventListener('abort', () => ko(i.signal.reason)));
  await assert.rejects(createWebFetch(never, 40)('https://x.test'), /ne répond pas/);
  const mine = new AbortController();
  setTimeout(() => mine.abort(new Error('annulé')), 10);
  await assert.rejects(createWebFetch(never, 5000)('https://x.test', { signal: mine.signal }), /annulé/);
  // antipub : la limite porte sur l'attente entre deux morceaux
  const { createAdblock } = require('../src/core/antipub');
  const asked = [];
  const body = (n, gap, stop) => ({ getReader() { let i = 0; return { read: () => new Promise((ok, ko) => { stop.addEventListener('abort', () => ko(stop.reason), { once: true }); if (i++ < n) setTimeout(() => ok({ value: Buffer.alloc(10), done: false }), gap); else if (n > 3) ok({ done: true }); }) }; } });
  const go = async n => {
    const lines = [];
    const b = createAdblock({ dir: tmp(), idleMs: 80, log: m => lines.push(m), fetch: async (u, i) => { asked.push(u); return { ok: true, url: u, body: body(n, 30, i.signal) }; } });
    await b.prepare('ublock', { engine: 'gecko', id: 'firefox' });
    await b.wait('ublock', { engine: 'gecko', id: 'firefox' });
    return lines.join('\n');
  };
  assert.match(await go(2), /ne répond plus/, 'bloqué au milieu');
  assert.ok(!/ne répond plus/.test(await go(8)), 'lent mais régulier : 240 ms en tout, avec 80 ms de limite');
});

test('B10 (Linux) : une sortie de jeu énorme ne fige plus Omni ; seules les dernières lignes sont lues', async () => {
  const { createGameOut, gameLines } = require('../src/core/linuxgameout');
  const t = Date.now();
  gameLines('a@'.repeat(500000), '/home/x');
  assert.ok(Date.now() - t < 1000, 'une seule ligne de 1 Mo');
  const home = tmp(), said = [], later = [];
  const g = createGameOut({ env: { APPIMAGE: '/x' }, home, fs: fs.promises, exists: async () => false, exec: async () => ({ code: 1 }), spawn: async () => {}, later: (fn, ms) => later.push([ms, fn]) });
  const run = await g.prepare({ kind: 'umu', path: '/x/umu-run' }, m => said.push(m));
  const dir = path.join(home, '.local/state/omni-gaming'), file = path.join(dir, fs.readdirSync(dir)[0]);
  run.watch('Jeu');
  later.sort((a, b) => a[0] - b[0]);
  fs.appendFileSync(file, 'error: première é\n');
  await later[0][1]();
  fs.appendFileSync(file, 'remplissage é\n'.repeat(250000) + 'error: deuxième\n');
  await later[1][1]();
  fs.appendFileSync(file, 'error: troisième\n');
  await later[2][1]();
  assert.deepStrictEqual(said.filter(l => /error/.test(l)).map(l => l.trim().split('error: ')[1]), ['première é', 'deuxième', 'troisième'], 'chaque ligne une seule fois');
});

test('B10 : un choix de la roue nommé « constructor » n\'est pas pris pour une fonction', () => {
  const page = read('src/renderer/roue/roue.html');
  assert.ok(!/night\.counts\[currentWheel\] \|\| \{\}(?!\)\.reduce)/.test(page.replace(/Object\.values\(night\.counts\[currentWheel\] \|\| \{\}\)/, '')), 'plus de repli sur un objet ordinaire');
  const code = /const NO_COUNT =[\s\S]*?\n\}\n/.exec(page)[0];
  const f = new Function('nightId', code + '; return { emptyNight, readNight, NO_COUNT };')(() => 'n');
  assert.strictEqual(f.emptyNight().counts.constructor, undefined);
  assert.strictEqual(f.NO_COUNT.toString, undefined);
  const n = f.readNight({ id: 'n', counts: { Roue: { constructor: 2 } }, ex: { Roue: ['a'], x: 5 } });
  assert.strictEqual(n.counts.Roue.constructor, 2);
  assert.strictEqual(n.counts.Roue.toString, undefined);
  assert.deepStrictEqual(Object.keys(n.ex), ['Roue']);
});

test('P1 : le classeur de cartes ne laisse plus de minuteur derrière lui', () => {
  const s = read('src/renderer/cartes.js');
  assert.match(s, /if \(!line\.isConnected\) \{ clearInterval\(timer\); return; \}/);
});

// ---------- étape 3 ----------
test('N1, N2 : le code inutile ne revient pas', () => {
  const src = ['src/preload.js', 'src/main.js', 'src/core/service-install.js', 'src/core/gog.js', 'src/core/steamdl.js', 'src/core/uiscale.js', 'src/shared/filter.js', 'src/shared/rarity.js', 'src/shared/sagas.js'].map(read).join('\n');
  for (const n of ['maintainInfo', 'isDlcInfo', 'needsLogin', 'REF_H', 'SAGA_NONE', 'isRarity', 'sagaNameOf']) assert.ok(!src.includes(n), n);
  assert.ok(!/iconbtn/.test(read('src/renderer/console.css')) && !/\.lib-lab\{/.test(read('src/renderer/mosaique.css')));
});

test('N3 : le journal garde les derniers jours au lieu de grossir sans fin', () => {
  const J = require('../src/core/journal');
  const file = path.join(tmp(), 'Mes Données', 'journal.txt');
  let now = new Date(2026, 0, 1, 10);
  const w = J.createWriter({ fs, file, now: () => now });
  w.write('Omni : le dossier est créé s\'il manque');
  for (let d = 0; d < 50; d++) { now = new Date(2026, 0, 1 + d, 10); for (let i = 0; i < 300; i++) w.write('Boutique : ligne assez longue pour remplir le journal, numéro ' + i); }
  assert.ok(fs.statSync(file).size > J.MAX_SIZE);
  J.createWriter({ fs, file, now: () => now }).write('Omni : redémarrage');
  const text = fs.readFileSync(file, 'utf8');
  assert.ok(text.length <= J.KEEP_SIZE + 4000 && text.startsWith(J.BANNER), String(text.length));
  assert.match(text, /jours plus anciens ont été retirés/);
  assert.ok(text.includes('19 février 2026') && !text.includes('1er janvier') && text.includes('redémarrage'));
});

test('N4, N5 : la page des données parle de « Multimédia » ; le robot de visite est gardé, hors des tests et de l\'application', () => {
  const d = read('docs/vos-donnees.md');
  for (const w of ['Multimédia', 'collection-cartes.json', 'AdGuard', 'uBlock Origin', 'certificats.pem']) assert.ok(d.includes(w), w);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts/visite.js')) && !fs.existsSync(path.join(__dirname, 'visite.js')));
  assert.ok(!JSON.parse(read('package.json')).build.files.some(f => /scripts/.test(f)));
});

// ---------- « Multimédia » sur l'écran choisi (demandé pendant la 1.3.12) ----------
const mediaScreen = require('../src/core/mediascreen');
const screensCore = require('../src/core/screens');
const { createMediaService } = require('../src/core/mediaservice');
const DISPLAYS = [
  { id: 11, label: 'DELL', bounds: { x: 0, y: 0, width: 2560, height: 1440 }, size: { width: 2560, height: 1440 }, scaleFactor: 1, displayFrequency: 144 },
  { id: 12, label: 'TV', bounds: { x: 2560, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, scaleFactor: 2, displayFrequency: 60 }
];
const listed = (all, here) => screensCore.describe(all, { hereId: here, primaryId: 11 }).map(s => { const d = all.find(x => x.id === s.id); return Object.assign(s, { display: d, index: all.indexOf(d), bounds: d.bounds, origin: d.bounds }); });

test('écran choisi : la bonne façon pour chaque système', () => {
  const tv = listed(DISPLAYS, 11)[1], chrome = { id: 'chrome', engine: 'chromium' }, fx = { id: 'firefox', engine: 'gecko' };
  const inTv = a => { const [x, y] = /--window-position=(-?\d+),(-?\d+)/.exec(a.join(' ')).slice(1).map(Number); return x >= 2560 && x < 4480 && y >= 0 && y < 1080; };
  const win = mediaScreen.plan(chrome, tv, { platform: 'win32', env: {} });
  assert.ok(win.how === 'window' && inTv(win.args) && !win.args.some(a => /ozone/.test(a)) && !win.flatpak.length);
  const gnome = mediaScreen.plan(chrome, tv, { platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' } });
  assert.ok(gnome.how === 'window' && inTv(gnome.args) && gnome.args.includes('--ozone-platform=x11') && gnome.flatpak.includes('--socket=x11'));
  const gfx = mediaScreen.plan(fx, tv, { platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' } });
  assert.deepStrictEqual(gfx.args, ['--kiosk-monitor', '1']);
  assert.strictEqual(gfx.env.MOZ_ENABLE_WAYLAND, '0');
  assert.ok(gfx.flatpak.includes('--env=MOZ_ENABLE_WAYLAND=0'));
  assert.strictEqual(mediaScreen.plan(chrome, tv, { platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' }, kde: true }).how, 'kwin');
  assert.strictEqual(mediaScreen.plan(chrome, tv, { platform: 'linux', env: { XDG_SESSION_TYPE: 'wayland' } }).how, 'none', 'sans X11 : le bureau décide');
  assert.ok(!mediaScreen.plan(chrome, tv, { platform: 'linux', env: { XDG_SESSION_TYPE: 'x11', DISPLAY: ':0' } }).args.some(a => /ozone/.test(a)));
  // la fenêtre remplit-elle l'écran ? (quelques points d'écart permis)
  const area = { x: 2560, y: 0, width: 1920, height: 1080 };
  assert.ok(mediaScreen.covers(area, { x: 2559, y: -1, width: 1921, height: 1081 }));
  assert.ok(!mediaScreen.covers(area, { x: 0, y: 0, width: 2560, height: 1440 }), 'l\'autre écran');
  assert.ok(!mediaScreen.covers(area, { x: 2700, y: 100, width: 1400, height: 800 }), 'pas en plein écran');
  assert.ok(mediaScreen.onScreen(area, { x: 2700, y: 100, width: 1400, height: 800 }) && !mediaScreen.onScreen(area, { x: 0, y: 0, width: 2560, height: 1440 }));
  // Firefox sous Windows : la place est écrite dans le profil d'Omni, sans perdre le reste du fichier
  const f = JSON.parse(mediaScreen.firefoxPlace('{"autre":{"a":{"b":"1"}}}', mediaScreen.plan(fx, tv, { platform: 'win32', env: {} })));
  assert.strictEqual(f.autre.a.b, '1');
  assert.strictEqual(f['chrome://browser/content/browser.xhtml']['main-window'].screenX, '2752');
  assert.ok(mediaScreen.firefoxPlace('pas du json', win).includes('screenX'));
});

test('KDE : seule la fenêtre au titre provisoire est déplacée, sur le n-ième écran de gauche à droite', () => {
  const { screenScript } = require('../src/core/kdefront');
  const run = six => {
    const moved = [], outs = [{ name: 'droite', geometry: { x: 1920, y: 0 } }, { name: 'gauche', geometry: { x: 0, y: 0 } }];
    const list = [{ caption: 'Omni Gaming' }, { caption: 'omni-abc123-2 — Mozilla Firefox' }, { caption: null }];
    const workspace = six ? { windowList: () => list, screens: outs, sendClientToScreen: (w, o) => moved.push([w.caption, o.name]) }
      : { clientList: () => list, numScreens: 2, currentDesktop: 1, clientArea: (a, i) => outs[i].geometry, sendClientToScreen: (w, i) => moved.push([w.caption, outs[i].name]) };
    new Function('workspace', 'KWin', screenScript('omni-abc123-2', 2))(workspace, { ScreenArea: 7 });
    return moved;
  };
  for (const six of [true, false]) assert.deepStrictEqual(run(six), [['omni-abc123-2 — Mozilla Firefox', 'droite']], six ? 'Plasma 6' : 'Plasma 5');
  assert.throws(() => screenScript('x"; mal()', 1), /refusée/);
});

// Un faux navigateur : le service reçoit le vrai chemin d'ouverture, sans rien lancer.
function service(displays, here, extra) {
  const cmds = [], events = [], pilots = [];
  const store = { data: { setup: true, adblock: 'none', browser: 'chrome' }, load: async () => store.data, save: async () => {} };
  const svc = createMediaService(Object.assign({
    platform: 'win32', userData: 'C:\\omni', home: 'C:\\Users\\x', env: {}, exists: async f => /chrome\.exe$/i.test(f), exec: async () => ({ code: 0, stdout: '' }),
    spawn: (f, a) => { cmds.push(a); const c = new EventEmitter(); c.pid = 4321; c.kill = () => {}; return c; }, fs: { promises: { mkdir: async () => {}, readFile: async () => { throw new Error('absent'); }, writeFile: async () => {}, rm: async () => {} } },
    store, keys: { send: async () => true, now: async () => null }, log: () => {}, emit: e => events.push(e), lang: () => 'fr', screens: () => listed(displays(), here()),
    createPilot: o => { const p = { o, hidden: 0, start: async () => { o.launch([], true); return { mode: 'pipe' }; }, close: async () => {}, hide: async () => { p.hidden++; return true; }, show: async () => true, running: () => true, pid: () => 4321 }; pilots.push(p); return p; }
  }, extra || {}));
  return { svc, cmds, events, pilots, store };
}

test('plusieurs écrans : la question est posée à chaque lancement, et le dernier choix est proposé', async () => {
  let all = DISPLAYS;
  const s = service(() => all, () => 11);
  const q = await s.svc.open('netflix', {});
  assert.ok(q.pick && !q.ok && q.name === 'Netflix' && q.last === 0);
  assert.deepStrictEqual(q.screens.map(x => [x.id, x.number, x.width, x.here]), [[11, 1, 2560, true], [12, 2, 3840, false]]);
  assert.ok(!('display' in q.screens[0]), 'rien de plus que ce que la fenêtre affiche');
  assert.strictEqual(s.cmds.length, 0, 'rien ne s\'ouvre avant la réponse');
  const r = await s.svc.open('netflix', { screen: 12 });
  assert.ok(r.ok && r.piloted);
  assert.ok(s.cmds[0].some(a => /^--window-position=27\d\d,/.test(a)), s.cmds[0].join(' '));
  assert.deepStrictEqual(s.pilots[0].o.place.area, { x: 2560, y: 0, width: 1920, height: 1080 });
  // déjà ouverte : on y retourne sans question
  assert.ok((await s.svc.open('netflix', {})).resumed);
  // « Select » maintenu : la page est sur l'autre écran, elle reste visible
  await s.pilots[0].o.onEvent('home', '');
  assert.strictEqual(s.pilots[0].hidden, 0);
  assert.ok(s.events.some(e => e.type === 'home'));
  await s.svc.close();
  assert.strictEqual((await s.svc.open('spotify', {})).last, 12, 'le dernier écran choisi');
  // écran débranché entre la question et la réponse
  assert.match((await s.svc.open('spotify', { screen: 99 })).message, /plus branché/);
  // un seul écran : comme avant, sans question ni option en plus
  all = DISPLAYS.slice(0, 1);
  const one = await s.svc.open('netflix', {});
  assert.ok(one.ok && !one.pick);
  assert.ok(!s.cmds[s.cmds.length - 1].some(a => /window-position|ozone/.test(a)));
  assert.strictEqual(s.pilots[s.pilots.length - 1].o.place, null);
});

test('même écran qu\'Omni : la page est réduite comme avant ; la connexion s\'ouvre là où est Omni', async () => {
  const s = service(() => DISPLAYS, () => 12);
  assert.ok((await s.svc.open('netflix', { screen: 12 })).ok);
  await s.pilots[0].o.onEvent('home', '');
  assert.strictEqual(s.pilots[0].hidden, 1);
  await s.svc.close();
  const r = await s.svc.open('netflix', { login: true });
  assert.ok(r.ok && r.login && !r.pick);
  assert.ok(s.cmds[s.cmds.length - 1].some(a => /^--window-position=27\d\d,/.test(a)));
});

test('un bureau qui refuse : la page s\'ouvre quand même et Omni dit comment la déplacer', async () => {
  const s = service(() => DISPLAYS, () => 11);
  await s.svc.open('netflix', { screen: 12 });
  await s.pilots[0].o.onEvent('placed', false);
  assert.ok(s.events.some(e => e.type === 'screen'));
  assert.match(read('src/renderer/media.js'), /ev\.type === 'screen'\) toast\('Ton bureau a choisi/);
  // une vraie page : la place est réglée avant que la plateforme soit demandée, et jamais sans limite de temps
  assert.match(read('src/core/mediapilot.js'), /if \(o\.place\) emit\('placed', await atMost\(settle\(info\.targetId, s\)\.catch\(\(\) => false\), 6000\) === true\);\s+const go = /);
  assert.match(read('src/core/mediabidi.js'), /if \(o\.place\) emit\('placed', await atMost\(settle\(\)\.catch\(\(\) => false\), 14000\) === true\);/);
  await wait(0);
});

test('Linux : si le mode X11 manque, la page s\'ouvre quand même, sans choisir l\'écran', async () => {
  const tries = [];
  const s = service(() => DISPLAYS, () => NaN, {
    platform: 'linux', userData: '/omni', home: '/home/x', env: { XDG_SESSION_TYPE: 'wayland', DISPLAY: ':0' }, binDirs: ['/usr/bin'], exists: async f => f === '/usr/bin/google-chrome',
    createPilot: o => ({ start: async () => { tries.push(!!o.place); o.launch([], true); if (o.place) throw new Error('le navigateur n\'a pas répondu'); return { mode: 'pipe' }; }, close: async () => {}, running: () => true, pid: () => 1 })
  });
  const r = await s.svc.open('netflix', { screen: 12 });
  assert.ok(r.ok, r.message);
  assert.deepStrictEqual(tries, [true, false]);
  assert.ok(s.cmds[0].includes('--ozone-platform=x11') && !s.cmds[1].some(a => /ozone|window-position/.test(a)));
  assert.ok(s.events.some(e => e.type === 'screen'), 'Omni dit comment déplacer la page');
});

test('Windows : une page restée visible sur l\'autre écran reprend la main (assistant du premier plan)', async () => {
  const { createWinFront, SCRIPT } = require('../src/core/winfront');
  assert.ok(SCRIPT.includes("$line.StartsWith('P ')") && !/Stop-Process|Remove-Item|Invoke-/.test(SCRIPT));
  const sent = [];
  const child = new EventEmitter();
  child.stdin = Object.assign(new EventEmitter(), { write: l => sent.push(l), end: () => {} });
  child.stdout = new EventEmitter();
  const f = createWinFront({ dir: 'C:\\omni', fs: { writeFile: async () => {} }, spawn: () => child, handle: () => Buffer.from([1, 0, 0, 0]), later: () => 0 });
  await f.raise(4321);
  await f.raise('x; mal');
  await f.front();
  assert.deepStrictEqual(sent, ['P 4321\n', '1\n']);
});

test('version : le numéro est le même partout', () => {
  const v = require('../package.json').version;
  assert.match(v, /^1\.3\.12$|^1\.[4-9]\.\d+$|^1\.3\.(1[3-9]|[2-9]\d)$|^2\.\d+\.\d+$/);
});
