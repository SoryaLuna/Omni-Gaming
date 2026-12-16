'use strict';
// 0.40.3 : éteindre / redémarrer avec le choix du mode (console ou bureau) du prochain démarrage.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const power = require('../src/core/power');
const nextstart = require('../src/core/nextstart');

const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const WIN = { platform: 'win32', execPath: 'C:\\Omni\\Omni Gaming.exe', appPath: 'C:\\x', defaultApp: false };

test('Windows : éteindre ou redémarrer sans choix de mode ne touche à rien d\'autre', () => {
  assert.deepStrictEqual(power.powerCommand('shutdown', WIN).steps, [{ file: 'shutdown.exe', args: ['/s', '/t', '0'] }]);
  assert.deepStrictEqual(power.powerCommand('restart', WIN).steps, [{ file: 'shutdown.exe', args: ['/r', '/t', '0'] }]);
});

test('Windows : le mode choisi est écrit dans RunOnce (une seule fois) avant l\'extinction ou le redémarrage', () => {
  const c = power.powerCommand('shutdown', Object.assign({ startMode: 'console' }, WIN));
  assert.strictEqual(c.steps.length, 2);
  assert.strictEqual(c.steps[0].file, 'reg.exe');
  assert.ok(c.steps[0].args.includes(power.RUN_ONCE_KEY));
  assert.strictEqual(c.steps[0].args[c.steps[0].args.indexOf('/d') + 1], '"C:\\Omni\\Omni Gaming.exe" --omni-console');
  assert.deepStrictEqual(c.steps[1], { file: 'shutdown.exe', args: ['/s', '/t', '0'] });
  const b = power.powerCommand('restart', Object.assign({ startMode: 'bureau' }, WIN));
  assert.strictEqual(b.steps[0].args[b.steps[0].args.indexOf('/d') + 1], '"C:\\Omni\\Omni Gaming.exe" --omni-bureau');
  assert.deepStrictEqual(b.steps[1], { file: 'shutdown.exe', args: ['/r', '/t', '0'] });
});

test('l\'ancien nom « restartConsole » marche encore (redémarrer + mode console)', () => {
  const c = power.powerCommand('restartConsole', WIN);
  assert.strictEqual(c.steps[0].args[c.steps[0].args.indexOf('/d') + 1], '"C:\\Omni\\Omni Gaming.exe" --omni-console');
  assert.deepStrictEqual(c.steps[1].args, ['/r', '/t', '0']);
});

test('refus : action inconnue, chemin illisible, guillemet dans le chemin, système inconnu', () => {
  assert.strictEqual(power.powerCommand('format-c', WIN).ok, false);
  assert.strictEqual(power.powerCommand('restart', { platform: 'win32', execPath: '', startMode: 'console' }).ok, false);
  assert.strictEqual(power.powerCommand('restart', { platform: 'win32', execPath: 'C:\\a"b\\e.exe', startMode: 'bureau' }).ok, false);
  assert.strictEqual(power.powerCommand('shutdown', { platform: 'darwin' }).ok, false);
  assert.strictEqual(power.powerCommand('shutdown', Object.assign({ startMode: 'n-importe-quoi' }, WIN)).steps.length, 1, 'un mode inconnu est ignoré');
});

test('Linux : sans choix, systemctl seul ; avec choix, un fichier de démarrage « une seule fois » écrit avant, à retirer si ça échoue', () => {
  const o = { platform: 'linux', home: '/home/marie', env: {}, appImage: '/home/marie/.local/share/omni-gaming/OmniGaming.AppImage' };
  assert.deepStrictEqual(power.powerCommand('shutdown', o).steps, [{ file: 'systemctl', args: ['poweroff'] }]);
  assert.strictEqual(power.powerCommand('shutdown', o).once, undefined);
  const r = power.powerCommand('restart', Object.assign({ startMode: 'console' }, o));
  assert.deepStrictEqual(r.steps, [{ file: 'systemctl', args: ['reboot'] }]);
  assert.strictEqual(r.once.file, '/home/marie/.config/autostart/' + power.ONCE_FILE);
  assert.match(r.once.content, /^Exec="\/home\/marie\/\.local\/share\/omni-gaming\/OmniGaming\.AppImage" "--omni-console"$/m);
  assert.match(r.once.content, /X-GNOME-Autostart-enabled=true/);
  const b = power.powerCommand('shutdown', Object.assign({ startMode: 'bureau' }, o));
  assert.match(b.once.content, /"--omni-bureau"/);
  assert.strictEqual(power.powerCommand('restart', { platform: 'linux', startMode: 'console', env: {} }).ok, false, 'pas de dossier personnel : refusé, rien n\'est préparé');
});

