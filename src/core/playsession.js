'use strict';
// Parties suivies par Omni Gaming : comment reconnaître le programme d'un jeu lancé depuis l'application, pour compter le temps passé
// (du démarrage à la fermeture du programme), connaître la dernière partie et savoir qu'un jeu est en cours (la manette d'Omni Gaming
// se met alors en pause, voir console.js). Lecture seule : on regarde seulement si un programme tourne, on n'y touche jamais.

const EXE_RE = /^[A-Za-z0-9_.-]+\.exe$/;

// 0.39.0 : programmes qui ne sont JAMAIS le jeu mais seulement un moyen de le lancer (l'explorateur de fichiers pour les jeux Xbox / Microsoft Store,
// une console, un launcher). Ils tournent presque toujours : les surveiller faisait croire que la partie ne se terminait jamais (Omni ne revenait pas,
// et le temps de jeu continuait à grimper).
const WRAPPER_RE = /^(explorer|cmd|powershell|pwsh|conhost|wscript|cscript|rundll32|mshta|msiexec|start|wt|wsl|steam|steamwebhelper|epicgameslauncher|galaxyclient|upc|ubisoftconnect|eadesktop|origin|battle\.net|xboxpcapp|gamingservices|xboxapp)\.exe$/i;
const isWrapper = name => WRAPPER_RE.test(String(name || '').split(/[\\/]/).pop());

// Dossiers trop larges pour reconnaître un jeu (ils contiendraient d'autres programmes) : refusés.
function safeDir(p) {
  const d = String(p || '').trim().replace(/[\\/]+$/, '');
  if (!/^[A-Za-z]:[\\/]/.test(d) || /[\u0000-\u001f"<>|*?]/.test(d)) return '';
  const parts = d.split(/[\\/]+/).filter(Boolean);   // « C: », « Program Files », « Jeu »…
  if (parts.length < 3) return '';                    // « D:\Jeux » seul est trop large
  if (/^(windows|system32|program files( \(x86\))?|programdata|users)$/i.test(parts[parts.length - 1]) && parts.length < 4) return '';
  return d;
}

// 0.38.2 (Linux) : dossier d'installation absolu, jamais trop large (« /home/moi » ou « /opt » contiendraient d'autres programmes).
function safePosixDir(p) {
  const d = String(p || '').trim().replace(/\/+$/, '');
  if (!d.startsWith('/') || /[\u0000-\u001f"<>|*?\\]/.test(d)) return '';
  const parts = d.split('/').filter(Boolean);
  if (parts.length < 4) return '';                           // /home/moi/Jeux, /mnt/disque/Games : une bibliothèque entière, pas un jeu
  if (parts.includes('..') || parts.includes('.')) return '';
  if (parts[0] === 'run' && parts[1] === 'media' && parts.length < 5) return '';   // /run/media/moi/DISQUE : tout un disque
  // Dossier « de rangement » (et non d'un jeu) : jamais surveillé, sinon le moindre programme qui s'y trouve ferait croire qu'un jeu tourne.
  if (/^(bin|sbin|lib|lib64|usr|etc|var|tmp|proc|sys|dev|run|boot|root|home|mnt|media|opt|share|local|\.local|games?|jeux|steam|steamapps|common|downloads|documents|desktop|applications|appimages?|flatpak|snap)$/i.test(parts[parts.length - 1])) return '';
  return d;
}

// Comment reconnaître le programme d'une source : son fichier .exe (nom) et/ou son dossier d'installation. null = suivi impossible.
// 0.38.2 : « appid » (jeu Steam : Steam sait lui-même quel jeu tourne) et « posixDir » (dossier d'installation sous Linux) s'ajoutent quand ils existent.
function watchTarget(src) {
  if (!src) return null;
  const name = String(src.exe || '').split(/[\\/]/).pop();
  const watch = String(src.watchExe || '').split(/[\\/]/).pop();
  // « watchExe » (0.39.0) : le vrai programme du jeu quand le lancement passe par autre chose (Xbox : explorer.exe).
  const exe = watch && EXE_RE.test(watch) && !isWrapper(watch) ? watch : (EXE_RE.test(name) && !isWrapper(name) ? name : '');
  const dir = safeDir(src.installPath) || (exe && !isWrapper(name) && /[\\/]/.test(String(src.exe)) ? safeDir(String(src.exe).replace(/[\\/][^\\/]*$/, '')) : '');
  const appid = src.launcher === 'Steam' && /^\d+$/.test(String(src.externalId || '')) ? String(src.externalId) : '';
  const posixDir = safePosixDir(src.installPath) || (String(src.exe || '').startsWith('/') ? safePosixDir(String(src.exe).replace(/\/[^/]*$/, '')) : '');
  if (!exe && !dir && !appid && !posixDir) return null;
  const out = { exe, dir };
  if (appid) out.appid = appid;
  if (posixDir) out.posixDir = posixDir;
  return out;
}

// Un processus (nom, chemin) appartient-il au dossier d'un jeu ?
function inDir(procPath, dir) {
  if (!procPath || !dir) return false;
  const a = String(procPath).replace(/\//g, '\\').toLowerCase();
  const b = String(dir).replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase() + '\\';
  return a.startsWith(b);
}

// Quelques processus d'aide qui vivent dans le dossier d'un jeu mais ne sont pas le jeu (désinstalleur, installateur, redistribuables).
const HELPER_RE = /^(unins\d*|uninstall|setup|vcredist.*|dxsetup|dotnetfx.*|oalinst|crashreport.*|crashhandler.*|crashpad.*|unitycrashhandler.*|ue4prereq.*|installer|redist.*|beservice.*|easyanticheat.*)\.exe$/i;
const isHelper = name => HELPER_RE.test(String(name || ''));

module.exports = { EXE_RE, WRAPPER_RE, isWrapper, safeDir, safePosixDir, watchTarget, inDir, isHelper };
