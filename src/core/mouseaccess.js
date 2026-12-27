'use strict';
// Omni 2.0 (demandé) : sous Linux, la manette ne peut servir de souris que si le système laisse écrire dans « /dev/uinput ». Sans ce droit (GLF-OS avec
// Steam en Flatpak, par exemple), Omni propose de l'accorder à la personne connectée, avec le mot de passe du système (core/asroot.js), jusqu'au
// redémarrage. Rien n'est changé dans les réglages du système.
const { createAsRoot, NIX_PATH } = require('./asroot');

// « PKEXEC_UID » est posé par pkexec : c'est le numéro de la personne qui a demandé. « setfacl » s'il existe (le propriétaire ne change pas), sinon « chown ».
const SCRIPT = [
  NIX_PATH,
  '[ -n "$PKEXEC_UID" ] || exit 1',
  'modprobe uinput 2>/dev/null',
  '[ -c /dev/uinput ] || exit 1',
  'command -v setfacl >/dev/null 2>&1 && setfacl -m "u:$PKEXEC_UID:rw" /dev/uinput && exit 0',
  'exec chown "$PKEXEC_UID" /dev/uinput'
].join('\n');

// o : { exec, exists, env, dirs, available() → la souris peut-elle déjà être créée ?, log }
function createMouseAccess(o) {
  const root = createAsRoot(o);
  const log = o.log || (() => {});
  let busy = false;

  // Le bouton n'est proposé que s'il peut servir : mot de passe du système disponible, et droit pas encore là.
  async function can() { return !!(await root.bin('pkexec')) && !(await o.available()); }
  async function allow() {
    if (busy) return { ok: false, message: 'La demande est déjà en cours.' };
    busy = true;
    try {
      const r = await root.run(SCRIPT, 'omni-manette');
      if (r && r.code === 0 && await o.available()) {
        log('Manette : souris autorisée jusqu\'au redémarrage.');
        return { ok: true };
      }
      const detail = String((r && (r.stderr || r.stdout)) || '').trim().split(/\r?\n/).slice(-2).join(' | ');
      log('Manette : souris toujours refusée (code ' + (r ? r.code : '?') + ') ' + detail.slice(0, 160));
      if (r && r.code === 126) return { ok: false, message: 'Rien n\'a changé : le mot de passe n\'a pas été donné.' };
      if (r && r.code === 127) return { ok: false, message: 'La fenêtre de mot de passe du système ne s\'est pas ouverte ou a refusé.' };
      return { ok: false, message: 'La manette n\'a pas pu être autorisée (détails dans journal.txt).' };
    } finally { busy = false; }
  }
  return { can, allow };
}

module.exports = { createMouseAccess, SCRIPT };
