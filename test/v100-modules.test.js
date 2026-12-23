'use strict';
// 1.0 : accueil (quand il s'affiche), batterie, styles d'icônes, filtre « Logiciel », favoris en premier, tri du tableau, sauvegarde du réglage « logiciel ».
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');

const onb = require('../src/core/onboarding');
const battery = require('../src/core/battery');
const iconpack = require('../src/shared/iconpack');
const F = require('../src/shared/filter');
const backup = require('../src/core/backup');
const { Service } = require('../src/core/service');
const { JsonFile } = require('../src/core/store');
const lib = require('../src/core/library');

// ---------- accueil ----------
test('accueil : première installation = affiché ; la 0.40.3 qui passe à la 1.0 = affiché une fois ; jamais deux fois ; la 1.1 ne le montre pas à ceux qui l\'ont vu ou fermé', () => {
  let s = onb.prepare(undefined, '1.0.0');
  assert.ok(onb.isPending(s, '1.0.0'), 'première installation de la 1.0');
  s = onb.apply(s, { step: 2, mode: 'console', accounts: false }, '1.0.0');
  assert.deepEqual([s.step, s.mode, s.accounts], [2, 'console', false]);
  assert.ok(onb.isPending(onb.prepare(s, '1.0.1'), '1.0.1'), 'fermé en route : revient dans la même version majeure.mineure');
  assert.ok(!onb.isPending(onb.prepare(s, '1.1.0'), '1.1.0'), 'fermé sans terminer en 1.0 : ne revient pas en 1.1');
  const done = onb.apply(s, { done: true }, '1.0.0');
  assert.equal(done.v, onb.VERSION);
  assert.ok(!onb.isPending(done, '1.0.0') && !onb.isPending(onb.prepare(done, '1.1.0'), '1.1.0'), 'terminé : plus jamais');
  assert.ok(onb.isPending(onb.prepare(undefined, '1.1.0'), '1.1.0'), 'première installation de la 1.1 : montré');
  const redo = onb.apply(done, { restart: true }, '1.0.0');
  assert.ok(onb.isPending(redo, '1.0.0'), '« Revoir l\'écran de bienvenue »');
});

test('accueil : état abîmé ou valeurs absurdes = valeurs sûres ; rien d\'autre que étape, mode, comptes, fin n\'est accepté', () => {
  const c = onb.clean({ v: 'x', startedIn: 5, startedFor: -3, step: 99, mode: 'pirate', accounts: 'oui', extra: { a: 1 } });
  assert.deepEqual(c, { v: 0, startedIn: '', startedFor: 0, testSeen: '', step: onb.LAST_STEP, mode: 'desktop', accounts: null });
  assert.deepEqual(onb.clean(null), { v: 0, startedIn: '', startedFor: 0, testSeen: '', step: 0, mode: 'desktop', accounts: null });
  const s = onb.apply(onb.prepare(undefined, '1.0.0'), { step: -5, mode: 'x', accounts: 'x', done: 'oui', v: 99, startedIn: 'z', evil: true }, '1.0.0');
  assert.equal(s.step, 0); assert.equal(s.v, 0); assert.equal(s.mode, 'desktop'); assert.equal(s.accounts, null); assert.equal(s.startedIn, '1.0.0');
  assert.ok(!('evil' in s));
  assert.equal(onb.majorMinor('1.0.3'), '1.0'); assert.equal(onb.majorMinor('n\'importe quoi'), '');
});

// ---------- batterie ----------
test('batterie : Linux = une vraie batterie du PC (pas une manette ni une souris) ; Windows = le service WMI ; en cas de doute, pas d\'indicateur', async () => {
  const mkfs = (files) => ({
    readdir: async (d) => { if (d !== '/sys/class/power_supply') throw new Error('non'); return Object.keys(files).map(k => k.split('/')[0]).filter((v, i, a) => a.indexOf(v) === i); },
    readFile: async (f) => { const k = f.replace('/sys/class/power_supply/', ''); if (!(k in files)) throw new Error('absent'); return files[k]; }
  });
  assert.equal(await battery.hasBattery(Object.assign({ platform: 'linux' }, mkfs({ 'BAT0/type': 'Battery\n', 'AC/type': 'Mains\n' }))), true);
  assert.equal(await battery.hasBattery(Object.assign({ platform: 'linux' }, mkfs({ 'AC/type': 'Mains\n' }))), false, 'PC fixe');
  assert.equal(await battery.hasBattery(Object.assign({ platform: 'linux' }, mkfs({ 'hid-1/type': 'Battery\n', 'hid-1/scope': 'Device\n' }))), false, 'manette : pas la batterie du PC');
  assert.equal(await battery.hasBattery({ platform: 'linux', readdir: async () => { throw new Error('pas de /sys'); }, readFile: async () => '' }), false);
  const ok = out => ({ platform: 'win32', exec: async () => ({ code: 0, stdout: out }) });
  assert.equal(await battery.hasBattery(ok('1\r\n')), true);
  assert.equal(await battery.hasBattery(ok('0\r\n')), false);
  assert.equal(await battery.hasBattery(ok('')), false);
  assert.equal(await battery.hasBattery({ platform: 'win32', exec: async () => ({ code: 1, stdout: '1' }) }), false);
  assert.equal(await battery.hasBattery({ platform: 'win32', exec: async () => { throw new Error('PowerShell absent'); } }), false);
  assert.equal(await battery.hasBattery({ platform: 'darwin' }), false);
  assert.ok(!/Remove|Set-|Stop-|New-|Invoke-/.test(battery.SCRIPT), 'lecture seule');
});

