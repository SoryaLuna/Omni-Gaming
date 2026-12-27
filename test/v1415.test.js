'use strict';
// 1.4.15 : la liaison Wi-Fi directe (TDLS) qui empêche le PC de répondre au téléphone : repérée, coupée avec le mot de passe du système, annulable.
// Rien de réel n'est touché : faux système, faux « nmcli » et « wpa_cli », faux dossier de NetworkManager.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const W = require('../src/core/wifitdls');

const DUMP = (peer) => 'Station aa:bb:cc:00:00:01 (on wlan0)\n\tTDLS peer:\tno\n' + (peer ? 'Station aa:bb:cc:00:00:02 (on wlan0)\n\tTDLS peer:\tyes\n' : '');
function fake(o) {
  const opt = Object.assign({ peer: true, ctrl: true, repaired: false, code: 0, nixos: false, env: {} }, o);
  const calls = [], lines = [];
  const present = ['/usr/bin/pkexec', '/usr/bin/nmcli', '/usr/bin/wpa_cli', '/usr/bin/iw', '/usr/bin/sh', '/usr/bin/systemd-run', '/sys/class/net/wlan0/phy80211']
    .concat(opt.ctrl ? ['/run/wpa_supplicant'] : [], opt.repaired ? [W.DISPATCH] : [], opt.nixos ? ['/etc/NIXOS', '/run/wrappers/bin/pkexec'] : []);
  const wifi = W.createWifiTdls({
    env: opt.env, home: '/home/moi', log: l => lines.push(l), dirs: ['/usr/bin'],
    exists: async p => present.includes(p), readdir: async () => opt.ifaces || ['lo', 'enp3s0', 'wlan0'],
    exec: async (file, args) => { calls.push([file, ...args]); return file === '/usr/bin/iw' ? { code: 0, stdout: DUMP(opt.peer) } : { code: opt.code, stdout: '', stderr: 'erreur /home/moi/x' }; }
  });
  return { wifi, calls, lines };
}

test('repérage : liaison directe ouverte, réparation proposée seulement quand le système le permet', async () => {
  assert.deepEqual(await fake().wifi.state(), { ok: true, show: true, peer: true, repaired: false });
  assert.deepEqual(await fake({ peer: false, repaired: true }).wifi.state(), { ok: true, show: true, peer: false, repaired: true });
  assert.equal((await fake({ ctrl: false }).wifi.state()).show, false, 'sans commande de wpa_supplicant : pas de bouton');
  assert.deepEqual(await fake({ ifaces: ['lo', 'enp3s0'] }).wifi.state(), { ok: true, show: false, peer: false, repaired: false }, 'PC branché par câble : rien à montrer');
});

