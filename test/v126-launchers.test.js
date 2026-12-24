'use strict';
// 1.2.6 : launchers installés ou manquants, installation à la demande (winget sous Windows, Flatpak sous Linux), Steam ouvert caché.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createLauncherInstall, WINDOWS, LINUX, FLATHUB, systemName } = require('../src/core/launcherinstall');
const onboarding = require('../src/core/onboarding');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');

function fake(platform, { files = [], env = {}, answers = () => ({ code: 0, stdout: '', stderr: '' }), release = '10.0.26100' } = {}) {
  const calls = [], logs = [];
  const there = new Set(files);
  const ctl = createLauncherInstall({
    platform, env, release, home: '/home/x',
    log: (m) => logs.push(m),
    exists: async (p) => there.has(p),
    readFile: async () => 'PRETTY_NAME="GLF-OS 25.11"\n',
    exec: async (file, args, opts) => { calls.push({ file, args, opts }); return answers(file, args, there); }
  });
  return { ctl, calls, logs, there };
}

const WIN_ENV = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };
const winAnswers = (noms, extra) => (file, args, there) => {
  if (file === 'powershell.exe') return { code: 0, stdout: JSON.stringify({ noms, xbox: false }), stderr: '' };
  if (file === 'winget' && args[0] === '--version') return { code: 0, stdout: 'v1.9', stderr: '' };
  return extra ? extra(file, args, there) : { code: 0, stdout: '', stderr: '' };
};

test('Windows : les launchers déjà là (fichier ou liste des programmes) ne sont pas proposés', async () => {
  const { ctl } = fake('win32', { env: WIN_ENV, files: ['C:\\Program Files (x86)\\Steam\\steam.exe'], answers: winAnswers(['Ubisoft Connect', 'Steam Link', 'EA app']) });
  const st = await ctl.list();
  assert.equal(st.system, 'Windows 11');
  const by = Object.fromEntries(st.items.map(i => [i.id, i]));
  assert.equal(st.items.length, WINDOWS.length);
  for (const id of ['steam', 'ubisoft', 'ea']) assert.equal(by[id].installed, true, id);
  assert.equal(by.epic.installed, false);
  assert.equal(by.epic.action, 'install');
  assert.equal(by.xbox.action, 'page', 'Xbox : fiche du Microsoft Store');
});

test('Windows sans winget : seulement la page officielle', async () => {
  const { ctl } = fake('win32', { env: WIN_ENV, answers: (file) => (file === 'winget' ? { code: -1, stdout: '', stderr: '' } : { code: 0, stdout: '{"noms":[],"xbox":true}', stderr: '' }) });
  const st = await ctl.list();
  assert.equal(st.tool, false);
  assert.ok(st.items.every(i => i.installed ? i.action === '' : i.action === 'page'));
});

test('Windows : installation par winget, identifiant fixe, sans acceptation des conditions de paquet', async () => {
  const { ctl, calls } = fake('win32', { env: WIN_ENV, answers: winAnswers([], (file, args, there) => { there.add('C:\\Program Files (x86)\\Battle.net\\Battle.net.exe'); return { code: 0, stdout: '', stderr: '' }; }) });
  const r = await ctl.install('battlenet');
  assert.equal(r.ok, true);
  assert.equal(r.installed, true);
  const run = calls.find(c => c.file === 'winget' && c.args[0] === 'install');
  assert.deepEqual(run.args, ['install', '-e', '--id', 'Blizzard.BattleNet', '--source', 'winget', '--accept-source-agreements', '--disable-interactivity', '--location', 'C:\\Program Files (x86)\\Battle.net']);
});

test('Windows : code « déjà installé » (nombre négatif) accepté, autre code signalé ; identifiant inconnu refusé', async () => {
  const done = fake('win32', { env: WIN_ENV, answers: winAnswers([], () => ({ code: 2316632107, stdout: '', stderr: '' })) });
  assert.equal((await done.ctl.install('steam')).ok, true);
  const bad = fake('win32', { env: WIN_ENV, answers: winAnswers([], () => ({ code: 1602, stdout: '', stderr: '' })) });
  const r = await bad.ctl.install('steam');
  assert.equal(r.ok, false);
  assert.match(r.message, /1602/);
  const n = bad.calls.length;
  assert.equal((await bad.ctl.install('steam & calc')).ok, false);
  assert.equal((await bad.ctl.install('xbox')).ok, false);
  assert.equal(bad.calls.length, n, 'rien n\'est lancé');
});

test('une seule installation à la fois', async () => {
  let release;
  const wait = new Promise(r => { release = r; });
  const { ctl } = fake('win32', { env: WIN_ENV, answers: (file, args) => (args[0] === 'install' ? wait : { code: 0, stdout: '{"noms":[]}', stderr: '' }) });
  const first = ctl.install('steam');
  const second = await ctl.install('epic');
  assert.equal(second.ok, false);
  assert.match(second.message, /déjà en cours/);
  release({ code: 0, stdout: '', stderr: '' });
  await first;
  assert.equal(ctl.running(), '');
});

