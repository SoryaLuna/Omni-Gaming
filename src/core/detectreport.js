'use strict';
// 0.40.3 : rapport de détection des jeux installés (Options › Outils › « Tester la détection des jeux installés »).
// Il montre, launcher par launcher, ce qu'Omni Gaming a lu sur le PC, ce qu'il a retenu, ce qu'il a écarté et pourquoi, puis pour chaque jeu
// installé d'où vient l'information. Lecture seule, rien n'est modifié par ce rapport.
// Le nom d'utilisateur du PC est remplacé par « <utilisateur> » (voir privacy.js) : le rapport peut être collé dans un message.

const { maskUser } = require('./privacy');

const WHY = {
  'steam-manifest': 'fiche appmanifest de Steam',
  'epic-item': 'fiche du launcher Epic (ancien)',
  'epic-item-ignored': 'fiche du launcher Epic (écartée en premier, reprise ensuite)',
  'epic-dat': 'liste LauncherInstalled.dat d\'Epic',
  'epic-jsonl': 'nouveau launcher Epic (installations.jsonl)',
  'legendary': 'installé par Legendary',
  'launcher-scan': 'lecture du launcher (registre ou dossiers habituels)',
  'disk-search': 'trouvé en cherchant sur les disques',
  'heroic': 'lu dans Heroic',
  'lutris': 'lu dans Lutris',
  'faugus': 'lu dans Faugus Launcher',
  'manual': 'fichier indiqué à la main',
  'steam-linux': 'fiche appmanifest de Steam'
};

const IGNORE_REASON = { dlc: 'extension (DLC)', category: 'catégorie inhabituelle', incomplete: 'installation incomplète', noid: 'sans identifiant' };

function why(code) { return WHY[code] || (code ? String(code) : 'origine non notée (jeu détecté avant la 0.40.3 : lance « Tester la détection »)'); }

// Tableau des jeux installés : une ligne par source installée.
function installedRows(library) {
  const rows = [];
  for (const g of (library && library.games) || []) {
    for (const src of g.sources || []) {
      if (!src.installed) continue;
      rows.push({ title: g.title, launcher: src.launcher, how: why(src.detectedBy) + (src.detectedBy === 'disk-search' && /^([A-Za-z]:)/.test(src.installPath || '') ? ' (' + src.installPath.slice(0, 2).toUpperCase() + ')' : ''), by: src.detectedBy || '', path: src.installPath || '', manual: !!src.installedManual });
    }
  }
  rows.sort((a, b) => (a.launcher || '').localeCompare(b.launcher || '') || (a.title || '').localeCompare(b.title || ''));
  return rows;
}

// Construit le rapport (objet simple, sans chemin masqué : le masque est posé par reportText()).
function buildReport(detect, library, extra) {
  const d = detect || {};
  const x = extra || {};
  const rows = installedRows(library);
  const byLauncher = {};
  for (const r of rows) byLauncher[r.launcher] = (byLauncher[r.launcher] || 0) + 1;
  return {
    at: new Date().toISOString(),
    platform: x.platform || process.platform,
    version: x.version || '',
    steam: d.steam || null,
    epic: d.epic || null,
    launchers: d.launchers || null,
    disks: d.disks || null,
    linux: d.linux || null,
    installedCount: rows.length,
    byLauncher,
    rows
  };
}