test('Linux : XDG_CONFIG_HOME est respecté ; chemin relatif refusé ; aucune injection par un retour à la ligne', () => {
  const r = power.powerCommand('restart', { platform: 'linux', startMode: 'console', env: { XDG_CONFIG_HOME: '/cfg' }, home: '/h', appImage: '/h/x.AppImage' });
  assert.strictEqual(r.once.file, '/cfg/autostart/' + power.ONCE_FILE);
  assert.strictEqual(power.powerCommand('restart', { platform: 'linux', startMode: 'console', env: {}, home: '/h', appImage: 'relatif.AppImage' }).ok, false);
  assert.strictEqual(power.powerCommand('restart', { platform: 'linux', startMode: 'console', env: {}, home: '/h', appImage: '/h/x\nExec=evil.AppImage' }).ok, false);
});

test('lecture de la ligne de commande : console, bureau, aucun ; le bureau gagne si les deux sont là', () => {
  assert.strictEqual(power.modeFromArgv(['omni', '--omni-console']), 'console');
  assert.strictEqual(power.modeFromArgv(['omni', '--omni-bureau']), 'bureau');
  assert.strictEqual(power.modeFromArgv(['omni', '--omni-console', '--omni-bureau']), 'bureau');
  assert.strictEqual(power.modeFromArgv(['omni']), '');
  assert.strictEqual(power.modeFromArgv(null), '');
});

test('fichier « prochain démarrage » : écrit, lu une seule fois (puis effacé), périmé au bout de 3 jours, abîmé = ignoré et effacé', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-next-'));
  const t0 = 1_800_000_000_000;
  assert.strictEqual(nextstart.write(dir, 'console', t0, fs).ok, true);
  assert.deepStrictEqual(nextstart.read(dir, t0 + 60_000, fs), { mode: 'console', at: t0 });
  assert.deepStrictEqual(nextstart.take(dir, t0 + 60_000, fs), { mode: 'console', at: t0 });
  assert.strictEqual(nextstart.take(dir, t0 + 60_000, fs), null, 'déjà lu : plus rien');
  nextstart.write(dir, 'bureau', t0, fs);
  assert.strictEqual(nextstart.take(dir, t0 + 3 * 24 * 3600 * 1000 + 1, fs), null, 'périmé');
  assert.ok(!fs.existsSync(nextstart.file(dir)), 'le fichier périmé disparaît aussi');
  fs.writeFileSync(nextstart.file(dir), '{pas du json');
  assert.strictEqual(nextstart.take(dir, t0, fs), null);
  assert.ok(!fs.existsSync(nextstart.file(dir)));
  nextstart.write(dir, 'console', t0 + 10 * 24 * 3600 * 1000, fs);
  assert.strictEqual(nextstart.take(dir, t0, fs), null, 'daté du futur (horloge changée) : ignoré');
  assert.strictEqual(nextstart.write(dir, 'autre', t0, fs).ok, false);
});

