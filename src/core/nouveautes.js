'use strict';
// Pop-up « Nouveautés » (0.38.2 ; 0.39.0 : entrée en haut ; 1.0 : les anciennes versions sont dans docs/historique-des-versions.md ; 1.1.1 : la version en cours et la précédente publique) : à la première ouverture après une installation ou une mise à jour, Omni montre en français simple ce qui a changé,
// pour que celles et ceux qui ne vont jamais sur GitHub le sachent quand même.
//
// Les notes sont écrites à la main ici (dans src/, donc dans l'application installée : notes-de-version.md, lui, n'y est pas). À chaque nouvelle version,
// on ajoute UNE entrée EN HAUT de NOTES (un test vérifie que la première entrée est bien la version du programme).
// Fonctions pures (testées) : le processus principal fournit la version installée et la dernière version déjà vue.

const NOTES = [
  {
    version: '2.2.0',
    title: 'Omni 2.2 : Linux de retour, tes sauvegardes en ligne et la radio',
    items: [
      'Linux est de retour, en AppImage et en Flatpak, avec tout ce que la 2.1 avait apporté à Windows et Android : livres, lecteur, mode console et QR code à la carte.',
      'Jeux Epic et GOG téléchargés par Omni : ta sauvegarde en ligne est récupérée toute seule s’il n’y en a aucune sur l’appareil. Si les deux sont différentes, Omni te demande laquelle utiliser, et ta partie repart en ligne quand tu fermes le jeu.',
      'Avant chaque envoi ou récupération, les deux versions sont copiées dans Documents › Omni › Sauvegardes en ligne. Les 5 copies les plus récentes de chaque jeu sont gardées.',
      'La radio dans « Multimédia », sans compte : tes favoris, la recherche par pays ou par genre, et l’ajout à la main. Sur Android, elle continue écran éteint.',
      'Premier démarrage du PC : mises à jour au choix, réglages avec retour un par un. Sous Linux : disques, connexion automatique, menu de démarrage, pare-feu et liaison Wi-Fi.',
      'Nouvelles icônes, affichages du bureau en mode console, « Synchroniser » sur l’accueil et une page de classeur qui se tourne.',
      'Corrections : changement d’écran, jeu Epic installé vu comme désinstallé, fenêtre de mot de passe et notifications sous Linux, petite pastille « Forcer la fermeture ».'
    ]
  },
  {
    version: '2.1.0',
    title: 'Omni 2.1 : tes livres, un vrai lecteur et des outils à jour',
    items: [
      'Tes livres PDF, EPUB, CBZ et CBR se lisent dans Omni, avec des marque-pages surlignés. Le QR code les passe entre le PC et le téléphone, sans renvoyer ceux qui y sont déjà.',
      'Lecture : les EPUB ressemblent à un vrai livre (Papier, Sépia ou Nuit), tes sites ont une pochette et la manette marche aussi en mode console.',
      'Musique et vidéos : un lecteur avec la liste de tes titres, la recherche, le plein écran ou le mini lecteur, et le bouton « Lecteur » pour le rouvrir.',
      'Mode console : les styles Cinéma et Mosaïque, avec de nouveaux sons au choix (Nébuleuse, Bulles, Clochettes).',
      'Outils des boutiques : Omni prend la dernière version, et « Chercher les mises à jour et installer » s\'occupe de tout.',
      'Premier démarrage du PC sous Windows : mises à jour, compte local, logiciels préinstallés à retirer, formatage avec confirmation et reprise après une coupure.',
      'Android : Omni propose ses mises à jour. Corrections : retour plus rapide après un jeu, page « Cartes » moins aérée, dos des cartes, couleurs et logo.'
    ]
  }
];

