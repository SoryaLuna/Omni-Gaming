'use strict';
// 1.1.3 (demandé) : « Chercher les anciens dossiers » : quand Omni se sert encore d'un dossier d'application portant un ancien nom,
// tout est copié dans le dossier « Omni Gaming ». L'ancien dossier n'est jamais supprimé : il reste en secours.
const nodefs = require('fs');
const path = require('path');
const datadir = require('./datadir');

const FLAG = 'recuperer-anciens.json';
const RESULT = 'anciens-dossiers.json';
// Caches refaits tout seuls et fichiers de verrou : jamais copiés.
const CACHES = new Set(['Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache', 'ShaderCache', 'GrShaderCache', 'Crashpad']);
const LOCKS = new Set(['lockfile', 'SingletonLock', 'SingletonCookie', 'SingletonSocket', 'RunningChromeVersion', FLAG]);

const same = (a, b) => path.resolve(a) === path.resolve(b);

// -> { current, currentOld, old: [anciens dossiers qui contiennent des données] }
function find({ appData, userData, fsx }) {
  const x = fsx || nodefs;
  const old = datadir.OLD_NAMES.map(n => path.join(appData, n)).filter((p, i, all) => {
    if (!x.existsSync(path.join(p, 'donnees'))) return false;
    // Sous Windows, deux noms peuvent désigner le même dossier : il ne compte qu'une fois.
    return all.findIndex(q => q.toLowerCase() === p.toLowerCase()) === i;
  });
  return { current: userData, currentOld: old.some(p => same(p, userData)), old };
}

function requestMove(userData, fsx) {
  (fsx || nodefs).writeFileSync(path.join(userData, FLAG), JSON.stringify({ move: true }), 'utf8');
}

// La demande est retirée AVANT d'agir : un arrêt au milieu ne la relance pas à chaque démarrage.
function takeMove(userData, fsx) {
  const x = fsx || nodefs;
  const file = path.join(userData, FLAG);
  try {
    if (!x.existsSync(file)) return false;
    const wanted = JSON.parse(x.readFileSync(file, 'utf8'));
    x.unlinkSync(file);
    return !!(wanted && wanted.move === true);
  } catch (e) {
    try { x.unlinkSync(file); } catch (err) { /* rien */ }
    return false;
  }
}

// Copie « from » dans « to ». Le dossier « donnees » est posé en tout dernier, d'un seul coup : tant qu'il n'est pas là, Omni continue avec
// l'ancien dossier (voir core/datadir.js) ; une copie interrompue ne fait donc rien perdre.
function applyMove({ from, to, fsx }) {
  const x = fsx || nodefs;
  if (same(from, to)) return { done: false, error: 'même dossier' };
  if (x.existsSync(path.join(to, 'donnees'))) return { done: false, error: 'le nouveau dossier contient déjà des données' };
  const temp = path.join(to, 'donnees.en-cours');
  const filter = (src) => {
    const rel = path.relative(from, src).split(path.sep);
    const name = rel[rel.length - 1];
    if (LOCKS.has(name)) return false;
    // Les caches des pages : à la racine du dossier ou dans une session (« Partitions/<nom> »).
    if (CACHES.has(name) && (rel.length === 1 || (rel.length === 3 && rel[0] === 'Partitions'))) return false;
    return true;
  };
  const opts = { recursive: true, force: true, filter, verbatimSymlinks: true };
  try {
    x.mkdirSync(to, { recursive: true });
    for (const name of x.readdirSync(from)) {
      const src = path.join(from, name);
      if (name === 'donnees' || !filter(src)) continue;
      x.cpSync(src, path.join(to, name), opts);
    }
    x.rmSync(temp, { recursive: true, force: true });
    x.cpSync(path.join(from, 'donnees'), temp, { recursive: true, force: true, verbatimSymlinks: true });
    x.renameSync(temp, path.join(to, 'donnees'));
    return { done: true, error: '' };
  } catch (e) {
    try { x.rmSync(temp, { recursive: true, force: true }); } catch (err) { /* rien */ }
    return { done: false, error: e && e.message ? e.message : String(e) };
  }
}

function writeResult(dir, result, fsx) {
  try { (fsx || nodefs).writeFileSync(path.join(dir, RESULT), JSON.stringify(result), 'utf8'); } catch (e) { /* le journal suffit */ }
}

// Compte rendu de la dernière copie : lu une seule fois, au démarrage qui suit.
function readResult(userData, fsx) {
  const x = fsx || nodefs;
  const file = path.join(userData, RESULT);
  try {
    if (!x.existsSync(file)) return null;
    const r = JSON.parse(x.readFileSync(file, 'utf8'));
    x.unlinkSync(file);
    return r && typeof r === 'object' ? r : null;
  } catch (e) {
    try { x.unlinkSync(file); } catch (err) { /* rien */ }
    return null;
  }
}

module.exports = { find, requestMove, takeMove, applyMove, writeResult, readResult, FLAG, RESULT };