test('main.js : le mode demandé par le redémarrage passe avant le réglage « démarrer en mode console » ; second lancement pris en compte ; fichier unique retiré', () => {
  const m = read('src/main.js');
  assert.match(m, /uiMode = START_MODE === 'bureau' \? 'bureau' : \(service\.settings\.consoleAutoStart \|\| START_MODE === 'console' \? 'console' : 'bureau'\)/);
  assert.match(m, /app\.on\('second-instance', \(_event, argv\)/);
  assert.match(m, /demandé par le redémarrage : ' \+ \(mode \? 'oui' : 'non'\)/);
  assert.match(m, /webContents\.send\('uimode'/);
  assert.match(m, /removeOnceEntry\(\);/);
  assert.match(m, /startDesktop: START_MODE === 'bureau'/);
  assert.match(m, /setAlwaysOnTop\(true, 'screen-saver'\)/);
  assert.match(m, /setTimeout\(\(\) => \{ try \{ if \(win && !win\.isDestroyed\(\)\) win\.setAlwaysOnTop\(false\)/, 'l\'avant-plan forcé ne dure que quelques secondes');
  assert.match(read('src/preload.js'), /api\.onUiMode/);
  assert.match(read('src/renderer/app.js'), /onUiMode\(\(p\) =>/);
  assert.match(read('src/renderer/app.js'), /!S\.startDesktop && \(S\.settings\.consoleAutoStart \|\| S\.startConsole\)/);
});

test('main.js : si l\'extinction échoue, tout ce qui avait été préparé est défait (RunOnce, fichier Linux, fichier daté)', () => {
  const m = read('src/main.js');
  const i = m.indexOf("on('powerAction'");
  const block = m.slice(i, m.indexOf("on('copyText'", i));
  assert.match(block, /power\.cancelRunOnce\(process\.platform\)/);
  assert.match(block, /nextstart\.clear\(nextStartDir, fs\)/);
  assert.match(block, /fs\.unlinkSync\(plan\.once\.file\)/);
  assert.match(block, /nextstart\.write\(nextStartDir, mode/);
});

test('console : la fenêtre « Éteindre / Redémarrer » a deux grandes cartes, mémorise le dernier choix, se lit à la manette (boutons) et son style est dans dock.css', () => {
  const con = read('src/renderer/console.js');
  const i = con.indexOf('function askPowerMode');
  const body = con.slice(i, con.indexOf('function closeGuide', i));
  assert.match(body, /'Au prochain démarrage, Omni Gaming s\\'ouvrira en :'/);
  assert.match(body, /card\('console', 'pad', 'Mode console'/);
  assert.match(body, /card\('bureau', 'monitor', 'Mode bureau'/);
  assert.match(body, /'Dernier choix'/);
  assert.match(body, /'Ce choix ne vaut que pour le prochain démarrage\. Ensuite, tout redevient normal\.'/);
  assert.match(body, /buttons: \[\{ label: 'Annuler' \}\]/);
  assert.match(body, /consoleNextMode/);
  assert.match(body, /runPower\(kind, mode\)/);
  assert.match(body, /focusEl\(\$\('#pw-' \+ last\)\)/, 'la dernière carte est présélectionnée');
  const dock = read('src/renderer/dock.css');
  assert.match(dock, /\.pw-cards\{display:grid;grid-template-columns:1fr 1fr/);
  assert.match(dock, /\.pw-card\.last\{border-color:var\(--accent\)\}/);
  assert.ok(!/pw-card/.test(read('src/renderer/console.css')), 'console.css reste inchangé');
});

test('réglage « consoleNextMode » : console par défaut, seules les deux valeurs connues sont acceptées', async () => {
  const { Service } = require('../src/core/service');
  const { JsonFile } = require('../src/core/store');
  const lib = require('../src/core/library');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-next-set-'));
  const svc = new Service({ libraryFile: new JsonFile(path.join(dir, 'l.json'), lib.emptyLibrary), settingsFile: new JsonFile(path.join(dir, 's.json'), () => ({})), platform: 'win32', log: () => {}, emit: () => {} });
  await svc.init();
  assert.strictEqual(svc.settings.consoleNextMode, 'console');
  await svc.saveSettings({ consoleNextMode: 'bureau' });
  assert.strictEqual(svc.settings.consoleNextMode, 'bureau');
  await svc.saveSettings({ consoleNextMode: 'autre' });
  assert.strictEqual(svc.settings.consoleNextMode, 'bureau');
});
