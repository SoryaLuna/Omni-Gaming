'use strict';
// Taille d'un dossier de jeu (0.34) : la somme des fichiers qu'il contient, pour afficher « Taille sur le disque » dans la fiche du jeu.
// Lecture seule : on ne lit que les tailles, jamais le contenu des fichiers. Les raccourcis (liens) ne sont pas suivis.
// Garde-fous : nombre de fichiers et durée plafonnés (un très gros dossier donne alors une taille « au moins »), dossiers trop généraux refusés.
const fsp = require('fs/promises');
const path = require('path');

const DEFAULTS = { maxEntries: 300000, timeoutMs: 12000, workers: 6 };

// Un dossier de jeu a au moins un niveau sous la racine d'un disque (« D:\Jeux\Celeste ») ; « C:\ », « / » ou « C:\Users » ne sont pas des jeux.
function refusedPath(dir) {
  const p = String(dir || '').trim();
  if (!p || !path.isAbsolute(p)) return 'chemin absent ou relatif';
  const r = path.resolve(p);
  const root = path.parse(r).root;
  if (r === root) return 'racine d\'un disque';
  const rest = r.slice(root.length).split(/[\\/]+/).filter(Boolean);
  if (rest.length < 1) return 'racine d\'un disque';
  const first = (rest[0] || '').toLowerCase();
  if (rest.length === 1 && ['users', 'windows', 'program files', 'program files (x86)', 'programdata', 'home', 'usr', 'etc', 'var', 'bin', 'opt'].includes(first)) return 'dossier système';
  return '';
}

async function folderSize(dir, options) {
  const o = Object.assign({}, DEFAULTS, options || {});
  const why = refusedPath(dir);
  if (why) return { ok: false, error: why };
  let root;
  try {
    const st = await fsp.lstat(dir);
    if (!st.isDirectory()) return { ok: false, error: 'pas un dossier' };
    root = path.resolve(dir);
  } catch (e) { return { ok: false, error: 'dossier introuvable' }; }

  const stop = Date.now() + o.timeoutMs;
  let bytes = 0, files = 0, entries = 0, partial = false;
  const queue = [root];
  const over = () => {
    if (entries >= o.maxEntries || Date.now() > stop) { partial = true; return true; }
    return false;
  };
  async function worker() {
    for (;;) {
      if (over()) return;
      const d = queue.pop();
      if (d === undefined) {
        // la file est vide : si un autre travailleur est encore en train de lire un dossier, il peut en ajouter ; on attend un instant
        if (active === 0) return;
        await new Promise(r => setTimeout(r, 2));
        continue;
      }
      active++;
      try {
        let list;
        try { list = await fsp.readdir(d, { withFileTypes: true }); } catch (e) { continue; }
        const fileNames = [];
        for (const ent of list) {
          entries++;
          if (ent.isSymbolicLink()) continue;
          if (ent.isDirectory()) queue.push(path.join(d, ent.name));
          else if (ent.isFile()) fileNames.push(path.join(d, ent.name));
        }
        for (let i = 0; i < fileNames.length; i += 64) {
          if (over()) break;
          const sizes = await Promise.all(fileNames.slice(i, i + 64).map(f => fsp.stat(f).then(s => (s.isFile() ? s.size : 0), () => 0)));
          for (const n of sizes) { bytes += n; files++; }
        }
      } finally { active--; }
    }
  }
  let active = 0;
  await Promise.all(Array.from({ length: o.workers }, () => worker()));
  return { ok: true, bytes, files, partial };
}

// Plusieurs dossiers (un jeu présent sur deux launchers, par exemple) : on additionne, sans compter deux fois le même dossier ni un dossier contenu dans un autre.
function uniqueDirs(dirs) {
  const list = Array.from(new Set((dirs || []).map(d => String(d || '').trim()).filter(Boolean).map(d => path.resolve(d))));
  const norm = (x) => (process.platform === 'win32' ? x.toLowerCase() : x);
  return list.filter(a => !list.some(b => b !== a && (norm(a) + path.sep).startsWith(norm(b) + path.sep)));
}

async function sizeOfDirs(dirs, options) {
  const list = uniqueDirs(dirs);
  if (!list.length) return { ok: false, error: 'aucun dossier' };
  let bytes = 0, files = 0, partial = false, any = false;
  for (const d of list) {
    const r = await folderSize(d, options);
    if (!r.ok) continue;
    any = true; bytes += r.bytes; files += r.files; partial = partial || r.partial;
  }
  return any ? { ok: true, bytes, files, partial, folders: list.length } : { ok: false, error: 'dossier introuvable' };
}

module.exports = { folderSize, sizeOfDirs, uniqueDirs, refusedPath, DEFAULTS };
