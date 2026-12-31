'use strict';
// 1.1.3 (demandé) : « Recherche automatique ou manuelle », une case par launcher (accueil et Options).
// Case décochée : Omni ne cherche plus les jeux de ce launcher ; ses jeux trouvés tout seuls sont MIS DE CÔTÉ (pas effacés),
// avec leurs favoris, notes et temps de jeu. Case recochée : ils reviennent.
const { canonicalLauncher } = require('./launchers');

const DETECTABLE = ['Steam', 'Epic', 'GOG', 'Amazon', 'EA', 'Ubisoft', 'Battle.net', 'Rockstar', 'Xbox', 'itch.io', 'Riot', 'XIVLauncher'];

const cleanOff = list => [...new Set((Array.isArray(list) ? list : []).map(String))].filter(n => DETECTABLE.includes(n));

// Ajouté à la main (ou installé par Omni) : jamais mis de côté.
const keptByHand = s => !!(s.installedManual || s.omniInstalled || (!s.externalId && s.exe));
const goes = (s, off) => off.includes(canonicalLauncher(s.launcher)) && !keptByHand(s);

function countFound(library, launchers) {
  let n = 0;
  for (const g of library.games) if (g.sources.length && g.sources.every(s => goes(s, launchers))) n++;
  return n;
}

// Met de côté les sources des launchers décochés. Un jeu qui n'a plus aucune source quitte la liste, entier.
function park(library, launchers) {
  const parked = library.parked || [];
  const kept = [];
  let games = 0;
  for (const g of library.games) {
    const out = g.sources.filter(s => goes(s, launchers));
    if (!out.length) { kept.push(g); continue; }
    if (out.length === g.sources.length) { parked.push(g); games++; continue; }
    g.sources = g.sources.filter(s => !goes(s, launchers));
    parked.push({ id: g.id, key: g.key, title: g.title, partial: true, sources: out });
    kept.push(g);
  }
  library.games = kept;
  library.parked = parked;
  return games;
}

const sameSource = (a, b) => a.launcher === b.launcher && String(a.externalId || '') === String(b.externalId || '') && String(a.exe || '') === String(b.exe || '');

// Ramène ce qui avait été mis de côté pour les launchers recochés.
function restore(library, launchers) {
  const rest = [];
  let games = 0;
  for (const p of library.parked || []) {
    const back = p.sources.filter(s => launchers.includes(canonicalLauncher(s.launcher)));
    if (!back.length) { rest.push(p); continue; }
    const stay = p.sources.filter(s => !back.includes(s));
    let g = library.games.find(x => x.id === p.id) || library.games.find(x => x.key === p.key);
    if (!g) {
      if (p.partial) g = null;
      else { g = Object.assign({}, p, { sources: [] }); library.games.push(g); games++; }
    }
    if (g) {
      for (const s of back) if (!g.sources.some(x => sameSource(x, s))) g.sources.push(s);
      if (stay.length) rest.push({ id: g.id, key: g.key, title: g.title, partial: true, sources: stay });
    } else rest.push(p);   // le jeu principal n'est pas là : on garde tout de côté
  }
  library.parked = rest;
  return games;
}

module.exports = { DETECTABLE, cleanOff, park, restore, countFound, keptByHand };
