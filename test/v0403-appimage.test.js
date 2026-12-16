'use strict';
// 0.40.3 : adresse stable de l'AppImage (lien), raccourci et démarrage automatique qui la visent, écritures atomiques, outils d'AppImage respectés.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const stablelink = require('../src/core/stablelink');
const desktopentry = require('../src/core/desktopentry');
const autostart = require('../src/core/autostart');

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'omni-stable-')); }
function setup() {
  const home = tmp();
  const dl = path.join(home, 'Téléchargements');
  fs.mkdirSync(dl, { recursive: true });
  const mk = n => { const f = path.join(dl, n); fs.writeFileSync(f, 'x'); return f; };
  return { home, dl, mk, o: { env: {}, home } };
}

test('lien stable : créé dans ~/.local/share/omni-gaming, vers la vraie AppImage', () => {
  const { home, mk, o } = setup();
  const a = mk('OmniGaming-0.40.2-x86_64.AppImage');
  const r = stablelink.ensure(a, o, fs);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.link, path.join(home, '.local', 'share', 'omni-gaming', 'OmniGaming.AppImage'));
  assert.strictEqual(fs.readlinkSync(r.link), a);
  assert.strictEqual(stablelink.ensure(a, o, fs).changed, false, 'déjà en place : rien à refaire');
});

test('lien stable : une mise à jour (autre nom de fichier) redirige le même lien, sans fichier provisoire oublié', () => {
  const { mk, o } = setup();
  const a = mk('OmniGaming-0.40.2-x86_64.AppImage');
  const b = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const r1 = stablelink.ensure(a, o, fs);
  const r2 = stablelink.ensure(b, o, fs);
  assert.strictEqual(r2.link, r1.link);
  assert.strictEqual(fs.readlinkSync(r2.link), b);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(r2.link)), ['OmniGaming.AppImage']);
});

test('lien stable : un VRAI fichier du même nom n\'est jamais écrasé ; une AppImage absente ou un chemin relatif sont refusés', () => {
  const { mk, o } = setup();
  const a = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const link = stablelink.linkPath(o);
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.writeFileSync(link, 'vrai fichier');
  const r = stablelink.ensure(a, o, fs);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(fs.readFileSync(link, 'utf8'), 'vrai fichier');
  assert.strictEqual(stablelink.ensure(path.join(path.dirname(a), 'absente.AppImage'), setup().o, fs).ok, false);
  assert.strictEqual(stablelink.ensure('relatif.AppImage', setup().o, fs).ok, false);
});

test('lien stable : lancé par le lien lui-même, rien n\'est refait (pas de lien vers lui-même)', () => {
  const { mk, o } = setup();
  const a = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const r = stablelink.ensure(a, o, fs);
  const again = stablelink.ensure(r.link, o, fs);
  assert.strictEqual(again.ok, true);
  assert.strictEqual(again.changed, false);
  assert.strictEqual(fs.readlinkSync(r.link), a);
});

test('lien stable : XDG_DATA_HOME est respecté ; « remove » ne retire qu\'un lien', () => {
  const { home, mk } = setup();
  const data = path.join(home, 'donnees');
  const o = { env: { XDG_DATA_HOME: data }, home };
  const a = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const r = stablelink.ensure(a, o, fs);
  assert.strictEqual(r.link, path.join(data, 'omni-gaming', 'OmniGaming.AppImage'));
  assert.strictEqual(stablelink.remove(o, fs).changed, true);
  assert.ok(!fs.existsSync(r.link) && fs.existsSync(a), 'le lien part, l\'AppImage reste');
  fs.writeFileSync(r.link, 'vrai');
  assert.strictEqual(stablelink.remove(o, fs).changed, false);
  assert.ok(fs.existsSync(r.link));
});

