'use strict';
// 1.1.3 : importer depuis Heroic ou GOG Galaxy (lecture seule) et exporter la bibliothèque (CSV ou JSON).
const path = require('path');

const MAX = 5000;
const clean = (v, n) => String(v == null ? '' : v).trim().slice(0, n || 200);

// ---------- Heroic ----------
// Dossiers de réglages possibles de Heroic (Windows, Linux, Flatpak).
function heroicDirs({ platform, env, home }) {
  if (platform === 'win32') return env && env.APPDATA ? [path.win32.join(env.APPDATA, 'heroic')] : [];
  if (!home) return [];
  return [path.posix.join(home, '.config', 'heroic'), path.posix.join(home, '.var', 'app', 'com.heroicgameslauncher.hgl', 'config', 'heroic')];
}
const HEROIC_FILES = [
  ['Epic', ['store_cache', 'legendary_library.json']],
  ['GOG', ['store_cache', 'gog_library.json']],
  ['Amazon', ['store_cache', 'nile_library.json']],
  ['Manuel', ['sideload_apps', 'library.json']]
];

function parseHeroic(launcher, data) {
  const list = data && (Array.isArray(data.library) ? data.library : Array.isArray(data.games) ? data.games : []);
  const out = [];
  for (const g of list || []) {
    const title = clean(g && g.title);
    if (!title || (g.install && g.install.is_dlc) || g.is_dlc) continue;
    if (launcher === 'Manuel') {
      const exe = clean(g.install && g.install.executable, 1000);
      out.push({ title, launcher, externalId: '', exe });
    } else {
      const id = clean(g.app_name, 100);
      out.push({ title, launcher, externalId: /^[\w.-]+$/.test(id) ? id : '', exe: '' });
    }
  }
  return out;
}

async function readHeroic({ platform, env, home, readFile }) {
  const join = platform === 'win32' ? path.win32.join : path.posix.join;
  const out = [];
  let found = false;
  for (const dir of heroicDirs({ platform, env, home })) {
    for (const [launcher, rel] of HEROIC_FILES) {
      let data;
      try { data = JSON.parse(String(await readFile(join(dir, ...rel))).replace(/^\uFEFF/, '')); } catch (e) { continue; }
      found = true;
      out.push(...parseHeroic(launcher, data));
    }
    if (found) break;
  }
  return { found, games: out.slice(0, MAX) };
}

// ---------- GOG Galaxy (base SQLite, lue sur une copie) ----------
const GALAXY_PREFIX = { steam: 'Steam', gog: 'GOG', epic: 'Epic', amazon: 'Amazon', origin: 'EA', uplay: 'Ubisoft', battlenet: 'Battle.net', rockstar: 'Rockstar', xboxone: 'Xbox' };
const GALAXY_SQL = 'SELECT g.releaseKey AS k, g.value AS v FROM GamePieces g JOIN GamePieceTypes t ON t.id = g.gamePieceTypeId ' +
  'WHERE t.type IN (\'title\', \'originalTitle\') AND g.releaseKey IN (SELECT releaseKey FROM LibraryReleases) ORDER BY t.type DESC';

function parseGalaxy(rows) {
  const seen = new Set();
  const out = [];
  for (const r of rows || []) {
    const key = clean(r.k, 100);
    const launcher = GALAXY_PREFIX[key.split('_')[0]];
    if (!launcher || seen.has(key)) continue;
    let title = '';
    try { title = clean(JSON.parse(r.v).title); } catch (e) { continue; }
    if (!title) continue;
    seen.add(key);
    const id = key.slice(key.indexOf('_') + 1);
    // Seuls les numéros Steam et GOG sont sûrs ; ailleurs, le titre suffit (un mauvais identifiant empêcherait de lancer le jeu).
    out.push({ title, launcher, externalId: (launcher === 'Steam' || launcher === 'GOG') && /^\d+$/.test(id) ? id : '', exe: '' });
  }
  return out.slice(0, MAX);
}

// « open(fichier) » : un objet avec all(sql) et close() ; par défaut, le SQLite intégré à Node.
function openSqlite(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  return { all: sql => db.prepare(sql).all(), close: () => db.close() };
}

function readGalaxy(file, open) {
  const db = (open || openSqlite)(file);
  try { return parseGalaxy(db.all(GALAXY_SQL)); } finally { db.close(); }
}

// ---------- Export ----------
const STATUS_TEXT = { todo: 'À jouer', playing: 'En cours', done: 'Terminé', dropped: 'Abandonné' };
function cell(v) {
  let s = String(v == null ? '' : v);
  if (/^[=+\-@\t\r]/.test(s)) s = ' ' + s;   // un tableur ne doit jamais lire une cellule comme une formule
  return /[",;\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function rowsOf(games) {
  const out = [];
  for (const g of games || []) {
    for (const s of g.sources || []) {
      out.push({
        title: g.title, launcher: s.launcher, hours: Math.max(Number(s.hours) || 0, Number(s.localHours) || 0),
        installed: !!s.installed, genres: (g.genres || []).join(', '), status: STATUS_TEXT[g.status] || '', favorite: !!g.favorite, notes: g.notes || ''
      });
    }
  }
  return out;
}
function exportCsv(games) {
  const head = ['Nom', 'Launcher', 'Temps de jeu', 'Installé', 'Genres', 'Suivi', 'Favori', 'Notes'];
  const lines = rowsOf(games).map(r => [r.title, r.launcher, r.hours || '', r.installed ? 'oui' : 'non', r.genres, r.status, r.favorite ? 'oui' : 'non', r.notes].map(cell).join(','));
  return '\uFEFF' + [head.join(',')].concat(lines).join('\r\n') + '\r\n';
}
const exportJson = games => JSON.stringify(rowsOf(games), null, 2);

module.exports = { heroicDirs, parseHeroic, readHeroic, parseGalaxy, readGalaxy, GALAXY_SQL, exportCsv, exportJson, rowsOf };