// Écran « Bienvenue sur Omni X.Y » (2.0.1, demandé) : les grandes nouveautés de chaque version, montrées une fois après la mise à jour.
// Une liste par version publique (« 2.1 ») ; les essais qui la préparent (2.0.1, 2.0.2…) montrent la même. Chaque ligne : icône, titre, texte,
// et le système si elle ne vaut que pour lui ('linux' ou 'windows'). La liste complète reste dans NOTES et dans le patch note.
const WELCOME_NEWS = {
  '2.2': [
    ['sync', 'Tes sauvegardes en ligne', 'Epic et GOG : ta partie en ligne est récupérée, et tu choisis laquelle garder.'],
    ['music', 'La radio', 'Dans « Multimédia », sans compte : favoris, recherche et ajout à la main.'],
    ['pad', 'Mode console', 'Les affichages du bureau à la manette, et des Options mieux rangées.'],
    ['cpu', 'Linux est de retour', 'AppImage et Flatpak, avec tout ce que la 2.1 avait apporté.', 'linux'],
    ['book', 'Tes livres dans Omni', 'Tes PDF, EPUB, CBZ et CBR se lisent dans Omni, avec des marque-pages.', 'linux'],
    ['sliders', 'Premier démarrage du PC', 'Réglages, disques, connexion automatique et menu de démarrage, avec ton accord.', 'linux'],
    ['sliders', 'Premier démarrage du PC', 'Mises à jour au choix, et « Ton PC » en un coup d’œil.', 'windows'],
    ['check', 'Corrections', 'Changement d’écran, jeux Epic et GOG, « Forcer la fermeture » et nouvelles icônes.']
  ],
  '2.1': [
    ['book', 'Tes livres dans Omni', 'Tes PDF, EPUB, CBZ et CBR se lisent dans Omni, avec des marque-pages surlignés, sur le PC et le téléphone.'],
    ['tiles', 'Mode console', 'Les styles Cinéma et Mosaïque, et de nouveaux sons au choix.'],
    ['music', 'Musique et vidéos', 'Un lecteur avec ta liste : en plein écran, ou en mini lecteur pendant que tu navigues.'],
    ['qr', 'Un QR code à la carte', 'Tu choisis ce qui passe entre le PC et le téléphone.'],
    ['sync', 'Synchronisation plus calme', 'Toutes les 4 heures, et après la fermeture d\'un jeu.'],
    ['sliders', 'Premier démarrage du PC', 'Mises à jour, compte local, logiciels préinstallés à retirer et reprise après une coupure.', 'windows'],
    ['down', 'Des outils à jour', 'Outils des boutiques : toujours la dernière version, avec un retour possible à une précédente.'],
    ['check', 'Corrections', 'Le dos des cartes, les couleurs des boosters et le logo sont corrigés.']
  ],
  '2.0': [
    ['qr', 'Omni sur ton téléphone', 'Une application Android : ta bibliothèque, tes cartes et tes roues, par QR code.'],
    ['cards', 'Des cartes toutes neuves', 'Nouvelle apparence et un classeur dont les pages tournent.'],
    ['pad', 'Mode console', 'Style Cinéma ou Mosaïque, clavier à l\'écran et Options bien rangées.'],
    ['book', 'Lecture', 'Tes sites de lecture et tes livres : Omni retient où tu en es.'],
    ['sliders', 'Premier démarrage du PC', 'Tes logiciels et tes réglages, installés à ta demande.'],
    ['cpu', 'Sous Linux', 'Bazzite, CachyOS et GLF-OS mieux pris en charge, manette comprise.', 'linux'],
    ['check', 'Plus solide', 'Synchronisation, manette et fenêtres revues et corrigées.', 'windows']
  ]
};

// Les lignes à montrer pour cette version sur ce système ; liste vide s'il n'y a rien à annoncer.
function welcomeNews(label, platform, news) {
  const system = platform === 'linux' ? 'linux' : 'windows';
  return ((news || WELCOME_NEWS)[label] || []).filter(n => !n[3] || n[3] === system).map(n => ({ icon: n[0], title: n[1], text: n[2] }));
}

const VERSION_RE = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/;
const MAX_SHOWN = 3;   // jamais plus de trois versions d'un coup : un pop-up, pas un roman

// Dernière version vue, telle qu'enregistrée : « 0.38.2 » ou rien.
function cleanSeen(v) {
  const s = typeof v === 'string' ? v.trim() : '';
  return VERSION_RE.test(s) ? s : '';
}

// -1, 0, 1 ; une version illisible vaut 0.0.0.
function compare(a, b) {
  const p = v => { const m = VERSION_RE.exec(String(v || '').trim()); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]; };
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

const copyNote = n => ({ version: n.version, title: n.title, items: n.items.slice() });

// Les dernières notes (de la plus récente à la plus ancienne), sans dépasser la version installée.
function latest(current, count, notes) {
  const cur = cleanSeen(current);
  return (notes || NOTES).filter(n => !cur || compare(n.version, cur) <= 0).slice(0, Math.max(1, count || MAX_SHOWN)).map(copyNote);
}

// Notes à montrer maintenant : celles de toutes les versions plus récentes que la dernière vue, jusqu'à la version installée.
// Rien d'enregistré (première installation, ou première fois avec cette fonction) : seulement la version installée.
function pending(seen, current, notes) {
  const cur = cleanSeen(current);
  if (!cur) return [];
  const last = cleanSeen(seen);
  if (last && compare(last, cur) >= 0) return [];   // déjà vue (ou version plus ancienne qu'avant : retour en arrière, rien à annoncer)
  if (!last) return latest(cur, 1, notes);
  return (notes || NOTES).filter(n => compare(n.version, last) > 0 && compare(n.version, cur) <= 0).slice(0, MAX_SHOWN).map(copyNote);
}

module.exports = { NOTES, WELCOME_NEWS, welcomeNews, MAX_SHOWN, cleanSeen, compare, latest, pending };
