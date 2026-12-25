'use strict';
// Journal lisible (1.1.1) : une ligne = « HH:MM:SS | [NIVEAU] | Source | message », l'heure LOCALE, un titre par jour (avec la date et le jour de la semaine),
// et à la fin de chaque jour un petit résumé (nombre d'entrées, avertissements, erreurs). Le fichier reste du texte simple, écrit à la suite (le plus récent en bas).
// Le processus principal lui donne « fs » ; testé par Node. Le journal ne contient ni mot de passe, ni jeton, ni code (règle du projet) :
// ce module ne fait que mettre en forme ce que les autres lui donnent.

const path = require('path');

const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const LINE = '-'.repeat(80);
const BANNER = '='.repeat(80) + '\n OMNI GAMING - JOURNAL D\'ACTIVITÉ\n Encodage : UTF-8 | Heures : locales | Le plus récent est en bas\n' + '='.repeat(80) + '\n';
const SRC_W = 16;

const pad2 = n => String(n).padStart(2, '0');
const dayKey = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const timeText = d => pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());

// Niveau d'une ligne d'après ses mots (les messages du programme sont en français et ne portent pas de niveau).
function levelOf(text) {
  const t = String(text);
  if (/unable to use parent for game drive/i.test(t)) return 'INFO';   // 1.2.15 : message habituel de Proton pour un jeu rangé dans /home ; le jeu marche
  if (/^erreur\b|\bErreur :|Error:|\bimpossible\b|a échoué|\béchec\b|illisible|ne répond pas|plantage|\bplanté\b|n'a pas pu|inattendue?\b/i.test(t)) return 'ERREUR';
  if (/refus|limite|introuvable|non lu|pas en https|trop long|abandonn|\bignoré|absent|manque|déconnect|expiré|\bretard/i.test(t)) return 'AVERT.';
  return 'INFO';
}

// « Source : message » → { source, message }. Un début trop long (plus de 16 caractères) donne une source raccourcie et laisse le message entier.
function splitSource(text) {
  const t = String(text);
  const m = /^([^:\n]{2,40}?) : (.*)$/s.exec(t);
  if (!m) return { source: 'Omni', message: t };
  const head = m[1].trim();
  if (head.length <= SRC_W) return { source: head, message: m[2] };
  const words = head.split(/\s+/);
  let src = words[0];
  if (words[1] && (src + ' ' + words[1]).length <= SRC_W) src += ' ' + words[1];
  return { source: src.slice(0, SRC_W), message: t };
}

function formatEntry(date, rawMessage) {
  const text = String(rawMessage == null ? '' : rawMessage).replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  const level = levelOf(text);
  const { source, message } = splitSource(text);
  const head = '  ' + timeText(date) + ' | ' + ('[' + level + ']').padEnd(8) + ' | ' + source.padEnd(SRC_W) + ' | ';
  const lines = message.split('\n');
  const indent = ' '.repeat(head.length);
  return { level, text: head + lines[0] + lines.slice(1).map(l => '\n' + indent + l).join('') + '\n' };
}

// 1.1.3 (demandé) : la date écrite en toutes lettres, « Mardi 2 janvier 2027 ».
const dayTitle = d => DAYS[d.getDay()] + ' ' + (d.getDate() === 1 ? '1er' : d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();

function dayHeader(date) {
  return '\n' + LINE + '\n ' + dayTitle(date) + '\n' + LINE + '\n';
}

// Le jour d'un titre déjà écrit (nouvelle écriture, ou « 2026-12-18 (Vendredi) » des versions d'avant) ; '' si la ligne n'est pas un titre.
function headerDay(line) {
  const old = /^ (\d{4}-\d{2}-\d{2}) \([A-Za-z]+\)\s*$/.exec(line);
  if (old) return old[1];
  const m = /^ (\S+) (1er|\d{1,2}) (\S+) (\d{4})\s*$/.exec(line);
  if (!m || !DAYS.includes(m[1]) || !MONTHS.includes(m[3])) return '';
  return m[4] + '-' + pad2(MONTHS.indexOf(m[3]) + 1) + '-' + pad2(parseInt(m[2], 10));
}

function summaryLine(c) {
  const w = c.warn, e = c.error;
  return '\n  Résumé du jour : ' + c.entries + (c.entries > 1 ? ' entrées' : ' entrée') + ' | ' + w + (w > 1 ? ' avertissements' : ' avertissement') + ' | ' + e + (e > 1 ? ' erreurs' : ' erreur') + '\n';
}

// Lit la fin d'un journal existant : dernier jour écrit et ce qu'il contient (pour que le résumé soit juste même après un redémarrage le même jour).
function scanTail(text) {
  const lines = String(text || '').split(/\r?\n/);
  let last = '';
  let from = -1;
  for (let i = 0; i < lines.length; i++) {
    const day = headerDay(lines[i]);
    if (day) { last = day; from = i; }
  }
  const c = { entries: 0, warn: 0, error: 0 };
  if (from >= 0) {
    for (let i = from + 1; i < lines.length; i++) {
      const m = /^ {2}\d\d:\d\d:\d\d \| \[(INFO|AVERT\.|ERREUR)\s*\]/.exec(lines[i]);
      if (!m) continue;
      c.entries++;
      if (m[1] === 'AVERT.') c.warn++; else if (m[1] === 'ERREUR') c.error++;
    }
  }
  return { day: last, counts: c };
}

// 1.3.12 (audit N3) : le journal n'était jamais raccourci. Au démarrage, au-delà d'1 Mo, il ne garde que les derniers jours (600 Ko environ).
const MAX_SIZE = 1024 * 1024;
const KEEP_SIZE = 600 * 1024;
const CUT_NOTE = '\n  (Les jours plus anciens ont été retirés pour gagner de la place.)\n';
function keepRecent(text) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l, i) => i > 0 && lines[i - 1] === LINE && headerDay(l));   // le premier jour entier
  return lines.slice(at > 0 ? at - 1 : 1).join('\n');   // un seul jour immense : ses dernières lignes
}