// ---------- styles d'icônes ----------
test('icônes : trois styles, « classic » = rien de changé, un style inconnu retombe sur le style par défaut, chaque dessin est une chaîne SVG sûre', () => {
  assert.deepEqual(iconpack.STYLES, ['ps5', 'xbox', 'classic']);
  assert.equal(iconpack.normalizeStyle('xbox'), 'xbox');
  assert.equal(iconpack.normalizeStyle('n\'importe quoi'), iconpack.DEFAULT_STYLE);
  assert.equal(iconpack.normalizeStyle(undefined), iconpack.DEFAULT_STYLE);
  assert.equal(iconpack.inner('classic', 'home'), null);
  assert.equal(iconpack.inner('ps5', 'icône-inconnue'), null);
  let n = 0;
  for (const st of ['ps5', 'xbox']) for (const name of Object.keys(iconpack.ALIASES)) {
    const d = iconpack.inner(st, name);
    if (d === null) continue;
    n++;
    assert.ok(typeof d === 'string' && d.length > 10 && d.length < 4000, st + ' ' + name);
    assert.ok(!/<script|on\w+\s*=|javascript:|<foreignObject|href=/i.test(d), st + ' ' + name + ' : rien d\'actif dans un dessin');
    assert.ok(/^(<(path|circle|rect|ellipse|g|line|polygon|polyline)\b[^>]*\/?>(<\/g>)?\s*)+$/.test(d.replace(/<\/g>/g, '')) || /^</.test(d), st + ' ' + name);
  }
  assert.ok(n > 30, 'les deux styles dessinent la plupart des icônes');
});

// ---------- filtre « Logiciel » et favoris ----------
test('logiciel : choix manuel d\'abord, sinon le genre (l\'« Éducation » n\'en fait pas un logiciel) ; le filtre « Logiciel seulement » suit', () => {
  const G = (o) => Object.assign({ id: 'x', title: 'Titre', genres: [], sources: [], launchers: [] }, o);
  assert.equal(F.isSoftware(G({ genres: ['Utilities'] })), true);
  assert.equal(F.isSoftware(G({ genres: ['Utilitaires'] })), true);
  assert.equal(F.isSoftware(G({ genres: ['Video Production'] })), true);
  assert.equal(F.isSoftware(G({ genres: ['Education'] })), false);
  assert.equal(F.isSoftware(G({ genres: ['Action'] })), false);
  assert.equal(F.isSoftware(G({ genres: ['Utilities'], software: false })), false, 'choix manuel « ce n\'est pas un logiciel »');
  assert.equal(F.isSoftware(G({ genres: ['Action'], software: true })), true, 'choix manuel « c\'est un logiciel »');
  assert.equal(F.isSoftware(G({})), false);
  const games = [G({ id: 'a', title: 'A', genres: ['Action'] }), G({ id: 'b', title: 'B', genres: ['Utilities'] }), G({ id: 'c', title: 'C', software: true })];
  const f = Object.assign(F.blankFilter(), { softwareOnly: true });
  assert.deepEqual(F.apply(games, f).map(g => g.id).sort(), ['b', 'c']);
  assert.equal(F.activeCount(f), 1);
});

test('favoris : toujours en premier, quel que soit le tri, et l\'ordre du tri reste le même à l\'intérieur de chaque groupe', () => {
  const G = (id, title, fav, hours) => ({ id, title, favorite: fav, genres: [], sources: [{ launcher: 'Steam', hours }], launchers: ['Steam'] });
  const games = [G('1', 'Alpha', false, 50), G('2', 'Bravo', true, 5), G('3', 'Charlie', false, 10), G('4', 'Delta', true, 20), G('5', 'Echo', false, 1)];
  for (const sort of ['title', 'hours']) {
    const out = F.apply(games, Object.assign(F.blankFilter(), { sort }));
    const flags = out.map(g => !!g.favorite);
    assert.deepEqual(flags, [true, true, false, false, false], 'favoris d\'abord (tri ' + sort + ') : ' + out.map(g => g.id));
  }
  const byTitle = F.apply(games, Object.assign(F.blankFilter(), { sort: 'title' })).map(g => g.title);
  assert.deepEqual(byTitle, ['Bravo', 'Delta', 'Alpha', 'Charlie', 'Echo']);
});

