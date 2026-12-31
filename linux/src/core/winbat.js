'use strict';
// Lancer un fichier .bat ou .cmd choisi comme programme d'un jeu (Windows).
// Les versions récentes de Node refusent de lancer un .bat ou .cmd sans passer par l'interpréteur de commandes (erreur EINVAL, correctif de sécurité
// d'avril 2024). On passe donc par « cmd.exe /d /s /c », mais SANS jamais laisser le texte d'un réglage ouvrir une porte à l'interpréteur :
//  - le chemin du fichier et chaque argument sont mis entre guillemets ;
//  - un guillemet, un « % » (variable d'environnement) ou un saut de ligne dans le chemin ou un argument fait refuser le lancement, au lieu de le laisser
//    passer ; tout le reste (&, |, <, >, ^) est inoffensif entre guillemets.

const BATCH_RE = /\.(bat|cmd)$/i;
const UNSAFE = /["%\r\n\0]/;

function isBatch(file) { return BATCH_RE.test(String(file || '')); }

// Retourne { file, args, options } à donner à child_process.spawn, ou { error } (texte) si le chemin ou un argument n'est pas acceptable.
function batchLaunch(exe, args, opts) {
  const o = opts || {};
  const list = Array.isArray(args) ? args.map(String) : [];
  if (UNSAFE.test(String(exe))) return { error: 'Ce chemin contient un caractère interdit pour un fichier .bat ou .cmd (guillemet, « % » ou saut de ligne).' };
  for (const a of list) {
    if (UNSAFE.test(a)) return { error: 'Les arguments d\'un fichier .bat ou .cmd ne peuvent pas contenir de guillemet, de « % » ni de saut de ligne.' };
  }
  const line = [exe].concat(list).map(x => '"' + x + '"').join(' ');
  return {
    file: o.comspec || 'cmd.exe',
    // /d : sans commandes de démarrage automatiques ; /s : retire seulement la première et la dernière paire de guillemets ; /c : exécuter puis fermer.
    args: ['/d', '/s', '/c', '"' + line + '"'],
    options: { windowsVerbatimArguments: true, windowsHide: false }
  };
}

module.exports = { isBatch, batchLaunch, UNSAFE };
