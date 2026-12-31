'use strict';
// Omni 2.0 (demandé) : sous Linux, le pare-feu peut empêcher le téléphone de joindre ce PC (GLF-OS, NixOS, CachyOS). Omni propose de l'ouvrir pour
// le seul port de la synchro, avec le mot de passe du système (core/asroot.js). Rien n'écoute sur ce port en dehors de la fenêtre du QR code.
//  - NixOS et GLF-OS : « nixos-firewall-tool » ouvre jusqu'au redémarrage, sans toucher aux réglages du système ;
//  - ufw (CachyOS…) : une règle gardée, que le même endroit permet de retirer.
// 2.1.3 (demandé) : NixOS et GLF-OS peuvent aussi garder le port ouvert : une ligne dans /etc/nixos/omni.nix (core/pcsetup/scripts/phone-firewall.sh).
const { createAsRoot, NIX_PATH } = require('./asroot');
const DK = require('./pcsetup/disks-linux');
const { distroOf } = require('./pcsetup/linux');
const { PORT } = require('./phonesync');

const OPEN = {
  nixos: [NIX_PATH, 'exec nixos-firewall-tool open tcp "$1"'].join('\n'),
  ufw: [NIX_PATH, 'exec ufw allow "$1/tcp" comment "Omni (telephone)"'].join('\n')
};
const CLOSE_UFW = [NIX_PATH, 'exec ufw delete allow "$1/tcp"'].join('\n');
const goodPort = p => Number.isInteger(p) && p >= 1024 && p <= 65535;
const KEPT = new RegExp('allowedTCPPorts = \\[ ' + PORT + ' \\]; # Omni telephone$', 'm');

// o : { exec, exists, readFile, env, dirs, memo: { get() → port ouvert par Omni avec ufw (ou 0), set(port) }, log }
function createFirewall(o) {
  const root = createAsRoot(o);
  const log = o.log || (() => {});
  let nixOpen = 0;   // NixOS : ouvert par Omni depuis son démarrage (le système ne le dit pas sans mot de passe)
  let busy = false;

  async function kind() {
    if (!(await root.bin('pkexec'))) return '';
    if (await o.exists('/etc/NIXOS')) return (await root.bin('nixos-firewall-tool')) ? 'nixos' : '';   // absent : le pare-feu est désactivé
    if (!(await root.bin('ufw'))) return '';
    let conf = '';
    try { conf = await o.readFile('/etc/ufw/ufw.conf'); } catch (e) { return ''; }
    return /^\s*ENABLED\s*=\s*yes\b/mi.test(conf) ? 'ufw' : '';
  }
  async function state(port) {
    const k = await kind();
    if (!k) return { ok: true, show: false };
    const kept = k === 'nixos' && KEPT.test(await read('/etc/nixos/omni.nix'));   // gardé par Omni : ouvert à chaque démarrage
    const opened = k === 'ufw' ? (await o.memo.get()) === port : nixOpen === port || (kept && port === PORT);
    const out = { ok: true, show: true, kind: k, opened: goodPort(port) && opened };
    if (kept) out.kept = true;
    else if (k === 'nixos' && await o.exists('/etc/nixos/configuration.nix')) out.canKeep = true;
    return out;
  }
  async function read(file) { try { return String(await o.readFile(file) || ''); } catch (e) { return ''; } }
  const failed = r => {
    const detail = String((r && (r.stderr || r.stdout)) || '').trim().split(/\r?\n/).slice(-2).join(' | ');
    log('Téléphone : pare-feu inchangé (code ' + (r ? r.code : '?') + ') ' + detail.slice(0, 160));
    if (r && r.code === 126) return { ok: false, message: 'Pare-feu inchangé : le mot de passe n\'a pas été donné.' };
    if (r && r.code === 127) return { ok: false, message: 'La fenêtre de mot de passe du système ne s\'est pas ouverte ou a refusé.' };
    return { ok: false, message: 'Le pare-feu n\'a pas pu être changé (détails dans journal.txt).' };
  };
  async function change(port, run) {
    if (!goodPort(port)) return { ok: false, message: 'Ouvre d\'abord le QR code.' };
    const k = await kind();
    if (!k) return { ok: false, message: 'Rien à changer sur ce système.' };
    if (busy) return { ok: false, message: 'La demande est déjà en cours.' };
    busy = true;
    try { return await run(k); } finally { busy = false; }
  }
  const open = port => change(port, async k => {
    const r = await root.run(OPEN[k], 'omni-pare-feu', [String(port)]);
    if (!r || r.code !== 0) return failed(r);
    log('Téléphone : pare-feu ouvert pour le port ' + port + (k === 'nixos' ? ' jusqu\'au redémarrage.' : ' (ufw).'));
    if (k === 'ufw') await o.memo.set(port); else nixOpen = port;
    return { ok: true, message: 'Pare-feu ouvert : scanne à nouveau le code.' };
  });
  const close = port => change(port, async k => {
    if (k !== 'ufw') return { ok: false, message: 'L\'ouverture disparaît au redémarrage du PC.' };
    const r = await root.run(CLOSE_UFW, 'omni-pare-feu', [String(port)]);
    if (!r || r.code !== 0) return failed(r);
    log('Téléphone : pare-feu refermé pour le port ' + port + '.');
    await o.memo.set(0);
    return { ok: true, message: 'Pare-feu refermé.' };
  });
  // NixOS et GLF-OS : garder (ou ne plus garder) le port de la synchro ouvert à chaque démarrage. Un seul mot de passe.
  const lasting = (port, keep) => change(port, async k => {
    if (k !== 'nixos') return { ok: false, message: 'Rien à changer sur ce système.' };
    const glf = distroOf(await read('/etc/os-release')).id === 'glf';
    const script = DK.fill(DK.scriptText('phone-firewall.sh'), Object.assign(DK.nixValues({ flake: glf ? 'GLF-OS' : '' }), { KEEP: keep ? '1' : '0', PORT: String(PORT), NOW: String(port) }));
    const r = await root.run(script, 'omni-pare-feu', [], { timeout: 60 * 60 * 1000 });
    const said = /OMNI:(OK|\d+)\s*$/.exec(String((r && r.stdout) || ''));
    if (!said || said[1] !== 'OK') {
      if (said && DK.CODES[said[1]]) { log('Téléphone : pare-feu, échec ' + said[1] + '.'); return { ok: false, message: DK.CODES[said[1]] }; }
      return failed(r);
    }
    if (keep) log('Téléphone : pare-feu, port de la synchro noté dans omni.nix.');
    else log('Téléphone : pare-feu, port de la synchro retiré de omni.nix.');
    if (keep) nixOpen = port;
    return { ok: true, message: keep ? 'C\'est fait : le pare-feu laissera passer le téléphone, même après un redémarrage.' : 'C\'est fait : le port sera refermé au prochain redémarrage.' };
  });
  const keep = port => lasting(port, true);
  const unkeep = port => lasting(port, false);
  return { state, open, close, keep, unkeep };
}

module.exports = { createFirewall, OPEN, CLOSE_UFW };