// ---------- tri du tableau « Détail » : réglage vérifié ----------
async function makeService(settingsObj) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ludo-v100m-'));
  if (settingsObj) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(settingsObj));
  const svc = new Service({
    libraryFile: new JsonFile(path.join(dir, 'library.json'), lib.emptyLibrary),
    settingsFile: new JsonFile(path.join(dir, 'settings.json'), () => ({})),
    fetchImpl: async () => { throw new Error('pas de réseau dans ce test'); },
    openExternal: async () => {}, spawnDetached: async () => {}, fileExists: async () => true,
    sleep: async () => {}, enrichDelayMs: 0, achDelayMs: 0, achAfterGameMs: -1, emit: () => {}, log: () => {}
  });
  await svc.init();
  return { svc, dir };
}

test('tableau Détail : seul « colonne:sens » connu est gardé (réglage envoyé ou fichier abîmé) ; la langue inconnue est refusée', async () => {
  const { svc, dir } = await makeService();
  await svc.saveSettings({ tableSort: 'hours:desc' });
  assert.equal(svc.settings.tableSort, 'hours:desc');
  for (const bad of ['hours', 'hours:up', 'pirate:asc', '../../etc:asc', 'title:asc;rm', 42, null, {}]) {
    await svc.saveSettings({ tableSort: bad });
    assert.ok(svc.settings.tableSort === undefined || /^(title|hours|last|size|ach|genre|release):(asc|desc)$/.test(svc.settings.tableSort), 'refusé : ' + JSON.stringify(bad));
  }
  await svc.saveSettings({ tableSort: 'title:asc' });
  await svc.saveSettings({ lang: 'klingon' });
  assert.notEqual(svc.settings.lang, 'klingon');
  await svc.saveSettings({ lang: 'en-US' });
  assert.equal(svc.settings.lang, 'en-US');
  fs.rmSync(dir, { recursive: true, force: true });
  const b = await makeService({ tableSort: 'rm -rf:asc', lang: 'zz' });
  assert.equal(b.svc.settings.tableSort, undefined, 'fichier abîmé : réglage retiré');
  assert.equal(b.svc.settings.lang, 'fr', 'langue inconnue : français');
  fs.rmSync(b.dir, { recursive: true, force: true });
});

// ---------- sauvegarde : « C'est un logiciel » ----------
test('sauvegarde : le choix « C\'est un logiciel » (vrai ou faux) est exporté et restauré ; une valeur qui n\'est pas un booléen est ignorée', async () => {
  const NOW = '2026-12-17T10:00:00.000Z';
  const mk = () => lib.emptyLibrary();
  const A = mk();
  const t = lib.upsert(A, { title: 'Un Outil', launcher: 'Steam', externalId: '1', installed: false });
  const j = lib.upsert(A, { title: 'Un Vrai Jeu', launcher: 'Steam', externalId: '2', installed: false });
  const x = lib.upsert(A, { title: 'Valeur Bizarre', launcher: 'Steam', externalId: '3', installed: false });
  t.game.software = true; t.game.favorite = true;
  j.game.software = false; j.game.favorite = true;
  x.game.software = 'oui'; x.game.favorite = true;
  const buf = backup.buildZip({ library: A, settings: {}, authFiles: [], now: new Date(NOW), appVersion: '1.0.0', parts: ['gameSettings'] });
  const opened = backup.inspect(buf);
  const B = mk();
  for (const g of [t, j, x]) lib.upsert(B, { title: g.game.title, launcher: 'Steam', externalId: g.game.sources[0].externalId, installed: false });
  const res = await backup.apply(opened, ['gameSettings'], { library: B, now: NOW }, { fileExists: async () => true });
  assert.ok(res && res.summary, 'la restauration rend un résumé');
  const by = title => B.games.find(g => g.title === title);
  assert.equal(by('Un Outil').software, true, 'vrai : restauré');
  assert.equal(by('Un Vrai Jeu').software, false, 'faux : restauré aussi');
  assert.notEqual(by('Valeur Bizarre').software, 'oui', 'une valeur qui n\'est pas un booléen n\'est pas copiée');
  assert.ok(by('Un Outil').favorite && by('Un Vrai Jeu').favorite, 'le reste du réglage suit');
});
