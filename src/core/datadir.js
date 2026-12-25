'use strict';
// Dossier des données (bibliothèque, réglages, connexions, sessions des fenêtres de connexion).
// Electron le range sous le nom de l'application. Quand le programme s'appelait « Ma Ludothèque », ce dossier s'appelait donc
// « Ma Ludotheque » : en changeant le nom du programme (version 0.16), il aurait changé, et tout aurait semblé disparu.
// Règle : si un ancien dossier existe, on continue de s'en servir ; sinon (nouvelle installation) on utilise « Omni Gaming ».
const path = require('path');

const NEW_NAME = 'Omni Gaming';
const OLD_NAMES = ['Ma Ludotheque', 'ma-ludotheque'];

// exists(chemin) -> booléen (passé en paramètre pour pouvoir tester sans disque).
// Un dossier compte comme « ancien » seulement s'il contient déjà des données (sous-dossier « donnees ») : un dossier vide, créé par
// Electron au démarrage, ne doit jamais prendre la place de la vraie bibliothèque.
function pickUserDataDir(appDataDir, exists) {
  const ex = typeof exists === 'function' ? exists : () => false;
  const current = path.join(appDataDir, NEW_NAME);
  const hasData = p => ex(path.join(p, 'donnees'));
  if (hasData(current)) return current;
  for (const n of OLD_NAMES) {
    const p = path.join(appDataDir, n);
    if (hasData(p)) return p;
  }
  return current;
}

// ---------- Flatpak : son propre dossier, ou celui de l'AppImage ----------
// 1.3.5 (retour d'essai) : avant, le Flatpak basculait sur le dossier de l'AppImage dès que celui-ci existait, même sans aucune connexion
// dedans : tout semblait déconnecté. Il choisit maintenant UNE fois, le retient, et n'en change plus.
const CHOICE_FILE = 'dossier-flatpak.json';
const DATA_MARKS = ['donnees', 'Local State', 'legendary', 'gog', 'nile', 'aurelia'];
const LOGIN_FILES = [['legendary', 'user.json'], ['gog', 'auth.json'], ['nile', 'user.json']];   // n'existent que pour un compte connecté

// Date de la dernière connexion à un magasin dans ce dossier (0 : aucune). Seules les dates sont lues, jamais le contenu.
function lastLogin(dir, fsx) {
  const when = p => { try { const s = fsx.statSync(p); return s.isFile() ? s.mtimeMs : 0; } catch (e) { return 0; } };
  let t = 0;
  for (const f of LOGIN_FILES) t = Math.max(t, when(path.join(dir, ...f)));
  try { for (const n of fsx.readdirSync(path.join(dir, 'aurelia'))) t = Math.max(t, when(path.join(dir, 'aurelia', n))); } catch (e) { /* Steam jamais connecté ici */ }
  return t;
}

// own : dossier du Flatpak ; shared : dossier de l'AppImage. Rend le dossier à utiliser.
function pickFlatpakDir(own, shared, fsx) {
  const has = d => DATA_MARKS.some(n => { try { return fsx.existsSync(path.join(d, n)); } catch (e) { return false; } });
  let kept = '';
  try { kept = JSON.parse(fsx.readFileSync(path.join(own, CHOICE_FILE), 'utf8')).dossier; } catch (e) { /* pas encore choisi */ }
  if (kept === 'flatpak') return own;
  if (kept === 'appimage' && has(shared)) return shared;   // dossier de l'AppImage supprimé depuis : on rechoisit
  let name = 'flatpak';
  if (has(shared)) {
    if (!has(own)) name = 'appimage';   // première fois après l'AppImage : on reprend ses jeux et ses connexions
    else {   // les deux existent : celui de la connexion la plus récente (sans aucune connexion : comme avant, celui de l'AppImage)
      const a = lastLogin(shared, fsx), b = lastLogin(own, fsx);
      name = a >= b ? 'appimage' : 'flatpak';
    }
  }
  try { fsx.mkdirSync(own, { recursive: true }); fsx.writeFileSync(path.join(own, CHOICE_FILE), JSON.stringify({ dossier: name })); } catch (e) { /* on rechoisira */ }
  return name === 'appimage' ? shared : own;
}

module.exports = { pickUserDataDir, pickFlatpakDir, lastLogin, CHOICE_FILE, NEW_NAME, OLD_NAMES };