test('Linux : détection native ou Flatpak ; « ~/.var/app » seul ne compte pas', async () => {
  const { ctl } = fake('linux', { env: { PATH: '/usr/bin' }, files: ['/run/current-system/sw/bin/steam', '/run/current-system/sw/bin/flatpak', '/home/x/.local/share/flatpak/app/net.lutris.Lutris', '/home/x/.var/app/com.heroicgameslauncher.hgl'] });
  const st = await ctl.list();
  assert.equal(st.system, 'GLF-OS 25.11');
  const by = Object.fromEntries(st.items.map(i => [i.id, i]));
  assert.equal(st.items.length, LINUX.length);
  assert.deepEqual([by.steam.installed, by.steam.how], [true, '']);
  assert.deepEqual([by.lutris.installed, by.lutris.how], [true, 'Flatpak']);
  assert.equal(by.heroic.installed, false);
  assert.equal(by.heroic.action, 'install');
  assert.equal(by.steam.warn, '', 'l\'avertissement ne reste pas quand Steam est là');
});

test('Linux (AppImage) : Flatpak pour l\'utilisateur, hors de la bulle, puis vérification', async () => {
  const { ctl, calls } = fake('linux', { env: { APPIMAGE: '/a.AppImage', APPDIR: '/tmp/.mount_a', PATH: '/tmp/.mount_a/usr/bin:/usr/bin' }, files: ['/usr/bin/flatpak', '/usr/bin/systemd-run'] });
  const r = await ctl.install('heroic');
  assert.equal(r.ok, true);
  assert.equal(calls.length, 3);
  for (const c of calls) {
    assert.equal(c.file, '/usr/bin/systemd-run');
    assert.deepEqual(c.args.slice(0, 7), ['--user', '--wait', '--pipe', '--collect', '--quiet', '--', '/usr/bin/flatpak']);
    assert.ok(!('APPIMAGE' in c.opts.env));
  }
  assert.deepEqual(calls[0].args.slice(7), ['remote-add', '--if-not-exists', '--user', 'flathub', FLATHUB]);
  assert.deepEqual(calls[1].args.slice(7), ['install', '--user', '-y', '--noninteractive', 'flathub', 'com.heroicgameslauncher.hgl']);
  assert.deepEqual(calls[2].args.slice(7), ['info', '--user', 'com.heroicgameslauncher.hgl']);
});

test('Linux : un échec s\'arrête tout de suite, sans chemin personnel dans le journal', async () => {
  const { ctl, calls, logs } = fake('linux', { env: { PATH: '/usr/bin' }, files: ['/usr/bin/flatpak'], answers: (f, args) => (args[0] === 'install' ? { code: 1, stdout: '', stderr: 'error: /home/x/.local : plus de place' } : { code: 0, stdout: '', stderr: '' }) });
  const r = await ctl.install('faugus');
  assert.equal(r.ok, false);
  assert.equal(calls.length, 2);
  assert.ok(logs.some(l => /plus de place/.test(l)));
  assert.ok(!logs.some(l => l.includes('/home/x')));
});

test('Steam caché : rien s\'il est ouvert ; sinon « -silent »', async () => {
  const run = [];
  const start = (running, dir) => ({ running: async () => running, steamDir: async () => dir || '', run: async (f, a) => run.push([f, a]) });
  const w = fake('win32', { env: WIN_ENV, files: ['D:\\Steam\\steam.exe'] }).ctl;
  assert.equal(await w.startSteamHidden(start(true, 'D:\\Steam')), 'deja');
  assert.equal(await w.startSteamHidden(start(false, '')), 'absent');
  assert.equal(await w.startSteamHidden(start(false, 'D:\\Steam')), 'ok');
  const l = fake('linux', { env: { PATH: '/usr/bin' }, files: ['/usr/bin/flatpak', '/var/lib/flatpak/app/com.valvesoftware.Steam'] }).ctl;
  assert.equal(await l.startSteamHidden(start(false)), 'ok');
  assert.deepEqual(run, [['D:\\Steam\\steam.exe', ['-silent']], ['/usr/bin/flatpak', ['run', 'com.valvesoftware.Steam', '-silent']]]);
});

test('nom du système, étape de bienvenue et branchements', () => {
  assert.equal(systemName('win32', '10.0.19045'), 'Windows 10');
  assert.equal(systemName('linux', '6.1', ''), 'Linux');
  assert.equal(onboarding.LAST_STEP, 5);
  const page = read('renderer/onboarding.js');
  assert.match(page, /\[stepWelcome, stepLaunchers, stepAccounts, stepUpdates, stepKnow, stepDone\]\[st\.step\]/);
  assert.match(page, /const LAST = 5;/);
  for (const n of ['launchersList', 'launchersInstall', 'launchersPage']) {
    assert.ok(read('preload.js').includes("'" + n + "'"), n);
    assert.ok(read('main.js').includes("on('" + n + "'"), n);
  }
  assert.match(read('core/service.js'), /steamQuietStart: false/);
});
