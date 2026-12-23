'use strict';
// 1.1.1 : chaque lien que l'interface demande d'ouvrir (call('openLink', 'https://…')) doit être dans la liste des liens autorisés de main.js
// (le bouton « Ouvrir mes clés API » d'itch.io était refusé en silence : « Lien non autorisé »).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('tous les liens d\'« openLink » de l\'interface sont autorisés, y compris la connexion itch.io', () => {
  const main = read('src/main.js');
  const block = /const HELP_LINKS = \[([\s\S]*?)\];/.exec(main)[1];
  const allowed = [...block.matchAll(/'(https:\/\/[^']+)'/g)].map(m => m[1]);
  const asked = new Set();
  for (const f of ['src/renderer/app.js', 'src/renderer/console.js', 'src/renderer/onboarding.js']) {
    for (const m of read(f).matchAll(/call\('openLink',\s*'(https:\/\/[^']+)'/g)) asked.add(m[1]);
  }
  assert.ok(asked.has('https://itch.io/login') && asked.has('https://itch.io/user/settings/api-keys'));
  for (const u of asked) assert.ok(allowed.includes(u), 'lien non autorisé : ' + u);
});

test('1.1.1 succès Steam : « clé API manquante » met l\'API en pause 24 h dès le premier refus (au lieu de 30 min, 36 lignes de journal en 3 jours)', () => {
  const { Service } = require('../src/core/service');
  let t = 1000000;
  const logs = [];
  const svc = { clock: () => t, log: m => logs.push(m) };
  Service.prototype._achApiFailed.call(svc, 'Steam a répondu HTTP 400 pour les succès (« Required parameter \'key\' is missing »).');
  assert.strictEqual(Service.prototype._achApiPaused.call(svc), true);
  t += 23 * 3600 * 1000;
  assert.strictEqual(Service.prototype._achApiPaused.call(svc), true, 'encore en pause après 23 h');
  t += 2 * 3600 * 1000;
  assert.strictEqual(Service.prototype._achApiPaused.call(svc), false, 'réessayée après 24 h');
  assert.ok(logs.some(l => /clé API personnelle/.test(l) && /24 h/.test(l)));
});
