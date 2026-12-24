'use strict';
// Écran de bienvenue (1.0) : quand il s'affiche, jusqu'où l'utilisateur en est, et surtout quand il ne doit plus jamais revenir.
//
// Règle voulue par l'auteur :
//  - il apparaît à la première installation, et pour ceux qui passent d'une version 0.40.3 (ou plus ancienne) à la 1.0 ;
//  - il ne revient PAS quand on passe de la 1.0 à la 1.1 ou plus (même si on l'avait fermé sans le terminer) ;
//  - quelqu'un qui installe pour la première fois la 1.1 (ou plus) le voit ;
//  - plus tard, l'auteur pourra le réafficher à tout le monde en augmentant VERSION ci-dessous (« sauf indication de ma part »).
//  - 1.2.0 : demandé par l'auteur, exceptionnellement, il revient UNE fois pour tout le monde (VERSION passe de 1 à 2), à cause des changements depuis la 1.1.0.
//  - 1.1.1 : sur une VERSION DE TEST (dernier chiffre différent de 0 : 1.1.1, 1.2.1…), il revient une fois après chaque mise à jour, pour que l'auteur vérifie que rien ne casse de ce côté.
//    Les versions publiques (1.1.0, 1.2.0…) gardent la règle ci-dessus. « testSeen » garde la version de test pour laquelle il a déjà été (re)proposé.
//
// Comment : le réglage « onboarding » garde { v, startedIn, startedFor, step, mode, accounts }.
//  - v : numéro de l'écran de bienvenue terminé (0 = jamais) ; l'écran est à faire tant que v < VERSION ;
//  - startedIn / startedFor : version d'Omni (et numéro d'écran de bienvenue) à partir desquels il a été proposé la première fois.
//    Il n'est montré que pendant cette même version « majeure.mineure » (1.0.0, 1.0.1… oui ; 1.1.0 non).
// Module pur (aucune dépendance) : chargé par le processus principal et testé par Node.
const VERSION = 2;
const MODES = ['desktop', 'console'];
const LAST_STEP = 5;   // 0 bienvenue · 1 launchers (1.2.6) · 2 comptes · 3 mises à jour · 4 à savoir · 5 terminé

// Version de test : le dernier chiffre n'est pas 0 (1.1.1, 1.2.2…). Les versions publiques finissent par 0.
const isTestVersion = (v) => { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || '')); return !!m && m[3] !== '0'; };
const majorMinor = (v) => { const m = /^(\d+)\.(\d+)/.exec(String(v || '')); return m ? m[1] + '.' + m[2] : ''; };
const int = (v, lo, hi, d) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

function clean(o) {
  const x = o && typeof o === 'object' ? o : {};
  return {
    v: int(x.v, 0, 999, 0),
    startedIn: typeof x.startedIn === 'string' ? x.startedIn.slice(0, 20) : '',
    startedFor: int(x.startedFor, 0, 999, 0),
    testSeen: typeof x.testSeen === 'string' ? x.testSeen.slice(0, 20) : '',
    step: int(x.step, 0, LAST_STEP, 0),
    mode: MODES.includes(x.mode) ? x.mode : 'desktop',
    accounts: x.accounts === true ? true : x.accounts === false ? false : null
  };
}

// Au démarrage : met l'état à jour pour la version d'Omni qui tourne.
function prepare(existing, appVersion) {
  const o = clean(existing);
  if (isTestVersion(appVersion) && o.testSeen !== String(appVersion)) {   // version de test jamais encore passée ici : l'écran revient (une fois par version de test)
    return Object.assign(o, { v: 0, startedIn: String(appVersion), startedFor: VERSION, step: 0, testSeen: String(appVersion) });
  }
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

module.exports = { VERSION, MODES, LAST_STEP, majorMinor, isTestVersion, clean, prepare, isPending, apply };
