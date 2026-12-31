'use strict';
// Omni 2.1.2 (demandé) : sous Linux, créer un compte depuis Omni, comme sous Windows. Ici : le nom affiché, et le nom de connexion qu'on en tire.
// Le script (scripts/account.sh) est lancé par « pkexec » ; le mot de passe ne passe que par l'entrée standard.
function loginOf(name) {
  return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9_-]+/g, '').replace(/^[^a-z_]+/, '').slice(0, 32);
}
// « : » et la virgule séparent des champs dans le fichier des comptes : refusés, comme les retours à la ligne.
const goodName = (name) => { const n = String(name || '').trim(); return n.length > 0 && n.length <= 32 && !/[:,\u0000-\u001f\u007f]/.test(n) && !!loginOf(n); };

module.exports = { loginOf, goodName };
