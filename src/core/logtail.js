'use strict';
// Diagnostic à coller dans un message : les dernières lignes du journal, nettoyées.
// Le journal ne contient déjà ni mot de passe, ni jeton, ni code ; on retire en plus, par prudence, tout ce qui
// y ressemble (longues suites de caractères, adresses e-mail, chemins de dossier personnel).

const MAX_LINES = 150;
const MAX_CHARS = 18000;   // sous la limite de la copie (20 000 caractères)

function redact(line) {
  return String(line)
    .replace(/[A-Za-z0-9._~+/=-]{40,}/g, '«…»')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '«e-mail»')
    .replace(/([A-Za-z]:\\Users\\)[^\\\s]+/gi, '$1«utilisateur»')
    .replace(/(\/(?:home|Users)\/)[^/\s]+/g, '$1«utilisateur»');
}

// Les dernières lignes utiles du journal (au plus MAX_LINES, MAX_CHARS caractères), nettoyées.
function tail(text, opts) {
  const o = opts || {};
  const maxLines = o.maxLines || MAX_LINES;
  const maxChars = o.maxChars || MAX_CHARS;
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n').filter(l => l.trim()).slice(-maxLines).map(redact);
  let out = lines.join('\n');
  if (out.length > maxChars) out = out.slice(out.length - maxChars).replace(/^[^\n]*\n/, '');
  return out;
}

module.exports = { tail, redact, MAX_LINES, MAX_CHARS };
