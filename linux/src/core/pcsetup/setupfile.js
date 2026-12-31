'use strict';
// 2.0.1 (demandé) : un « fichier de choix » gardé sur le téléphone, pour refaire un PC (premier démarrage + réglages d'Omni).
// Liste fermée : jamais de compte, de mot de passe, de clé, de chemin de dossier personnel ni de disque à formater.
const R = require('./resume');

// Les réglages d'Omni qui sont des choix, sans rien de personnel. Chaque valeur repasse par saveSettings, qui la vérifie.
const OMNI_KEYS = ['lang', 'newsLang', 'theme', 'themeExtras', 'customTheme', 'consoleTheme', 'themeDots', 'startPage', 'viewMode', 'gridDensity', 'uiScale', 'uiScaleConsole',
  'a11y', 'keys', 'padMap', 'consoleStyle', 'consoleSound', 'consoleSoundPack', 'consoleVolume', 'consoleGlyphs', 'consoleStick', 'consoleSaver', 'consoleParticles',
  'modeTransition', 'transitionSpeed', 'consoleAutoStart', 'minimizeOnLaunch', 'closeToTray', 'autoStartOs', 'steamQuietStart', 'savesAuto', 'installDialog', 'dlResume', 'dlAutoUpdate',
  'dlSlow', 'dlNotify', 'freeAlerts', 'autoEnrich', 'autoSyncStart', 'autoSyncEvery', 'autoSyncAfterGame', 'energySaver', 'adblock', 'blockPasskeys', 'msgPopup', 'msgPreview',
  'appAutoUpdate', 'appAutoRestart', 'appUpdateEvery', 'appUpdateAtStart', 'phoneSync', 'diskSearch'];
const MAX = 200 * 1024;

const cleanName = (name) => String(name || '').replace(/[\x00-\x1f\x7f<>\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
const omniChoices = (settings) => {
  const out = {};
  for (const k of OMNI_KEYS) if (settings && settings[k] !== undefined && settings[k] !== null) out[k] = settings[k];
  return out;
};
// Le premier démarrage : les mêmes listes fermées que pour la reprise (sans la page en cours).
function premierChoices(state) {
  const c = R.clean(state && typeof state === 'object' ? Object.assign({}, state, { v: 1, page: 'verify' }) : null);
  if (!c) return null;
  const { sel, opts, bloat, tb, profile, restore, mode, base, paths, wuFast, wuOther, system, values, formats, prefer } = c;
  const out = { sel, opts, bloat, tb, profile, restore, mode, base, paths, wuFast, wuOther };
  return system === 'linux' ? Object.assign(out, { system, values, formats, prefer }) : out;
}
// 2.1.1 : un fichier vient d'un PC sous Windows ou sous Linux ; ses choix de premier démarrage ne servent que sur le même système.
const fallbackName = (system) => (system === 'linux' ? 'PC Linux' : 'PC Windows');
const sameSystem = (premier, system) => (premier && (premier.system === 'linux') === (system === 'linux') ? premier : null);
function build({ name, premier, settings, version, at, system }) {
  const sys = system === 'linux' ? 'linux' : 'windows';
  return { app: 'omni', kind: 'choix', v: 1, system: sys, name: cleanName(name) || fallbackName(sys), version: String(version || ''), at: String(at || new Date().toISOString()),
    premier: sameSystem(premierChoices(premier), sys), omni: omniChoices(settings) };
}
// Un fichier qui revient du téléphone : revérifié en entier. → null s'il n'est pas utilisable.
function clean(file) {
  if (!file || typeof file !== 'object' || file.app !== 'omni' || file.kind !== 'choix' || file.v !== 1 || (file.system !== 'windows' && file.system !== 'linux')) return null;
  if (file.system === 'linux' && (!file.omni || typeof file.omni !== 'object')) return null;
  if (JSON.stringify(file).length > MAX) return null;
  const omni = omniChoices(file.omni && typeof file.omni === 'object' ? file.omni : {});
  return { app: 'omni', kind: 'choix', v: 1, system: file.system, name: cleanName(file.name) || fallbackName(file.system), version: String(file.version || '').slice(0, 20), at: String(file.at || '').slice(0, 30),
    premier: sameSystem(premierChoices(file.premier), file.system), omni };
}

module.exports = { OMNI_KEYS, cleanName, omniChoices, premierChoices, build, clean };
