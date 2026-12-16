'use strict';
// 0.40.3 : « au prochain démarrage, Omni Gaming s'ouvrira en mode console (ou en mode bureau) ».
// Quand on éteint ou redémarre le PC depuis le mode console, on choisit le mode du prochain démarrage. Ce choix est noté dans un petit fichier
// daté : il est lu puis EFFACÉ à chaque lancement d'Omni Gaming, et périmé au bout de quelques jours (un PC éteint longtemps ne surprend pas).
// Les drapeaux de la ligne de commande (--omni-console / --omni-bureau, posés par Windows RunOnce ou par le démarrage automatique Linux) font la même chose ;
// ce fichier sert de filet quand le drapeau se perd (Omni déjà ouvert : le second lancement est absorbé).
// Tout est injecté (système de fichiers, horloge) : le calcul se teste sans Windows ni Linux.
const path = require('path');

const FILE_NAME = 'prochain-demarrage.json';
const MODES = ['console', 'bureau'];
const MAX_AGE_MS = 3 * 24 * 3600 * 1000;   // trois jours

function file(dir) { return path.join(String(dir || ''), FILE_NAME); }

function write(dir, mode, now, fsx) {
  const x = fsx || require('fs');
  if (!dir || !MODES.includes(mode)) return { ok: false };
  try {
    const at = Number(now) || Date.now();
    x.mkdirSync(dir, { recursive: true });
    x.writeFileSync(file(dir), JSON.stringify({ mode, at }), { mode: 0o600 });
    return { ok: true, at };
  } catch (e) { return { ok: false, message: e && e.message ? e.message : String(e) }; }
}

// Lit sans effacer : { mode, at } ou null (absent, abîmé, périmé, mode inconnu).
function read(dir, now, fsx) {
  const x = fsx || require('fs');
  if (!dir) return null;
  try {
    const j = JSON.parse(x.readFileSync(file(dir), 'utf8'));
    const t = Number(now) || Date.now();
    if (!j || !MODES.includes(j.mode) || !Number.isFinite(Number(j.at))) return null;
    if (t - Number(j.at) > MAX_AGE_MS || Number(j.at) - t > 24 * 3600 * 1000) return null;   // périmé, ou daté du futur (horloge changée)
    return { mode: j.mode, at: Number(j.at) };
  } catch (e) { return null; }
}

function clear(dir, fsx) {
  const x = fsx || require('fs');
  try { x.unlinkSync(file(dir)); return true; } catch (e) { return false; }
}

// Lit puis efface (toujours : un fichier périmé ou abîmé disparaît aussi).
function take(dir, now, fsx) {
  const r = read(dir, now, fsx);
  clear(dir, fsx);
  return r;
}

module.exports = { FILE_NAME, MODES, MAX_AGE_MS, file, write, read, clear, take };
