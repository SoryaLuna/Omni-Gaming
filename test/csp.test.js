'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

// La politique de sécurité de la page : les pochettes ne viennent que des serveurs des launchers connus, rien d'autre.
const html = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'index.html'), 'utf8');
const csp = (/Content-Security-Policy"\s+content="([^"]+)"/.exec(html) || [])[1] || '';
const directive = name => ((csp.split(';').map(x => x.trim()).find(x => x.startsWith(name + ' ')) || '').split(/\s+/).slice(1));

test('la page n\'ouvre aucune connexion réseau et n\'exécute que ses propres scripts', () => {
  assert.ok(csp, 'une politique est déclarée');
  assert.deepStrictEqual(directive('default-src'), ["'none'"]);
  assert.deepStrictEqual(directive('script-src'), ["'self'"]);
  assert.deepStrictEqual(directive('connect-src'), ["'none'"]);
});

test('les images des launchers connus sont autorisées, pas n\'importe quel site', () => {
  const img = directive('img-src');
  for (const host of ['https://*.steamstatic.com', 'https://*.epicgames.com', 'https://*.gog-statics.com', 'https://*.media-amazon.com']) {
    assert.ok(img.includes(host), host + ' absent de img-src : ' + img.join(' '));
  }
  for (const host of ['https://*.s-microsoft.com', 'https://*.xboxlive.com', 'https://*.microsoft.com']) assert.ok(!img.includes(host), host + ' n\'est plus nécessaire (plus de connexion Xbox)');
  assert.ok(!img.includes('*') && !img.includes('https:') && !img.includes('http:'), 'pas de joker global');
});
