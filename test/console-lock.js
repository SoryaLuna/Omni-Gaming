'use strict';
// Verrou du mode console : empreintes SHA-1 de console.js et console.css.
// Le mode console ne doit changer QUE pour une demande explicite. Quand on le change exprès, on met ces deux lignes à jour (et on dit pourquoi).
//   1.0 (audit, demandé) : (« supprimer les classes mortes .c-set-* ; remplacer la fenêtre de son du Centre de contrôle par la barre de volume ; recycler la grille de la bibliothèque (oui, corrige aussi le mode console) »)
//            console.js : carte « Son » du Centre de contrôle = barre de volume (volumeBar, ccApi : bouton couper / rétablir, curseur, molette, LB / RB, X), plus d'openVolume ; aide du bas de la carte Son ;
//            grille de la bibliothèque recyclée (A.makeRecycler, recycle.watch / start / stop). console.css : retrait des règles mortes .c-set-grid / .c-set-btn / .c-set-cards (les styles de la barre vivent dans dock.css).
//            + retour de l'utilisateur après la livraison : « bande d'image sous la barre du haut » → console.css : .c-head::before (fond plein de l'en-tête jusqu'à la barre) ; pages.css : fond plein derrière Social / Boutiques.
//   1.0 : (demandé, notes de la 1.0 : « menu du bas dans le nouvel ordre ; barre d'aide : Jouer · Détails · Favori · 10 jeux d'un coup · Changer de section · Menu ; onglets de la bibliothèque
//            (Tous · Installés · Doublons · Logiciel · Steam · Steam Famille · Epic … · Rockstar · itch.io · Autres) ; un clic de souris sélectionne seulement ; batterie du PC portable ;
//            espace requis / utilisé dans la fiche ; glisser-défiler de la liste de l'accueil avec un peu d'inertie ; « Flou d'arrière-plan » supprimé »)
//            console.js : menu (openGuide), hintList, pillList / TAB_ORDER_*, rTile (clic = sélection), ribbonDrag, batterie (paintBattery / startBattery), fait « Espace requis / utilisé » (loadSpaceFact),
//            plus de flou d'arrière-plan. console.css reste INCHANGÉ (les nouveaux styles vivent dans dock.css).
//   0.40.3 : (demandé : « la fenêtre Éteindre / Redémarrer à deux grandes cartes (mode console ou bureau au prochain démarrage) ; les boutons de la barre d'aide du bas
//            doivent réagir à la souris ; « Changer d'écran » dans le menu, avec la même interface que « Éteindre » ; mention du jeu installé à la main dans la fiche »)
//            console.js : la liste « Arrêt » devient Éteindre / Redémarrer (askPowerMode : deux cartes, dernier choix rappelé) / Quitter le mode console / Quitter Omni, plus de ligne
//            « Redémarrer en mode console » ; la barre d'aide du bas est cliquable (HINT_ACT, hintClick) ; entrée « Écran » du menu du bas (openScreenPicker, chooseScreen, keepScreen
//            avec décompte de 10 s, screenByHand pour Wayland) ; ligne « installé (indiqué à la main) » dans la fiche. console.css reste INCHANGÉ (les styles vivent dans dock.css).
//   0.40.2 (retours après la première livraison) : (demandé : « la bibliothèque est descendue / espace vide au-dessus de Collections ; retirer le nom à côté de la miniature et baisser encore le flou ;
//            à quoi jouer : une page comme au bureau ; Social et Boutique plein écran ; le nouveau menu Options doit remplacer intégralement l'ancien »)
//            console.js : chaque changement de page retire c-page / c-home / c-opts / c-what (la classe c-opts restait et gardait les marges des Options), flou 7 px → 5 px, l'ancienne page « Réglages » (csettings)
//            est supprimée (openSettings / leaveSettings : l'entrée Options du menu ouvre la nouvelle interface, « Retour » revient à la page d'origine), « À quoi jouer ? » est une vraie page (vue « what »).
//            console.css reste INCHANGÉ (les styles vivent dans options.css, ps5.css et pages.css).
//   0.40.2 : (demandé : « intégrer le nouveau menu Options en mode console ; pastilles noir OLED · sombre · clair · personnalisé (+ une pastille avant « personnalisé » et liste déroulante comme au bureau) ;
//            touches en AZERTY et non QWERTY ; vrais logos de touches de manette ; menu de connexion du bureau plus homogène »)
//            console.js : nouvelle coque des réglages (barre du haut, liste à gauche, réglages à droite, carte d'aide), pastilles de thème + liste « Personnalisés ▾ », LB / RB = touches de POSITION Q / E
//            (écrites A / E sur un clavier AZERTY, via shared/kbdlayout.js), plus de ZQSD, boutons de manette dessinés en SVG (shared/glyphs.js). console.css est INCHANGÉ (les styles vivent dans options.css).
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
  js: '58537e2075beac2fce92f77fc965ebbd6155280b',
  css: '0fecfbe9d19745d74b9dfa65a376e472af2d7a5b'
};
