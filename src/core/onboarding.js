'use strict';
// Écran de bienvenue (1.0) : quand il s'affiche, jusqu'où l'utilisateur en est, et surtout quand il ne doit plus jamais revenir.
//
// Règle voulue par l'auteur :
//  - il apparaît à la première installation, et pour ceux qui passent d'une version 0.40.3 (ou plus ancienne) à la 1.0 ;
//  - il ne revient PAS quand on passe de la 1.0 à la 1.1 ou plus (même si on l'avait fermé sans le terminer) ;
//  - quelqu'un qui installe pour la première fois la 1.1 (ou plus) le voit ;
//  - plus tard, l'auteur pourra le réafficher à tout le monde en augmentant VERSION ci-dessous (« sauf indication de ma part »).
//
// Comment : le réglage « onboarding » garde { v, startedIn, startedFor, step, mode, accounts }.
//  - v : numéro de l'écran de bienvenue terminé (0 = jamais) ; l'écran est à faire tant que v < VERSION ;
//  - startedIn / startedFor : version d'Omni (et numéro d'écran de bienvenue) à partir desquels il a été proposé la première fois.
//    Il n'est montré que pendant cette même version « majeure.mineure » (1.0.0, 1.0.1… oui ; 1.1.0 non).
// Module pur (aucune dépendance) : chargé par le processus principal et testé par Node.
const VERSION = 1;
const MODES = ['desktop', 'console'];
const LAST_STEP = 4;   // 0 bienvenue · 1 comptes · 2 mises à jour · 3 à savoir · 4 terminé

const majorMinor = (v) => { const m = /^(\d+)\.(\d+)/.exec(String(v || '')); return m ? m[1] + '.' + m[2] : ''; };
const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function clean(o) {
  const x = o && typeof o === 'object' ? o : {};
  return {
    v: int(x.v, 0, 999, 0),
    startedIn: typeof x.startedIn === 'string' ? x.startedIn.slice(0, 20) : '',
    startedFor: int(x.startedFor, 0, 999, 0),
    step: int(x.step, 0, LAST_STEP, 0),
    mode: MODES.includes(x.mode) ? x.mode : 'desktop',
    accounts: x.accounts === true ? true : x.accounts === false ? false : null
  };
}

// Au démarrage : met l'état à jour pour la version d'Omni qui tourne.
function prepare(existing, appVersion) {
  const o = clean(existing);
  if (o.v >= VERSION) return o;                                  // déjà fait : plus jamais
  if (o.startedFor !== VERSION || !o.startedIn) {                // jamais proposé (installation neuve, ou mise à jour depuis une version sans cet écran)
    return Object.assign(o, { startedIn: String(appVersion || ''), startedFor: VERSION, step: 0 });
  }
  return o;
}

// L'écran de bienvenue doit-il s'afficher maintenant ?
function isPending(state, appVersion) {
  const o = clean(state);
  if (o.v >= VERSION) return false;
  return o.startedFor === VERSION && !!o.startedIn && majorMinor(o.startedIn) === majorMinor(appVersion);
}

// Changement demandé par la page (étape, mode, comptes) ou fin (« done »). Rien d'autre n'est accepté.
function apply(state, patch, appVersion) {
  const o = clean(state);
  const p = patch && typeof patch === 'object' ? patch : {};
  if (p.step !== undefined) o.step = int(p.step, 0, LAST_STEP, o.step);
  if (MODES.includes(p.mode)) o.mode = p.mode;
  if (p.accounts === true || p.accounts === false || p.accounts === null) o.accounts = p.accounts;
  if (p.done === true) { o.v = VERSION; o.step = 0; }
  if (p.restart === true) { o.v = 0; o.startedFor = VERSION; o.startedIn = String(appVersion || o.startedIn); o.step = 0; }   // « Revoir l'écran de bienvenue » (Options)
  return o;
}

module.exports = { VERSION, MODES, LAST_STEP, majorMinor, clean, prepare, isPending, apply };
