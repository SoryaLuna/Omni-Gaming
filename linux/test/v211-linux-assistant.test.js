'use strict';
// 2.1.1 : sous Linux, la reprise, le fichier de choix, les logiciels à retirer et les pannes connues. Rien n'est exécuté : les commandes sont fausses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const R = require('../src/core/pcsetup/resume');
const S = require('../src/core/pcsetup/setupfile');
const C = require('../src/core/pcsetup/catalog-linux');
const PB = require('../src/core/pcsetup/problemes-linux');
const { createStore } = require('../src/core/pcsetup/store');
const { createLinuxSetup } = require('../src/core/pcsetup/linux');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'omni-ass-'));
const soft = C.SOFTWARE.find(x => x.flatpak);
const state = () => ({ v: 1, page: 'verify', system: 'linux', sel: [soft.id, 'inconnu'], opts: ['kdedark', 'rien'], bloat: [], mode: 'semi', prefer: 'nix',
  values: { kdedark: 'dark', inconnu: 'x', kdenumlock: 'pas-un-choix' }, formats: { [soft.id]: 'flatpak', inconnu: 'nix' } });

test('la reprise Linux ne garde que des listes connues', () => {
  const c = R.clean(state());
  assert.equal(c.system, 'linux');
  assert.deepEqual(c.sel, [soft.id]);
  assert.deepEqual(c.opts, ['kdedark']);
  assert.deepEqual(c.values, { kdedark: 'dark' });
  assert.deepEqual(c.formats, { [soft.id]: 'flatpak' });
  assert.equal(c.restore, false);
});

test('la reprise et les derniers choix sont rangés sur le PC', () => {
  const st = createStore({ userData: tmp() });
  assert.equal(st.resumeSave(state()).ok, true);
  assert.equal(st.resumeLoad().state.prefer, 'nix');
  st.resumeClear();
  assert.equal(st.resumeLoad().state, null);
});

test('le fichier de choix : ceux d\'un PC Linux ne servent pas sous Windows', () => {
  const file = S.build({ name: 'Salon', premier: state(), settings: {}, version: '2.1.1', system: 'linux' });
  assert.equal(file.system, 'linux');
  assert.equal(file.premier.system, 'linux');
  assert.equal(S.clean(JSON.parse(JSON.stringify(file))).premier.sel[0], soft.id);
  // un fichier Windows qui porterait des choix Linux : ils sont écartés
  assert.equal(S.clean(Object.assign({}, file, { system: 'windows' })).premier, null);
});

test('retirer : les autres Flatpak sont à part, jamais Omni, et seuls ceux de la liste partent', async () => {
  const calls = [];
  const exec = async (file, a) => {
    const name = path.basename(file);
    calls.push([name, a]);
    if (name === 'flatpak' && a[0] === 'list') {
      return { code: 0, stderr: '', stdout: 'org.mozilla.firefox\tFirefox\tsystem\nio.github.kolunmi.Bazaar\tBazaar\tsystem\nio.github.SoryaLuna.OmniGaming\tOmni\tuser\ncom.spotify.Client\tSpotify\tuser\n' };
    }
    return { code: 0, stdout: '', stderr: '' };
  };
  const svc = createLinuxSetup({ userData: tmp(), home: '/home/quelquun', exec, env: { PATH: '/usr/bin', XDG_CURRENT_DESKTOP: 'KDE' },
    exists: async (p) => path.basename(p) === 'flatpak', readFile: async () => { throw new Error('rien'); }, readdir: async () => [] });
  const list = await svc.bloatList();
  assert.deepEqual(list.items, []);
  assert.deepEqual(list.others.map(x => x.id), ['fp:io.github.kolunmi.Bazaar', 'fp:org.mozilla.firefox', 'fp:com.spotify.Client']);
  assert.equal(list.others[0].flag, 'keep');
  await svc.bloatRemove(['fp:com.spotify.Client', 'fp:pas.dans.la.Liste', 'fp:io.github.SoryaLuna.OmniGaming']);
  const removed = calls.filter(([n, a]) => n === 'flatpak' && a[0] === 'uninstall').map(([, a]) => a);
  assert.deepEqual(removed, [['uninstall', '--user', '-y', '--noninteractive', 'com.spotify.Client']]);
});

test('pannes connues : celles de CachyOS ne sont pas montrées ailleurs', () => {
  assert.equal(PB.forDistro('cachyos').tested, true);
  const other = PB.forDistro('nixos');
  assert.equal(other.tested, false);
  assert.ok(other.list.length >= 2 && other.list.every(p => p.any));
  // les champs à remplir refusent ce qui sortirait du chemin prévu
  const re = (k) => new RegExp(PB.FIELDS[k].pattern);
  assert.ok(re('dossier').test('/mnt/Mes Jeux'));
  assert.ok(!re('paquet').test('vlc; rm'));
  assert.ok(!re('fichier').test('../x'));
  assert.ok(!re('appid').test('a b'));
});
