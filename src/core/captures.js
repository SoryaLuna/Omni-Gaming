'use strict';
// 1.1.3 : galerie des captures d'écran (lecture seule) : captures Steam, barre de jeu Windows et un dossier de ton choix.
const path = require('path');

const MAX = 600;
const IMAGE = /\.(png|jpe?g)$/i;

async function listDir(fs, dir) {
  try { return await fs.readdir(dir, { withFileTypes: true }); } catch (e) { return []; }
}

async function collect(fs, P, dir, game, out, depth) {
  for (const e of await listDir(fs, dir)) {
    if (out.length >= 5000) return;
    const full = P.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0 && e.name !== 'thumbnails') await collect(fs, P, full, game || { name: e.name }, out, depth - 1); continue; }
    if (!e.isFile() || !IMAGE.test(e.name)) continue;
    let at = 0;
    try { at = (await fs.stat(full)).mtimeMs; } catch (err) { continue; }
    out.push({ file: full, at, appid: (game && game.appid) || '', name: (game && game.name) || '' });
  }
}

// names(appid) -> titre du jeu ('' s'il est inconnu).
async function listCaptures({ fs, platform, steamDir, videosDir, extraDir, names }) {
  const P = platform === 'win32' ? path.win32 : path.posix;
  const out = [];
  if (steamDir) {
    const users = P.join(steamDir, 'userdata');
    for (const u of await listDir(fs, users)) {
      if (!u.isDirectory() || !/^\d+$/.test(u.name)) continue;
      const remote = P.join(users, u.name, '760', 'remote');
      for (const a of await listDir(fs, remote)) {
        if (a.isDirectory() && /^\d+$/.test(a.name)) await collect(fs, P, P.join(remote, a.name, 'screenshots'), { appid: a.name }, out, 0);
      }
    }
  }
  if (videosDir && platform === 'win32') await collect(fs, P, P.join(videosDir, 'Captures'), null, out, 0);
  if (extraDir && P.isAbsolute(extraDir)) await collect(fs, P, extraDir, null, out, 1);
  out.sort((a, b) => b.at - a.at);
  return out.slice(0, MAX).map(c => ({
    file: c.file, at: c.at,
    // Barre de jeu Windows : le fichier porte le nom du jeu avant la date.
    game: (c.appid ? (names && names(c.appid)) || 'Steam ' + c.appid : c.name || P.basename(c.file).replace(IMAGE, '').replace(/[ _]+\d{1,4}[-_./]\d{1,2}[-_./]\d{1,4}.*$/, '')).slice(0, 120)
  }));
}

module.exports = { listCaptures, MAX };
