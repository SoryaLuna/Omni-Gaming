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
    if (child.stdin) child.stdin.end();
  });
}

function lastLines(text) {
  return String(text || '').trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 300);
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

module.exports = { defaultExec, lastLines, lastJson };
