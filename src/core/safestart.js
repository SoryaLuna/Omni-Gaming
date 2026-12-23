'use strict';
// 1.1.3 : après une mise à jour qui ne démarre pas, proposer de revenir à la version précédente (guidé : rien n'est téléchargé ni lancé tout seul).
// Un démarrage est « réussi » quand la fenêtre est restée affichée, ou quand Omni a été fermé normalement.
const nodefs = require('fs');
const path = require('path');

const FILE = 'demarrage.json';
const RELEASES = 'https://github.com/SoryaLuna/Omni-Gaming/releases';
const LIMIT = 2;   // nombre de démarrages ratés avant de proposer

function read(dir, fsx) {
  try {
    const s = JSON.parse((fsx || nodefs).readFileSync(path.join(dir, FILE), 'utf8'));
    return s && typeof s === 'object' ? s : {};
  } catch (e) { return {}; }
}
function write(dir, state, fsx) {
  try { (fsx || nodefs).writeFileSync(path.join(dir, FILE), JSON.stringify(state), 'utf8'); } catch (e) { /* rien : la proposition ne se fera pas */ }
}

// À appeler au tout début. -> { offer, previous, failures }
function begin(dir, version, fsx) {
  const s = read(dir, fsx);
  let previous = typeof s.previous === 'string' ? s.previous : '';
  let failures = Number.isInteger(s.pending) && s.pending > 0 ? s.pending : 0;
  if (typeof s.version === 'string' && s.version && s.version !== version) { previous = s.version; failures = 0; }
  write(dir, { version, previous, pending: failures + 1 }, fsx);
  return { offer: failures >= LIMIT && !!previous, previous, failures };
}

function ok(dir, fsx) {
  const s = read(dir, fsx);
  if (!s.version) return;
  write(dir, Object.assign(s, { pending: 0 }), fsx);
}

module.exports = { begin, ok, read, FILE, RELEASES, LIMIT };
