'use strict';
// Omni Gaming 1.2.13 (Linux) : préparer le « faux Windows » d'un jeu comme un vrai Windows, avant qu'il démarre.
// Windows contient les « d3dcompiler » de Microsoft ; ceux de Proton sont des imitations qui refusent certains jeux (message « D3D Error »).
// 1.2.14 : « d3dcompiler_43 » (20XX et des jeux de 2010 à 2018) s'ajoute à « d3dcompiler_47 » (jeux plus récents).
// Omni les ajoute avec « winetricks » (fourni avec Proton), qui les télécharge chez Microsoft : une seule fois par jeu, pour tous les jeux Epic,
// GOG et Amazon (aucune liste de jeux à tenir). Aucun fichier du jeu n'est touché.

const path = require('path').posix;

// « 47 » d'abord (petit téléchargement). « 43 » vient du paquet DirectX de 2010 (environ 100 Mo), que winetricks garde pour les jeux suivants.
const VERBS = ['d3dcompiler_47', 'd3dcompiler_43'];
const dllsOf = verb => ['drive_c/windows/system32/' + verb + '.dll', 'drive_c/windows/syswow64/' + verb + '.dll'];
const DLLS = [].concat(...VERBS.map(dllsOf));
const BUILTIN = /Wine (?:builtin|placeholder) DLL/;   // signature des fichiers de Wine et de Proton, au début du fichier
const NOTE = 'omni-preparation.json';
const MAX_FAILS = 3;
const TIMEOUT = 15 * 60 * 1000;   // premier lancement : Proton, son moteur et le dossier du jeu se préparent aussi

// Les ajouts qui manquent encore. io : { readHead(fichier) → premiers octets en texte (null : pas de fichier), readFile, writeFile }
async function missing(prefix, io) {
  const out = [];
  for (const verb of VERBS) {
    for (const f of dllsOf(verb)) {
      const head = await io.readHead(path.join(prefix, f));
      if (head === null || BUILTIN.test(head)) { out.push(verb); break; }
    }
  }
  return out;
}

const needsPrep = async (prefix, io) => (await missing(prefix, io)).length > 0;

// Au lancement : la DLL de Microsoft si elle est là, sinon celle de Proton (« n,b »). Un choix fait sur la fiche du jeu est gardé.
function overrides(current) {
  const text = String(current || '');
  const add = VERBS.filter(v => !new RegExp('(^|[;,])\\s*\\*?' + v + '(\\.dll)?\\s*(?=[;,=]|$)', 'i').test(text)).map(v => v + '=n,b');
  return [text].concat(add).filter(Boolean).join(';');
}

// o : { prefix, toolKey, io, run(liste, délai) → { code }, start(ajouts) }. Rend { done, ok, gaveUp, code } ; « done » : winetricks a été lancé.
async function prepare(o) {
  // Seulement ce qui manque : « umu-run » refuse tout si un des ajouts demandés est déjà fait.
  const todo = await missing(o.prefix, o.io);
  if (!todo.length) return { done: false, ok: true };
  const noteFile = path.join(o.prefix, NOTE);
  const wanted = VERBS.join(' ');
  let note = null;
  try { note = JSON.parse(String(await o.io.readFile(noteFile))); } catch (e) { note = null; }
  if (!note || note.tool !== o.toolKey || note.wanted !== wanted) note = { tool: o.toolKey, wanted, fails: 0 };   // autre Proton ou autre liste : on réessaie
  if (note.fails >= MAX_FAILS) return { done: false, ok: false, gaveUp: true };
  // winetricks note ce qu'il a déjà ajouté. Si Proton a remis son imitation depuis (mise à jour), la ligne est retirée pour que l'ajout soit refait.
  try {
    const file = path.join(o.prefix, 'winetricks.log');
    const lines = String(await o.io.readFile(file)).split('\n');
    const kept = lines.filter(l => !todo.includes(l.trim()));
    if (kept.length !== lines.length) await o.io.writeFile(file, kept.join('\n'));
  } catch (e) { /* pas encore de note de winetricks */ }
  if (o.start) o.start(todo);
  let r = null;
  try { r = await o.run(['winetricks'].concat(todo), TIMEOUT); } catch (e) { r = null; }
  const ok = !(await needsPrep(o.prefix, o.io));
  note.fails = ok ? 0 : note.fails + 1;
  try { await o.io.writeFile(noteFile, JSON.stringify(note)); } catch (e) { /* on réessaiera */ }
  return { done: true, ok, code: r ? r.code : -1 };
}

module.exports = { prepare, needsPrep, missing, overrides, VERBS, DLLS, NOTE, MAX_FAILS };
