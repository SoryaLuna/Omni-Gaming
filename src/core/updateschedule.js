'use strict';
// Quand chercher une mise à jour d'Omni Gaming (0.37) : « toutes les 1 jour / 1 semaine / 1 mois », et (au choix) à chaque démarrage.
// Rien d'autre que du calcul : le programme garde seulement l'heure de la dernière recherche réussie dans les réglages (appUpdateLastCheck).

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const EVERY = { day: DAY, week: 7 * DAY, month: 30 * DAY };
const LABELS = { day: '1 jour', week: '1 semaine', month: '1 mois' };

function cleanEvery(v) { return Object.prototype.hasOwnProperty.call(EVERY, v) ? v : 'day'; }
function intervalMs(v) { return EVERY[cleanEvery(v)]; }

// La dernière recherche réussie est assez ancienne ? (jamais faite, ou horloge du PC remise en arrière : on cherche.)
function isDue(o) {
  const last = Number(o && o.last) || 0;
  const now = Number(o && o.now) || Date.now();
  if (!last) return true;
  if (last > now + 5 * 60 * 1000) return true;
  return now - last >= intervalMs(o && o.every);
}

// startup : on vient de lancer Omni Gaming. Avec « à chaque démarrage » on cherche toujours ; sinon seulement si le délai choisi est passé.
function shouldCheck(o) {
  const x = o || {};
  if (x.startup && x.atStart !== false) return true;
  return isDue(x);
}

module.exports = { EVERY, LABELS, cleanEvery, intervalMs, isDue, shouldCheck };
