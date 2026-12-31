'use strict';
// Lancement d'un programme sans passer par un shell : les arguments sont toujours une liste, jamais un texte à interpréter.
const { execFile } = require('child_process');

function defaultExec(file, args, opts) {
  const o = opts || {};
  return new Promise(resolve => {
    const child = execFile(file, args, {
      env: o.env, timeout: o.timeout || 30000, windowsHide: true, maxBuffer: 64 * 1024 * 1024
    }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : -1) : 0,
        stdout: String(stdout || ''), stderr: String(stderr || ''),
        timedOut: !!(err && err.killed), error: err && typeof err.code === 'string' ? err.code : ''
      });
    });
    if (child.stdin) { child.stdin.on('error', () => {}); child.stdin.end(o.input === undefined ? undefined : String(o.input)); }   // 2.1.2 : « input » : un mot de passe ne passe que par là
  });
}

// 1.3.12 (audit S3) : ce qu'un outil écrit peut aller dans journal.txt. Les codes, jetons et adresses e-mail sont cachés, pour tous les magasins.
function hideSecrets(text) {
  return String(text || '')
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9+/_.=~-]{8,}/gi, '$1 …')
    .replace(/[^\s=:"'<>]+@[^\s=:"'<>]+\.[a-z]{2,}/gi, '…')
    .replace(/((?:token|secret|verifier|password)["']?\s*[=:]\s*["']?)[^\s"'&,;}]{4,}/gi, '$1…')
    .replace(/((?:^|[^a-z])(?:code|serial|sid|api_?key)["']?\s*[=:]\s*["']?)[^\s"'&,;}]{8,}/gi, '$1…')
    .replace(/((?:logged in as|connected as|account(?: name)?:)\s*).+/gi, '$1…')
    .replace(/[A-Za-z0-9+_=-]{32,}/g, '…');
}

function lastLines(text, max) {
  return hideSecrets(String(text || '').trim().split(/\r?\n/).slice(-3).join(' | ')).slice(0, max || 300);
}

// Dernière ligne de la sortie qui est un objet JSON (les avertissements éventuels sont ignorés).
function lastJson(text) {
  const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i][0] === '{' || lines[i][0] === '[' || lines[i] === 'null') {
      try { return JSON.parse(lines[i]); } catch (e) { /* ligne suivante */ }
    }
  }
  return undefined;
}

// 1.1.1 : lit un JSON écrit sur UNE ou PLUSIEURS lignes (une réponse « jolie » d'un outil, indentée, passait pour illisible avec lastJson, qui ne lit qu'une ligne).
// Essaie : tout le texte ; puis du premier « { » (ou « [ ») au dernier « } » (ou « ] ») ; puis la dernière ligne JSON (lastJson).
function anyJson(text) {
  const s = String(text || '').trim();
  if (!s) return undefined;
  try { const v = JSON.parse(s); if (v !== null && typeof v === 'object') return v; } catch (e) { /* suite */ }
  for (const [open, close] of [['{', '}'], ['[', ']']]) {
    const i = s.indexOf(open);
    const j = s.lastIndexOf(close);
    if (i >= 0 && j > i) { try { const v = JSON.parse(s.slice(i, j + 1)); if (v !== null && typeof v === 'object') return v; } catch (e) { /* suite */ } }
  }
  return lastJson(s);
}

module.exports = { defaultExec, hideSecrets, lastLines, lastJson, anyJson };
