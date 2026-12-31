'use strict';
// Résumé, sans aucune valeur (ni cookie, ni jeton), de ce qu'une session de boutique a gardé sur le disque : nombre de cookies, et fichiers du
// stockage de la page (là où Discord garde sa connexion) avec la date de leur dernière écriture. Écrit dans le journal au démarrage et à la
// fermeture : si Discord redemande de se reconnecter, on voit tout de suite si la connexion était bien sur le disque.
// Les dépendances (fs, session) sont passées en paramètre pour pouvoir tester sans Electron.

function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return s + ' s';
  const m = Math.round(s / 60);
  if (m < 90) return m + ' min';
  const h = Math.round(m / 60);
  if (h < 48) return h + ' h';
  return Math.round(h / 24) + ' j';
}

// Fichiers du dossier « Local Storage/leveldb » de la session : { files, bytes, newest (ms) }.
function pageStorage(dir, fs, path) {
  const out = { files: 0, bytes: 0, newest: 0 };
  try {
    const root = path.join(dir, 'Local Storage', 'leveldb');
    for (const name of fs.readdirSync(root)) {
      try {
        const st = fs.statSync(path.join(root, name));
        if (!st.isFile()) continue;
        out.files++;
        out.bytes += st.size;
        if (st.mtimeMs > out.newest) out.newest = st.mtimeMs;
      } catch (e) { /* fichier disparu entre-temps */ }
    }
  } catch (e) { /* dossier absent : rien n'a jamais été écrit */ }
  return out;
}

async function summarize(ses, opts) {
  const o = opts || {};
  const fs = o.fs || require('fs');
  const path = o.path || require('path');
  const now = (o.now || Date.now)();
  let cookies = -1;
  try { cookies = (await ses.cookies.get({})).length; } catch (e) { cookies = -1; }
  const dir = String((ses && ses.storagePath) || '');
  const st = dir ? pageStorage(dir, fs, path) : { files: 0, bytes: 0, newest: 0 };
  const page = st.files ? st.files + ' fichier(s), ' + Math.round(st.bytes / 1024) + ' Ko, dernière écriture il y a ' + ago(now - st.newest) : 'aucun fichier';
  return (cookies >= 0 ? cookies + ' cookie(s)' : 'cookies illisibles') + ' ; stockage de la page : ' + page;
}

module.exports = { summarize, pageStorage, ago };