test('réparer : mot de passe du système, depuis l\'AppImage la demande sort de la bulle, les refus sont expliqués', async () => {
  const a = fake();
  assert.equal((await a.wifi.apply()).ok, true);
  const c = a.calls.find(x => x[0] === '/usr/bin/pkexec');
  assert.deepEqual(c.slice(1, 4), ['--disable-internal-agent', '/usr/bin/sh', '-c']);
  assert.deepEqual(c.slice(-3), [W.SCRIPT, W.DISPATCH, 'wlan0']);
  const b = fake({ env: { APPIMAGE: '/x/Omni.AppImage' } });
  await b.wifi.apply();
  assert.equal(b.calls[0][0], '/usr/bin/systemd-run');
  assert.ok(b.calls[0].includes('/usr/bin/pkexec'));
  const nix = fake({ nixos: true });
  assert.match((await nix.wifi.apply()).message, /jusqu'à la prochaine reconnexion/);
  assert.equal(nix.calls[0].slice(-2)[0], '', 'NixOS : rien n\'est écrit dans /etc');
  for (const script of [W.APPLY, W.UNDO]) assert.match(script.split('\n')[0], /^PATH=.*\/run\/current-system\/sw\/bin/, 'les outils de NixOS sont trouvés une fois le mot de passe donné');
  assert.match((await fake({ code: 126 }).wifi.apply()).message, /mot de passe n'a pas été donné/);
  const refused = fake({ code: 3 });
  assert.match((await refused.wifi.apply()).message, /ne permet pas/);
  assert.ok(refused.lines.join().includes('~/x') && !refused.lines.join().includes('/home/moi'), 'pas de nom de compte dans le journal');
  const u = fake();
  assert.equal((await u.wifi.undo()).ok, true);
  assert.deepEqual(u.calls[0].slice(-2), [W.DISPATCH, 'wlan0']);
});

test('les scripts, exécutés par un vrai « sh » avec de faux outils', t => {
  if (process.platform !== 'linux') { t.skip('Linux'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-1415-'));
  const bin = path.join(dir, 'bin'), disp = path.join(dir, 'dispatcher.d'), log = path.join(dir, 'log');
  fs.mkdirSync(bin); fs.mkdirSync(disp);
  const tool = (name, body) => { fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "' + name + ' $*" >> "' + log + '"\n' + body + '\n', { mode: 0o755 }); };
  tool('nmcli', 'exit 0');
  tool('wpa_cli', 'case "$3" in status) echo wpa_state=COMPLETED;; set) echo "${REPLY_SET:-OK}";; esac');
  const env = { PATH: bin + ':/usr/bin:/bin' };
  const run = (script, args, extra) => { try { execFileSync('sh', ['-c', script, 'omni-wifi', ...args], { env: Object.assign({}, env, extra) }); return 0; } catch (e) { return e.status; } };
  const file = path.join(disp, '90-omni-tdls');
  assert.equal(run(W.APPLY, [W.SCRIPT, file, 'wlan0']), 0);
  assert.equal(fs.readFileSync(file, 'utf8'), W.SCRIPT);
  assert.equal(fs.statSync(file).mode & 0o777, 0o755);
  const seen = fs.readFileSync(log, 'utf8');
  assert.ok(seen.indexOf('nmcli radio wifi off') >= 0 && seen.indexOf('nmcli radio wifi on') < seen.indexOf('wpa_cli -i wlan0 set tdls_disabled 1'));
  execFileSync('sh', ['-n', file]);
  execFileSync('sh', [file, 'wlan0', 'down'], { env });
  assert.equal(run(W.UNDO, [file, 'wlan0']), 0);
  assert.equal(fs.existsSync(file), false);
  assert.match(fs.readFileSync(log, 'utf8'), /set tdls_disabled 0/);
  assert.equal(run(W.APPLY, [W.SCRIPT, file, 'wlan0'], { REPLY_SET: 'FAIL' }), 3);
  assert.equal(fs.existsSync(file), false, 'refusé : rien ne reste');
  assert.ok(/^[\x00-\x7f]*$/.test(W.SCRIPT));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('la fenêtre du QR code, le programme et le téléphone sont reliés', () => {
  const app = read('src/renderer/app.js'), main = read('src/main.js'), pre = read('src/preload.js');
  for (const n of ['phoneWifi', 'phoneWifiFix', 'phoneWifiUndo']) { assert.ok(pre.includes("'" + n + "'"), n); assert.ok(main.includes("on('" + n + "'"), n); }
  assert.match(app, /id: 'phone-wifi-fix'/);
  assert.match(app, /id: 'phone-wifi-undo'/);
  assert.match(app, /clearInterval\(wifiTimer\)/);
  const java = read('android/java/io/github/soryaluna/omnigaming/MainActivity.java');
  assert.match(java, /noDirectLink\(code\);\s+try \{\s+done\(id, true, Sync\.exchange\(code, demand\)\);/);
  assert.match(java, /\} finally \{\s+noDirectLink\(code\);/);
  assert.match(java, /setTdlsEnabled\(InetAddress\.getByName\(host\), false\)/);
});

// Sur NixOS et GLF-OS, « sw/bin/pkexec » ne peut pas demander le mot de passe : seule la copie de « /run/wrappers/bin » le peut.
test('NixOS et GLF-OS : la bonne copie de « pkexec », et pas de bouton quand elle manque', async () => {
  const sw = '/run/current-system/sw/bin/';
  const make = wrapper => {
    const calls = [];
    const present = [sw + 'pkexec', sw + 'nmcli', sw + 'wpa_cli', sw + 'sh', '/sys/class/net/wlan0/phy80211', '/run/wpa_supplicant', '/etc/NIXOS']
      .concat(wrapper ? ['/run/wrappers/bin/pkexec'] : []);
    const wifi = W.createWifiTdls({ env: {}, dirs: [sw.slice(0, -1), '/run/wrappers/bin'], exists: async p => present.includes(p),
      readdir: async () => ['wlan0'], exec: async (file, args) => { calls.push([file, ...args]); return { code: 0, stdout: '', stderr: '' }; } });
    return { wifi, calls };
  };
  const good = make(true);
  assert.equal((await good.wifi.state()).show, true);
  assert.equal((await good.wifi.apply()).ok, true);
  assert.equal(good.calls[0][0], '/run/wrappers/bin/pkexec');
  const none = make(false);
  assert.equal((await none.wifi.state()).show, false);
  assert.equal((await none.wifi.apply()).ok, false);
  assert.equal(none.calls.length, 0, 'rien n\'est lancé avec la mauvaise copie');
});
