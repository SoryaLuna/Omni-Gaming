'use strict';
// Omni Gaming 1.3.12 (audit B4) : les certificats de l'ordinateur.
// Les demandes Internet d'Omni passent par Node, qui ne connaît que sa propre liste de certificats. Un antivirus ou un réseau d'entreprise qui
// inspecte le https ajoute le sien à ceux de l'ordinateur : les navigateurs l'acceptent, mais Omni ne pouvait plus lire les jeux ni télécharger
// ses outils. On ajoute donc à Node les certificats de l'ordinateur. Rien n'est désactivé : un certificat inconnu des deux est toujours refusé.

const nodefs = require('fs');

// Ce qu'écrivent Legendary, gogdl et Nile (Python) quand ils refusent un certificat.
const REFUSED = /CERTIFICATE_VERIFY_FAILED|SSLCertVerificationError|certificate verify failed/i;

// o : { tls (module « tls » de Node), file (où écrire la liste pour les outils des magasins), fs, log }
function createCerts(o) {
  const fs = o.fs || nodefs;
  const log = o.log || (() => {});
  const can = typeof o.tls.getCACertificates === 'function' && typeof o.tls.setDefaultCACertificates === 'function';
  let env = null;   // réglages à donner aux outils, une fois qu'un certificat a été refusé

  // À la première demande Internet (pas au démarrage : lire tous les certificats prend un instant). Renvoie le nombre de certificats ajoutés.
  let added = -1;
  function trust() {
    if (added >= 0) return added;
    added = 0;
    if (!can) return added;
    try {
      const known = o.tls.getCACertificates('default');
      const seen = new Set(known);
      const extra = o.tls.getCACertificates('system').filter(c => !seen.has(c) && seen.add(c));
      if (extra.length) o.tls.setDefaultCACertificates(known.concat(extra));
      added = extra.length;
    } catch (e) {
      log('Internet : certificats de l\'ordinateur illisibles (' + (e && e.message ? e.message : e) + ').');
    }
    return added;
  }

  // Un outil vient d'échouer. Si c'est un certificat refusé, écrit la même liste pour lui et renvoie true (une seule fois) : l'appelant recommence.
  async function retry(text) {
    if (env || !can || !REFUSED.test(String(text || ''))) return false;
    trust();
    try {
      await fs.promises.writeFile(o.file, o.tls.getCACertificates('default').join('\n') + '\n', 'utf8');
      env = { REQUESTS_CA_BUNDLE: o.file, SSL_CERT_FILE: o.file };
      log('Internet : un certificat a été refusé par un outil ; ceux de l\'ordinateur lui sont donnés (antivirus ou réseau qui inspecte le https).');
      return true;
    } catch (e) {
      log('Internet : liste des certificats non écrite (' + (e && e.message ? e.message : e) + ').');
      return false;
    }
  }

  return { trust, retry, toolEnv: () => env || {} };
}

module.exports = { createCerts, REFUSED };
