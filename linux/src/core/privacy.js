'use strict';
// 0.40.3 : masquer le nom d'utilisateur (Windows ou Linux) dans les chemins qu'on écrit dans un rapport ou dans le journal.
// Aucun contenu de fichier n'est jamais copié ici : on ne change que des morceaux de chemins.

// « C:\Users\Marie\AppData\… » → « C:\Users\<utilisateur>\AppData\… » ; « /home/marie/.config/… » → « /home/<utilisateur>/.config/… ».
// Le nom de l'utilisateur courant est aussi remplacé ailleurs dans le texte (dossier de téléchargement renommé, par exemple), s'il fait au moins 3 caractères.
function maskUser(text, home) {
  let s = String(text == null ? '' : text);
  s = s.replace(/([A-Za-z]:[\\/]+Users[\\/]+)([^\\/:*?"<>|\r\n]+)/gi, '$1<utilisateur>');
  s = s.replace(/(\/(?:home|Users)\/)([^\/\s:*?"<>|]+)/g, '$1<utilisateur>');
  s = s.replace(/(\/run\/media\/)([^\/\s]+)/g, '$1<utilisateur>');
  s = s.replace(/(\/media\/)([^\/\s]+)/g, (m, a, b) => (/^(cdrom|floppy|usb)/i.test(b) ? m : a + '<utilisateur>'));
  const name = home ? String(home).split(/[\\/]+/).filter(Boolean).pop() : '';
  if (name && name.length >= 3 && name !== '<utilisateur>') {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(esc, 'gi'), '<utilisateur>');
  }
  return s;
}

// 1.1.10 (audit S5) : le nom d'un compte (pseudo, adresse e-mail, numéro) n'est affiché nulle part : il n'est donc pas envoyé à l'interface.
function noAccount(result) {
  if (!result || typeof result !== 'object' || Array.isArray(result) || !result.account) return result;
  return Object.assign({}, result, { account: '' });
}

module.exports = { maskUser, noAccount };
