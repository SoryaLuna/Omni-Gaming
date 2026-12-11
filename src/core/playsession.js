'use strict';
// Parties suivies par Omni Gaming : comment reconnaître le programme d'un jeu lancé depuis l'application, pour compter le temps passé
// (du démarrage à la fermeture du programme), connaître la dernière partie et savoir qu'un jeu est en cours (la manette d'Omni Gaming
// se met alors en pause, voir console.js). Lecture seule : on regarde seulement si un programme tourne, on n'y touche jamais.

const EXE_RE = /^[A-Za-z0-9_.-]+\.exe$/;

// Dossiers trop larges pour reconnaître un jeu (ils contiendraient d'autres programmes) : refusés.
function safeDir(p) {
  const d = String(p || '').trim().replace(/[\\/]+$/, '');
  if (!/^[A-Za-z]:[\\/]/.test(d) || /[\u0000-\u001f"<>|*?]/.test(d)) return '';
  const parts = d.split(/[\\/]+/).filter(Boolean);   // « C: », « Program Files », « Jeu »…
  if (parts.length < 3) return '';                    // « D:\Jeux » seul est trop large
  if (/^(windows|system32|program files( \(x86\))?|programdata|users)$/i.test(parts[parts.length - 1]) && parts.length < 4) return '';
  return d;
}

// Comment reconnaître le programme d'une source : son fichier .exe (nom) et/ou son dossier d'installation. null = suivi impossible.
function watchTarget(src) {
  if (!src) return null;
  const name = String(src.exe || '').split(/[\\/]/).pop();
  const exe = EXE_RE.test(name) ? name : '';
  const dir = safeDir(src.installPath) || (exe && /[\\/]/.test(String(src.exe)) ? safeDir(String(src.exe).replace(/[\\/][^\\/]*$/, '')) : '');
  if (!exe && !dir) return null;
  return { exe, dir };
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

module.exports = { EXE_RE, safeDir, watchTarget, inDir, isHelper };