function reportText(rep, home) {
  const mask = t => maskUser(String(t == null ? '' : t), home);
  const L = [];
  L.push('Rapport de détection — Omni Gaming ' + (rep.version || '') + ' — ' + rep.platform + ' — ' + rep.at.slice(0, 19).replace('T', ' '));
  L.push('');
  L.push('Résumé : ' + rep.installedCount + ' jeu(x) installé(s) dans la bibliothèque'
    + (Object.keys(rep.byLauncher).length ? ' (' + Object.entries(rep.byLauncher).map(([k, v]) => k + ' ' + v).join(', ') + ')' : '') + '.');
  L.push('');

  const s = rep.steam;
  L.push('STEAM');
  if (!s) L.push('  Pas encore lu (Steam introuvable ou aucune synchronisation depuis le démarrage).');
  else {
    L.push('  Dossier de Steam : ' + mask(s.dir));
    L.push('  Bibliothèques lues : ' + (s.libraries || []).length + (s.libraries && s.libraries.length ? ' → ' + s.libraries.map(mask).join(' ; ') : ''));
    L.push('  Fiches appmanifest : ' + s.manifests + ' (installées : ' + s.installed + ', pas complètement installées : ' + s.notInstalled + ')');
    for (const w of s.warnings || []) L.push('  Avertissement : ' + mask(w));
  }
  L.push('');

  const e = rep.epic;
  L.push('EPIC GAMES');
  if (!e) L.push('  Pas encore lu.');
  else {
    const o = e.old || {}, dt = e.dat || {}, j = e.jsonl || {};
    L.push('  Ancien launcher (fiches .item) : ' + (o.found ? o.read + ' fiche(s) lue(s), ' + o.games + ' jeu(x) retenu(s)' : 'introuvable' + (o.path ? ' (' + mask(o.path) + ')' : '')));
    for (const ig of o.ignored || []) L.push('    écarté : ' + ig.title + ' — ' + (IGNORE_REASON[ig.reason] || ig.reason) + (ig.installPath ? ' (' + mask(ig.installPath) + ')' : ''));
    L.push('  LauncherInstalled.dat : ' + (dt.found ? dt.entries + ' entrée(s)' : 'introuvable' + (dt.path ? ' (' + mask(dt.path) + ')' : '')));
    L.push('  Nouveau launcher (installations.jsonl) : ' + (j.found ? j.entries + ' installation(s) retenue(s) sur ' + j.lines + ' ligne(s)' : 'introuvable' + (j.path ? ' (' + mask(j.path) + ')' : '')));
    for (const k of j.skipped || []) L.push('    écarté : ' + (IGNORE_REASON[k.reason] || k.reason));
    for (const u of j.unmatched || []) L.push('    installé mais pas dans ta bibliothèque Epic : ' + u.appName + (u.installPath ? ' (' + mask(u.installPath) + ')' : ''));
    if (e.recovered) L.push('  Jeux retrouvés grâce à un autre avis du launcher : ' + e.recovered);
    for (const w of e.warnings || []) L.push('  Avertissement : ' + mask(w));
  }
  L.push('');

  const l = rep.launchers;
  L.push('AUTRES LAUNCHERS (GOG, Ubisoft, EA, Battle.net, Xbox, Rockstar…)');
  if (!l) L.push('  Pas lus (lecture prévue sous Windows seulement, ou aucune synchronisation depuis le démarrage).');
  else {
    for (const ln of l.lines || []) L.push('  ' + mask(ln));
    if (!(l.lines || []).length) for (const f of l.found || []) L.push('  ' + f.name + ' : ' + f.games + ' jeu(x)');
  }
  L.push('');

  if (rep.linux) {
    L.push('LINUX');
    for (const ln of rep.linux.lines || []) L.push('  ' + mask(ln));
    for (const n of rep.linux.notInLibrary || []) L.push('  Installé dans ' + n.launcher + ' mais pas dans ta bibliothèque : ' + n.title + (n.path ? ' (' + mask(n.path) + ')' : ''));
    for (const w of rep.linux.warnings || []) L.push('  Avertissement : ' + mask(w));
    L.push('');
  }

  const dk = rep.disks;
  L.push('RECHERCHE SUR LES DISQUES');
  if (!dk) L.push('  Pas lancée (réglage « Chercher aussi sur les autres disques » désactivé, ou aucune recherche depuis le démarrage).');
  else {
    L.push('  Durée : ' + Math.round((dk.ms || 0) / 100) / 10 + ' s — disques examinés : ' + (dk.disks || []).length);
    for (const d of dk.disks || []) L.push('  ' + mask(d.root) + ' : ' + d.folders + ' dossier(s) lu(s), ' + d.found + ' jeu(x) trouvé(s)' + (d.timeout ? ', arrêté à la limite de temps' : '') + (d.errors ? ', ' + d.errors + ' accès refusé(s)' : ''));
    for (const n of dk.notInLibrary || []) L.push('  Trouvé sur le disque mais pas dans ta bibliothèque : ' + n.title + ' (' + n.launcher + ', ' + mask(n.path) + ')');
    for (const w of dk.warnings || []) L.push('  Avertissement : ' + mask(w));
  }
  L.push('');

  L.push('JEUX INSTALLÉS ET ORIGINE DE L\'INFORMATION');
  if (!rep.rows.length) L.push('  Aucun.');
  for (const r of rep.rows) L.push('  [' + r.launcher + '] ' + r.title + ' — ' + r.how + (r.path ? ' — ' + mask(r.path) : ''));
  return L.join('\n');
}

module.exports = { buildReport, reportText, installedRows, why, WHY };
