'use strict';
// Petit outil utilisé par la fabrication automatique sur GitHub (.github/workflows/release.yml). Tu n'as jamais besoin de le lancer toi-même.
//
// Il fait deux choses, sur la copie du projet que GitHub prépare (jamais sur tes fichiers) :
//  1. il lit le numéro de version dans package.json et vérifie qu'il est bien de la forme 1.2.3 ;
//  2. il indique à l'outil de fabrication OÙ publier : le dépôt GitHub courant (variable GITHUB_REPOSITORY, « proprietaire/depot »).
//     Grâce à cela, personne n'a besoin d'écrire son nom d'utilisateur GitHub dans un fichier, et le programme installé sait
//     tout seul où chercher ses mises à jour (cette adresse est inscrite dans le .exe au moment de sa fabrication).
//
// Utilisation (par GitHub) :  node scripts/preparer-release.js
// Sortie : « version=0.35.0 » et « tag=v0.35.0 » écrits dans le fichier indiqué par GITHUB_OUTPUT (et affichés).

const fs = require('fs');
const path = require('path');

const VERSION_RE = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;
const SLUG_RE = /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})$/;

function checkVersion(v) {
  const s = String(v == null ? '' : v).trim();
  if (!VERSION_RE.test(s)) throw new Error('Le numéro de version « ' + s.slice(0, 30) + ' » n\'est pas de la forme 1.2.3 (trois nombres séparés par des points). Corrige-le dans package.json.');
  return s;
}

function parseSlug(slug) {
  const m = SLUG_RE.exec(String(slug || '').trim());
  if (!m) throw new Error('Impossible de savoir dans quel dépôt GitHub publier (« ' + String(slug || '').slice(0, 60) + ' »).');
  return { owner: m[1], repo: m[2] };
}

// Renvoie une copie de package.json où « build.publish » désigne le dépôt GitHub ; le reste est inchangé.
function withPublish(pkg, slug) {
  const { owner, repo } = parseSlug(slug);
  const out = JSON.parse(JSON.stringify(pkg));
  out.build = out.build || {};
  out.build.publish = [{ provider: 'github', owner, repo, releaseType: 'release' }];
  return out;
}

function main(env, cwd, log) {
  const file = path.join(cwd, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const version = checkVersion(pkg.version);
  const next = withPublish(pkg, env.GITHUB_REPOSITORY);
  fs.writeFileSync(file, JSON.stringify(next, null, 2) + '\n', 'utf8');
  const lines = ['version=' + version, 'tag=v' + version];
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, lines.join('\n') + '\n', 'utf8');
  log('Version ' + version + ' ; publication dans ' + env.GITHUB_REPOSITORY + '.');
  return { version, tag: 'v' + version };
}

if (require.main === module) {
  try { main(process.env, process.cwd(), m => console.log(m)); }
  catch (e) { console.error('ERREUR : ' + (e && e.message ? e.message : e)); process.exit(1); }
}

module.exports = { checkVersion, parseSlug, withPublish, main };
