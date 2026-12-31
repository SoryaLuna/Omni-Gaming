// Omni pour Android : y a-t-il une version plus récente sur GitHub ? (2.0.1)
// On lit la dernière version publiée et on garde son fichier « OmniAndroid-X.Y.Z.apk ». Rien d'autre : pas de brouillon, pas de préversion.
// Android refuse de toute façon une application signée avec une autre clé : un faux fichier ne peut pas remplacer Omni.
'use strict';

const FROM = 'https://github.com/SoryaLuna/';
const NAME = /^OmniAndroid-(\d{1,3}\.\d{1,3}\.\d{1,3})\.apk$/;

// « 2.1.5.1 » : une correction d'essai pour le téléphone seul ; le 4e nombre vaut 0 quand il n'y en a pas.
const parts = v => (/^\d{1,3}\.\d{1,3}\.\d{1,3}(\.\d{1,2})?$/.test(v) ? v.split('.').map(Number) : null);
function newer(candidate, current) {
  const a = parts(candidate), b = parts(current);
  if (!a || !b) return false;
  for (let i = 0; i < 4; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  return false;
}
const code = v => { const p = parts(v); return p ? p[0] * 10000 + p[1] * 100 + p[2] + (p[3] || 0) : 0; };

// text : la réponse de GitHub. → null si la réponse est illisible ;
// { version: '' } s'il n'y a rien de plus récent ; { version, code, url, size, sha256 } sinon.
function pick(text, current) {
  let release;
  try { release = JSON.parse(text); } catch (e) { return null; }
  if (!release || !Array.isArray(release.assets)) return null;
  if (release.draft || release.prerelease) return { version: '' };
  for (const a of release.assets) {
    const m = a && NAME.exec(String(a.name || ''));
    const url = String((a && a.browser_download_url) || '');
    if (!m || !url.startsWith(FROM) || !/^[\w\-./:%]+$/.test(url) || !newer(m[1], current)) continue;
    const digest = /^sha256:([0-9a-f]{64})$/i.exec(String(a.digest || ''));
    return { version: m[1], code: code(m[1]), url, size: Number(a.size) || 0, sha256: digest ? digest[1].toLowerCase() : '' };
  }
  return { version: '' };
}

module.exports = { pick, newer, code };
