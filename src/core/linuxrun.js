'use strict';
// 1.1.3 (demandé) : Linux. Les jeux Epic, GOG et Amazon téléchargés par Omni Gaming sont les versions Windows : il faut Proton ou Wine pour les lancer.
// On utilise « umu-run » (le lanceur Proton de Heroic, Faugus et Lutris : il télécharge Proton tout seul au premier lancement), sinon « wine ».
// Chaque jeu a son propre « préfixe » (son faux Windows) dans <dossier personnel>/Omni Games/Prefixes.

const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');

const ROOT = 'Omni Games';
const STORE = { Epic: 'egs', GOG: 'gog', Amazon: 'amazon' };

// Où chercher un programme : le PATH, puis les emplacements habituels (NixOS / GLF-OS compris).
function searchDirs(env, home) {
  const dirs = String((env && env.PATH) || '').split(':').filter(Boolean);
  for (const d of ['/usr/bin', '/usr/local/bin', '/run/current-system/sw/bin', path.join(home || '/', '.nix-profile/bin'), path.join(home || '/', '.local/bin')]) if (!dirs.includes(d)) dirs.push(d);
  return dirs.filter(d => d.startsWith('/'));
}

// { kind: 'umu' | 'wine', path } ou null. exists : async (fichier) => booléen.
async function findRunner(o) {
  const dirs = searchDirs(cleanEnv(o.env || {}), o.home);
  for (const [kind, name] of [['umu', 'umu-run'], ['wine', 'wine'], ['wine', 'wine64']]) {
    for (const d of dirs) if (await o.exists(path.join(d, name))) return { kind, path: path.join(d, name) };
  }
  return null;
}

function prefixFor(home, launcher, appId) {
  return path.join(home, ROOT, 'Prefixes', launcher + '-' + String(appId).replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 80));
}

function environment(launcher, prefix, env) {
  return Object.assign({}, cleanEnv(env || {}), { WINEPREFIX: prefix, GAMEID: 'umu-default', STORE: STORE[launcher] || 'none' });
}

// Argument entre apostrophes (Legendary et Nile découpent « --wrapper » comme une ligne de commande).
const quote = s => '\'' + String(s).replace(/'/g, '\'\\\'\'') + '\'';

// Ce qu'on ajoute à « legendary launch » / « nile launch ».
function storeArgs(launcher, runner, prefix) {
  if (runner.kind === 'umu') return ['--no-wine', '--wrapper', quote(runner.path)];
  return ['--wine', runner.path, '--wine-prefix', prefix];
}

// Dossier où installer sur le disque choisi : le dossier personnel pour le disque qui le contient (« / » n'est pas accessible en écriture).
function installBase(home, disk, disks, folder) {
  const under = (dir, mount) => dir === mount || dir.startsWith(mount.replace(/\/+$/, '') + '/');
  const holder = (disks || []).filter(d => d.mount && under(home, d.mount)).sort((a, b) => b.mount.length - a.mount.length)[0];
  const root = holder && holder.mount === disk.mount ? home : disk.mount;
  return path.join(root, ROOT, folder);
}

// GOG écrit ses chemins comme sous Windows (majuscules et minuscules indifférentes) : on retrouve le vrai nom du fichier.
async function fixCase(dir, file, readdir) {
  const rel = path.relative(dir, file);
  if (!rel || rel.startsWith('..')) return file;
  let out = dir;
  for (const part of rel.split('/')) {
    let names = [];
    try { names = await readdir(out); } catch (e) { return file; }
    const hit = names.includes(part) ? part : names.find(n => n.toLowerCase() === part.toLowerCase());
    if (!hit) return file;
    out = path.join(out, hit);
  }
  return out;
}

// Ce lancement demande-t-il Proton ou Wine ? (jeux installés par Legendary ou Nile, ou fichier Windows)
const needsRunner = cmd => !!cmd && (cmd.type === 'legendary' || cmd.type === 'nile' || (cmd.type === 'exe' && /\.(exe|bat)$/i.test(cmd.exe)));

const NEED = 'Pour lancer ce jeu Windows sous Linux, il faut « umu-launcher » (installé avec Faugus Launcher ou Heroic sur beaucoup de distributions) ou Wine. Installe l\'un des deux, puis réessaie.';

// Options de lancement saisies sur la fiche du jeu : « CLE=valeur » (espaces ou lignes). On ne garde que des noms de variable simples, et jamais
// ceux qui changeraient le programme lancé (PATH, LD_*) ni le dossier Proton choisi par Omni.
function userEnv(text) {
  const out = {};
  for (const part of String(text || '').match(/[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|\S*)/g) || []) {
    const i = part.indexOf('=');
    const k = part.slice(0, i);
    if (k === 'PATH' || k.startsWith('LD_') || k === 'WINEPREFIX') continue;
    out[k] = part.slice(i + 1).replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

// Arguments du jeu : découpés comme à la main (les guillemets gardent les espaces).
function userArgs(text) {
  return (String(text || '').match(/"[^"]*"|'[^']*'|\S+/g) || []).map(x => x.replace(/^(["'])(.*)\1$/, '$2'));
}

module.exports = { userEnv, userArgs, needsRunner, findRunner, prefixFor, environment, storeArgs, installBase, fixCase, quote, NEED };