test('raccourci du menu : « Exec= » vise le lien stable ; l\'ancien nom du fichier est retenu sans y inclure le lien lui-même', () => {
  const { home, mk, o } = setup();
  const a = mk('OmniGaming-0.40.2-x86_64.AppImage');
  const b = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const t1 = stablelink.execTarget(a, o, fs);
  desktopentry.apply(desktopentry.plan({ env: {}, home, appImage: a, execPath: t1.exec }), true, fs);
  const file = path.join(home, '.local', 'share', 'applications', 'omni-gaming.desktop');
  let txt = fs.readFileSync(file, 'utf8');
  assert.strictEqual(desktopentry.execPathOf(txt), t1.exec);
  const t2 = stablelink.execTarget(b, o, fs);
  desktopentry.apply(desktopentry.plan({ env: {}, home, appImage: b, execPath: t2.exec }), true, fs);
  txt = fs.readFileSync(file, 'utf8');
  assert.strictEqual(desktopentry.execPathOf(txt), t2.exec);
  const hist = desktopentry.historyOf(txt);
  assert.ok(!hist.includes(t2.exec), 'le lien stable n\'est pas un « ancien nom »');
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)).filter(f => /tmp-/.test(f)), [], 'aucun fichier provisoire oublié');
});

test('raccourci du menu : ancien raccourci qui visait le vrai fichier -> migré vers le lien, l\'ancien nom redirigé', () => {
  const { home, mk, o } = setup();
  const a = mk('OmniGaming-0.40.2-x86_64.AppImage');
  desktopentry.apply(desktopentry.plan({ env: {}, home, appImage: a }), true, fs);   // comme en 0.40.2 : Exec= vise le fichier
  fs.unlinkSync(a);
  const b = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const t = stablelink.execTarget(b, o, fs);
  const r = desktopentry.apply(desktopentry.plan({ env: {}, home, appImage: b, execPath: t.exec }), true, fs);
  assert.deepStrictEqual(r.linked, [a]);
  assert.strictEqual(fs.readlinkSync(a), b);
  const txt = fs.readFileSync(path.join(home, '.local', 'share', 'applications', 'omni-gaming.desktop'), 'utf8');
  assert.strictEqual(desktopentry.execPathOf(txt), t.exec);
});

test('raccourci du menu : un fichier géré par un outil d\'AppImage (X-AppImage-…) n\'est pas réécrit', () => {
  const { home, mk, o } = setup();
  const a = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const file = path.join(home, '.local', 'share', 'applications', 'omni-gaming.desktop');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const theirs = '[Desktop Entry]\nName=Omni Gaming\nExec=/opt/outil/OmniGaming.AppImage\nX-AppImage-Integrate=false\n';
  fs.writeFileSync(file, theirs);
  const r = desktopentry.apply(desktopentry.plan({ env: {}, home, appImage: a, execPath: stablelink.execTarget(a, o, fs).exec }), true, fs);
  assert.ok(r.skipped);
  assert.strictEqual(fs.readFileSync(file, 'utf8'), theirs);
});

test('démarrage automatique : écrit sous un nom provisoire puis renommé ; vise le lien stable', () => {
  const { home, mk, o } = setup();
  const a = mk('OmniGaming-0.40.3-x86_64.AppImage');
  const t = stablelink.execTarget(a, o, fs);
  const p = autostart.plan({ env: {}, home, appImage: t.exec });
  const r = autostart.apply(p, true, fs);
  assert.strictEqual(r.changed, true);
  assert.match(fs.readFileSync(p.file, 'utf8'), /Exec="[^"]*omni-gaming\/OmniGaming\.AppImage"/);
  assert.deepStrictEqual(fs.readdirSync(path.dirname(p.file)), ['omni-gaming.desktop']);
  assert.strictEqual(autostart.apply(p, true, fs).changed, false);
});

test('main.js : lien stable utilisé par le menu, le démarrage automatique et la mise à jour ; le lien est retiré avec le raccourci', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  assert.match(main, /stablelink\.execTarget\(dest/);
  assert.match(main, /stableAppImage\(process\.env\.APPIMAGE/);
  assert.match(main, /stablelink\.remove\(info, fs\)/);
  assert.match(main, /autostart\.apply\(autostart\.plan\(\{ env: process\.env, home: os\.homedir\(\), appImage: t\.exec \}\), true, fs\)/);
});
