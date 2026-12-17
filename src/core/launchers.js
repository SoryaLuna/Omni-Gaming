'use strict';
const { foldText } = require('./normalize');

const LAUNCHERS = ['Steam', 'Epic', 'GOG', 'EA', 'Ubisoft', 'Battle.net', 'Xbox', 'Amazon', 'Rockstar', 'Riot', 'XIVLauncher', 'itch.io', 'Manuel'];

const ALIASES = {
  steam: 'Steam', 'steam family sharing': 'Steam', 'steam family': 'Steam',
  epic: 'Epic', 'epic games': 'Epic', 'epic games store': 'Epic', egs: 'Epic',
  gog: 'GOG', 'gog galaxy': 'GOG', 'gog com': 'GOG',
  ea: 'EA', 'ea app': 'EA', 'ea desktop': 'EA', origin: 'EA', 'electronic arts': 'EA',
  ubisoft: 'Ubisoft', 'ubisoft connect': 'Ubisoft', uplay: 'Ubisoft',
  'battle net': 'Battle.net', battlenet: 'Battle.net', blizzard: 'Battle.net',
  xbox: 'Xbox', 'xbox game pass': 'Xbox', 'microsoft store': 'Xbox', 'xbox app': 'Xbox',
  amazon: 'Amazon', 'amazon games': 'Amazon', 'prime gaming': 'Amazon',
  rockstar: 'Rockstar', 'rockstar games': 'Rockstar', 'rockstar games launcher': 'Rockstar',
  riot: 'Riot', 'riot games': 'Riot', 'riot client': 'Riot',
  xivlauncher: 'XIVLauncher', 'xiv launcher': 'XIVLauncher', ffxiv: 'XIVLauncher', 'final fantasy xiv': 'XIVLauncher',
  itch: 'itch.io', 'itch io': 'itch.io', itchio: 'itch.io',
  manuel: 'Manuel', manual: 'Manuel', unknown: 'Manuel', inconnu: 'Manuel', none: 'Manuel', aucun: 'Manuel', custom: 'Manuel', autre: 'Manuel', other: 'Manuel'
};

// Ramène un nom de launcher écrit de façon libre vers un nom connu.
function canonicalLauncher(name) {
  const raw = String(name == null ? '' : name).trim();
  if (!raw) return 'Manuel';
  const k = foldText(raw).replace(/[^a-z0-9]+/g, ' ').trim();
  return ALIASES[k] || raw;
}

module.exports = { LAUNCHERS, canonicalLauncher };
