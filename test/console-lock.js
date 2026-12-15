'use strict';
// Verrou du mode console : empreintes SHA-1 de console.js et console.css.
// Le mode console ne doit changer QUE pour une demande explicite. Quand on le change exprès, on met ces deux lignes à jour (et on dit pourquoi).
//   0.40.0 (3e passe) : (demandé : « supprimer le bouton Options en haut à droite ; boutons Accueil / Bibliothèque / Jouer / Favori / Info et aide du bas plus homogènes
//            avec la nouvelle interface, touches aux couleurs de la manette détectée ; flou des images de l'accueil un peu plus léger ; sons de navigation plus homogènes »)
//            console.js : plus de bouton Options (ni paintGear) en haut à droite ; touches colorées à la manette (padColor, classe « col », variable --kc) ; flou « Flou d'arrière-plan » 10 px → 7 px ;
//            la nouvelle transition est la seule (plus d'interrupteur d'essai). console.css est INCHANGÉ (les styles vivent dans ps5.css) ; les sons sont dans shared/sound.js.
//   0.40.0 (2e passe) : (demandé : « remplacer les onglets en haut par le centre de contrôle du prototype console V2, garder Accueil et Bibliothèque en haut, et au Start / Échap
//            un menu en bas avec Accueil, Bibliothèque, Social, Boutique, Options et un bouton Arrêt à liste déroulante ; Social et Boutique en pleine page avec un bouton Retour »)
//            console.js : barre du haut réduite à Accueil + Bibliothèque, ancien « Menu » en feuille remplacé par le menu du bas (openGuide), liste « Arrêt », touche C, pages Social / Boutique
//            en pleine page (FULL_VIEWS, barre « Retour ») ; console.css perd les règles de l'ancienne feuille (.g-sheet, .g-short, .g-pow…) ; les nouveaux styles vivent dans dock.css.
//   0.40.0 : (demandé : nouvelle transition entre bureau et console, et style PS5 en option) console.js reçoit le crochet de la transition (hooks.enter /
//            previewTransition / testTransitionSound), la garde de la manette sous l'overlay (« mt-busy ») et l'attribut data-title des tuiles ; console.css est INCHANGÉ (le style PS5 vit dans ps5.css).
//   0.39.0 : Ctrl + F, surbrillance à la souris, bouton « Trier », bouton « Forcer la fermeture » (demandés dans le texte de la 0.39.0).
module.exports = {
  js: 'd81c6849e75d5ea00a0539fc81a1f96920501eed',
  css: 'ff86dc61d744760e6a29fb7454e9fb23b114f1d9'
};