// L'écrivain : « fs » (appendFileSync, readFileSync, existsSync, statSync), le chemin du journal, une horloge.
function createWriter(deps) {
  const fs = deps.fs;
  const file = deps.file;
  const clock = deps.now || (() => new Date());
  let state = null;   // { day, counts }
  // 1.3.12 : dossier supprimé ou déplacé pendant qu'Omni tourne : il est refait.
  const append = text => {
    try { fs.appendFileSync(file, text); } catch (e) {
      if (!e || e.code !== 'ENOENT') throw e;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.appendFileSync(file, text);
    }
  };
  function init() {
    let size = 0;
    try { size = fs.existsSync(file) ? fs.statSync(file).size : 0; } catch (e) { size = 0; }
    if (!size) {
      append(BANNER);
      state = { day: '', counts: { entries: 0, warn: 0, error: 0 } };
      return;
    }
    let text = '';
    try {
      const fd = fs.openSync(file, 'r');
      try {
        const len = Math.min(size, size > MAX_SIZE ? KEEP_SIZE : 400000);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        text = buf.toString('utf8');
      } finally { fs.closeSync(fd); }
    } catch (e) { text = ''; }
    if (text && size > MAX_SIZE) {
      text = keepRecent(text);
      try { fs.writeFileSync(file, BANNER + CUT_NOTE + text); } catch (e) { /* on réessaiera au prochain démarrage */ }
    }
    const s = scanTail(text);
    state = { day: s.day, counts: s.counts };
  }
  function write(message) {
    const now = clock();
    if (!state) init();
    let out = '';
    const key = dayKey(now);
    if (state.day !== key) {
      if (state.day && state.counts.entries > 0) out += summaryLine(state.counts);
      out += dayHeader(now);
      state = { day: key, counts: { entries: 0, warn: 0, error: 0 } };
    }
    const e = formatEntry(now, message);
    state.counts.entries++;
    if (e.level === 'AVERT.') state.counts.warn++; else if (e.level === 'ERREUR') state.counts.error++;
    out += e.text;
    append(out);
  }
  return { write };
}

module.exports = { levelOf, splitSource, formatEntry, dayHeader, summaryLine, scanTail, keepRecent, createWriter, BANNER, MAX_SIZE, KEEP_SIZE };
