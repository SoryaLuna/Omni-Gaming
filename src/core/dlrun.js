'use strict';
// 1.0.1 (test) : lancer un programme de téléchargement (Legendary pour Epic, gogdl pour GOG, Nile pour Amazon) et suivre ce qu'il écrit.
//
// - les arguments sont toujours une liste (jamais un texte interprété par un shell) ;
// - on lit la sortie ligne par ligne pour en tirer l'avancement (pourcentage, débit, temps restant) ;
// - « Annuler » arrête tout le programme, y compris les programmes qu'il a lancés (sous Windows, un .exe PyInstaller en lance un second :
//   arrêter seulement le premier laisserait le téléchargement continuer) ;
// - ni les arguments ni la sortie complète ne vont dans le journal : seules les dernières lignes, en cas d'échec.
const { spawn, execFile } = require('child_process');

// Arrête le programme et ses « enfants ». Retourne tout de suite ; l'arrêt se termine en arrière-plan.
function killTree(child, platform, execImpl) {
  if (!child) return;
  try { child.kill(); } catch (e) { /* déjà terminé */ }
  const pid = child.pid;
  if ((platform || process.platform) === 'win32' && Number.isInteger(pid) && pid > 0) {
    try { (execImpl || execFile)('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch (e) { /* tant pis */ }
  }
}

const UNITS = { b: 1, kb: 1024, kib: 1024, mb: 1048576, mib: 1048576, gb: 1073741824, gib: 1073741824 };
const toBytes = (n, unit) => Math.round(Number(n) * (UNITS[String(unit || 'b').toLowerCase()] || 1));
const hms = (h, m, s) => Number(h) * 3600 + Number(m) * 60 + Number(s);

// gogdl écrit (comme Legendary) :  = Progress: 12.34 123456/1234567, Running for 00:00:10, ETA: 00:01:20
//                                  + Download\t- 2.55 MiB/s (raw) / 14.18 MiB/s (decompressed)
// Le pourcentage est recalculé depuis les octets : la forme exacte du premier nombre (0-1 ou 0-100 ; avec ou sans « % ») n'a pas d'importance.
function parseGogProgress(line) {
  const s = String(line || '');
  let m = /Progress:\s*[\d.]+\s*%?\s*(\d+)\s*\/\s*(\d+)/.exec(s);
  if (m) {
    const done = Number(m[1]);
    const total = Number(m[2]);
    const out = { bytesDone: done, bytesTotal: total };
    if (total > 0) out.percent = Math.max(0, Math.min(100, done / total * 100));
    const e = /ETA:?\s*(\d+):(\d+):(\d+)/.exec(s);
    if (e) out.etaSeconds = hms(e[1], e[2], e[3]);
    return out;
  }
  m = /Download\s*-\s*([\d.]+)\s*MiB\/s\s*\(raw\)/.exec(s);
  if (m) return { speed: Number(m[1]) * 1048576 };
  return null;
}

// Nile : la forme exacte de sa sortie n'a pas pu être vérifiée (pas de réseau) : lecture tolérante, et l'affichage sait se passer d'un pourcentage.
function parseNileProgress(line) {
  const s = String(line || '');
  const out = {};
  const p = /(\d{1,3}(?:[.,]\d+)?)\s*%/.exec(s);
  if (p) { const v = Number(p[1].replace(',', '.')); if (v >= 0 && v <= 100) out.percent = v; }
  const sp = /([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB)\s*\/\s*s/i.exec(s);
  if (sp) out.speed = toBytes(sp[1], sp[2]);
  const e = /ETA\D{0,6}(\d+):(\d+):(\d+)/i.exec(s);
  if (e) out.etaSeconds = hms(e[1], e[2], e[3]);
  return Object.keys(out).length ? out : null;
}

// Lance le programme. Retourne { done, cancel } ; « done » se termine avec { code, canceled, tail }.
function runDownload(opts) {
  const o = opts || {};
  const spawnImpl = o.spawn || spawn;
  const log = o.log || (() => {});
  const tail = [];
  let canceled = false;
  let child;
  const feed = (chunk, st) => {
    st.buf += String(chunk);
    if (st.buf.length > 20000) st.buf = st.buf.slice(-5000);   // une sortie sans fin de ligne ne doit pas grossir sans limite
    const parts = st.buf.split(/\r|\n/);
    st.buf = parts.pop();
    for (const line of parts) {
      const t = line.trim();
      if (!t) continue;
      tail.push(t.slice(0, 300));
      if (tail.length > 12) tail.shift();
      let p = null;
      try { p = o.parseLine ? o.parseLine(t) : null; } catch (e) { p = null; }
      if (p && o.onProgress) { try { o.onProgress(p); } catch (e) { /* l'affichage ne doit jamais arrêter le téléchargement */ } }
    }
  };
  const out = { buf: '' };
  const err = { buf: '' };
  const done = new Promise(resolve => {
    let finished = false;
    const end = (r) => { if (!finished) { finished = true; resolve(r); } };
    try {
      child = spawnImpl(o.file, o.args || [], { env: o.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      end({ code: -1, canceled: false, tail: String(e && e.message ? e.message : e) });
      return;
    }
    if (child.stdout) child.stdout.on('data', c => feed(c, out));
    if (child.stderr) child.stderr.on('data', c => feed(c, err));
    child.once('error', e => end({ code: -1, canceled, tail: String(e && e.message ? e.message : e) }));
    child.once('close', code => {
      feed('\n', out); feed('\n', err);
      if (code !== 0 && !canceled) log((o.label || 'Téléchargement') + ' : code ' + code + ' — ' + tail.slice(-3).join(' | ').slice(0, 500));
      end({ code: typeof code === 'number' ? code : -1, canceled, tail: tail.join('\n') });
    });
  });
  return { done, cancel: () => { canceled = true; killTree(child, o.platform, o.killExec); } };
}

// 1.0.2 : Aurelia (Steam) n'a pas de format de ligne documenté : même lecture tolérante que Nile.
const parseLooseProgress = parseNileProgress;

module.exports = { killTree, runDownload, parseGogProgress, parseNileProgress, parseLooseProgress, toBytes };
