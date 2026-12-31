'use strict';
// Roue des choix (1.1.2) : ce que le programme fait pour la page de la roue. La page vit à part (protocole omni-roue://) et ne peut rien écrire
// elle-même : elle demande, et tout est vérifié ici (dossier, nom de fichier, type, taille).
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { replaceFile } = require('./store');

const SCHEME = 'omni-roue';
const PAGE = SCHEME + '://app/renderer/roue/roue.html';
const FOLDERS = ['BackUp', 'Sauvegarde', 'Importation'];
const TYPES = ['json', 'txt', 'csv', 'html', 'htm', 'png'];
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_BACKUPS = 50;
const BACKUP_NAME = /^\d{4}-\d{2}-\d{2}\.json$/;

// Fichiers que la page a le droit de charger (rien d'autre n'est servi). Chemins relatifs à « src ».
const SERVED = {
  'renderer/roue/roue.html': 'text/html; charset=utf-8',
  'renderer/roue/omni.css': 'text/css; charset=utf-8',
  'renderer/roue/omni-pre.js': 'text/javascript; charset=utf-8',
  'renderer/roue/omni.js': 'text/javascript; charset=utf-8',
  'renderer/roue/booster.js': 'text/javascript; charset=utf-8',
  'renderer/roue/booster.css': 'text/css; charset=utf-8',
  'shared/i18n.js': 'text/javascript; charset=utf-8',
  'shared/rarity.js': 'text/javascript; charset=utf-8',
  'shared/tcg.js': 'text/javascript; charset=utf-8',   // 1.4.16 : le dessin des cartes
  'shared/tcg.css': 'text/css; charset=utf-8',
  'renderer/roue/bibliotheque.js': 'text/javascript; charset=utf-8',
  'renderer/roue/cartes.css': 'text/css; charset=utf-8',
  'shared/lang-en.js': 'text/javascript; charset=utf-8',
  'renderer/roue/lang-en-roue.js': 'text/javascript; charset=utf-8',
  'renderer/roue/vide.html': 'text/html; charset=utf-8'   // 1.4.1 : page vide, pour lire les roues gardées (dans le cadre de renderer/roue-porte.html)
};

// URL demandée → { file, type } ou null (autre hôte, fichier non prévu, chemin détourné).
function resolve(url, srcDir) {
  let u;
  try { u = new URL(String(url)); } catch (e) { return null; }
  if (u.protocol !== SCHEME + ':' || u.host !== 'app') return null;
  let rel;
  try { rel = decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch (e) { return null; }
  if (!Object.prototype.hasOwnProperty.call(SERVED, rel)) return null;
  return { file: path.join(srcDir, ...rel.split('/')), type: SERVED[rel] };
}

// Nom de fichier sûr (sans dossier, sans caractères refusés par Windows), avec une extension permise ; sinon ''.
function safeName(name) {
  const raw = String(name || '');
  if (/[\\/]/.test(raw)) return '';
  const clean = raw.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  const ext = path.extname(clean).slice(1).toLowerCase();
  if (!TYPES.includes(ext)) return '';
  let base = clean.slice(0, clean.length - ext.length - 1).replace(/^\.+/, '').slice(0, 100).trim() || 'roue';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base)) base = '_' + base;
  return base + '.' + ext;
}

const folderPath = (documentsDir, folder) => path.join(documentsDir, 'Omni', 'Roue Des choix', folder);

// Garde les 50 sauvegardes automatiques les plus récentes (le nom est la date). Les autres fichiers du dossier ne sont pas touchés.
async function prune(dir) {
  const names = (await fsp.readdir(dir)).filter(n => BACKUP_NAME.test(n)).sort();
  for (const n of names.slice(0, Math.max(0, names.length - MAX_BACKUPS))) await fsp.unlink(path.join(dir, n)).catch(() => {});
}

// Crée les trois dossiers : « Importation » est celui où l'on dépose les fichiers à importer.
async function ensureFolders(documentsDir) {
  for (const f of FOLDERS) await fsp.mkdir(folderPath(documentsDir, f), { recursive: true });
}

// Écrit un fichier ; retourne son nom, ou null si la demande n'est pas permise.
async function write(documentsDir, folder, name, content) {
  if (!documentsDir || !FOLDERS.includes(folder)) return null;
  const file = safeName(name);
  if (!file) return null;
  let data;
  if (typeof content === 'string') data = Buffer.from(content, 'utf8');
  else if (content instanceof ArrayBuffer) data = Buffer.from(content);
  else if (ArrayBuffer.isView(content)) data = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
  else return null;
  if (data.length > MAX_BYTES) return null;
  await ensureFolders(documentsDir);
  const dir = folderPath(documentsDir, folder);
  const target = path.join(dir, file);
  // La sauvegarde du jour est remplacée ; un fichier enregistré à la demande n'écrase jamais un ancien.
  let final = target;
  if (folder !== 'BackUp') {
    const ext = path.extname(file), stem = file.slice(0, file.length - ext.length);
    for (let i = 2; fs.existsSync(final) && i < 1000; i++) final = path.join(dir, stem + ' (' + i + ')' + ext);
  }
  const tmp = final + '.tmp';
  await fsp.writeFile(tmp, data);
  await replaceFile(tmp, final);
  if (folder === 'BackUp') await prune(dir);
  return path.basename(final);
}

// 1.1.3 : « Importer » en mode console : les fichiers déposés dans « Importation » (et ceux de « Sauvegarde »), lisibles par la roue.
const IMPORT_FOLDERS = ['Importation', 'Sauvegarde'];
const IMPORT_TYPES = ['json', 'txt', 'csv', 'html', 'htm'];
const importable = n => safeName(n) === n && IMPORT_TYPES.includes(path.extname(n).slice(1).toLowerCase());

async function list(documentsDir) {
  if (!documentsDir) return [];
  await ensureFolders(documentsDir);
  const out = [];
  for (const folder of IMPORT_FOLDERS) {
    const dir = folderPath(documentsDir, folder);
    for (const name of await fsp.readdir(dir).catch(() => [])) {
      if (!importable(name)) continue;
      const st = await fsp.stat(path.join(dir, name)).catch(() => null);
      if (st && st.isFile() && st.size <= MAX_BYTES) out.push({ folder, name, size: st.size, time: Math.round(st.mtimeMs) });
    }
  }
  return out.sort((a, b) => b.time - a.time).slice(0, 60);
}

// Le texte d'un de ces fichiers, ou null si la demande n'est pas permise.
async function read(documentsDir, folder, name) {
  if (!documentsDir || !IMPORT_FOLDERS.includes(folder) || !importable(String(name || ''))) return null;
  const file = path.join(folderPath(documentsDir, folder), name);
  const st = await fsp.stat(file).catch(() => null);
  if (!st || !st.isFile() || st.size > MAX_BYTES) return null;
  return fsp.readFile(file, 'utf8');
}

module.exports = { list, read, IMPORT_FOLDERS, SCHEME, PAGE, FOLDERS, TYPES, MAX_BYTES, MAX_BACKUPS, SERVED, resolve, safeName, folderPath, ensureFolders, prune, write };
