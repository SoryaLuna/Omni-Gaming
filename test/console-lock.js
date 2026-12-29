'use strict';
// Verrou du mode console : empreintes SHA-1 de console.js et console.css.
// Le mode console ne doit changer QUE pour une demande explicite. Quand on le change exprès, on met ces deux lignes à jour (et on dit pourquoi).
//   2.0.3 (demandé : « re-ouvrir le mini lecteur sans passer par Multimédia », maquette du lecteur validée) : console.js : « Lecteur »
//            dans les deux menus, même lecteur fermé. console.css INCHANGÉ (les styles vivent dans player.css).
//   1.4.6 (demandé : « console X sur « Jeux » ouvre les filtres au lieu de la fiche », maquette « X Filtres et tri ») : console.js : sur la page Jeux, X ouvre la fenêtre
//            « Filtres et tri » (tri, suivi, temps de jeu, genre, catégories, studio), pastille « Effacer les filtres ». console.css INCHANGÉ (les styles vivent dans console2.css).
//   1.4.6 (demandé : retours d'essai 1.4.5) : console.js : rangée « Multimédia » de retour sur l'accueil PS5 et Xbox ; menu PS5 refait comme la maquette
//            (boutons ronds et carte au-dessus). console.css INCHANGÉ (les styles vivent dans dock.css et console2.css).
//   1.4.5 (demandé : maquettes validées « mode console 2.0 ») : console.js : barre du haut Accueil · Jeux · Collections · Cartes · Multimédia,
//            accueil PS5 ou Xbox au choix, menu latéral Xbox, nouvelle fiche, onglet « Favoris » dans les Jeux, pages Lecture et Multimédia à la manette,
//            « À quoi jouer ? » (X passe la question). console.css INCHANGÉ (les styles vivent dans console2.css).
//   1.4.3 (demandé) : console.js : le nom affiché devient « Omni ». Rien d'autre. console.css INCHANGÉ.
//   1.3.12 (demandé, les points de l'audit) : console.js : le message des favoris est écrit en deux phrases entières (pour l'anglais), une variable inutile
//            est retirée. console.css : retrait des règles mortes .c-iconbtn (aucun bouton ne les utilisait). Rien ne change à l'écran.
//   1.3.6 (demandé : mini lecteur global « mode bureau et console ») : console.js : le mini lecteur fait partie de ce que la manette peut choisir. Rien d'autre.
//            console.css INCHANGÉ (les styles vivent dans media.css).
//   1.3.5 (demandé puis « la même affichage d'icone … jeux et multimédia ») : console.js : rangée « Multimédia »
//            sous les jeux (dessinée par media.js), croix bas / haut, entrée « Multimédia » du menu (mini lecteur), aide du bas et boutons X / Y / gâchettes sans effet sur le jeu depuis
//            une vignette. console.css INCHANGÉ (les styles vivent dans media.css).
//   1.3.2 (demandé — le menu « Réglages » des discussions — et « vrai plein écran ») : console.js :
//            la manette ouvre, parcourt et ferme le menu ; en plein écran, B en sort. console.css INCHANGÉ (les styles du menu vivent dans pages.css).
//   1.2.0 (demandé) : console.js : l'aide « Plateformes » dit l'exception des téléchargements Steam pour le mot de passe. Rien d'autre. console.css INCHANGÉ.
//   1.1.3 (demandé : idées « rebinder les boutons de la manette » et « raccourcis clavier réglables »)
//            console.js : la table des boutons de la manette vient du réglage (btnTable, keyName / keyParts montrent le bouton réellement choisi, pause pendant qu'on appuie sur un bouton à enregistrer). console.css INCHANGÉ.
//   1.1.3 (demandé : idées « centre de notifications », « jeux gratuits », « statistiques », « liste de souhaits ») : console.js : page « Pour toi », ouverte par un bouton dans la carte « Activité » (le menu du bas ne change pas). console.css INCHANGÉ.
//   1.1.3 (demandé : idées « suivi de la pile de jeux », « compatibilité Linux », « actualités des jeux ») : console.js : ces cadres dans detailPanels (dessinés par extras.js). console.css INCHANGÉ.
//   1.1.3 (demandé ; boutons de mise à jour et de vérification)
//            console.js : cadre « DLC » dans detailPanels (dessiné par app.js), boutons « Mettre à jour » / « Vérifier les fichiers » pour les jeux installés par Omni.
//            console.css reste INCHANGÉ (les styles vivent dans styles.css).
//   1.1.2 (demandé : nouveaux sons PS5 fournis en WAV / OGG pour le mode console)
//            console.js : sons enregistrés passés à LudoSound (samples), sons d'ouverture / fermeture de panneau et de bord de liste (act, panelDepth), son de
//            lancement (launchChoice). console.css reste INCHANGÉ.
//   1.0.2 (demandé : « rajouter dans le menu « téléchargement » sur le mode console » ; page « Téléchargements » au bureau)
//            console.js : entrée « Téléchargements » dans le menu du bas (openGuide : id « downloads », pastille de la page courante et carte de départ) et vue « downloads » dans hooks.view
//            (page dessinée par app.js, comme « À quoi jouer ? »). console.css reste INCHANGÉ (les styles de la page vivent dans styles.css).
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
//   0.40.2 (retours après la première livraison) : (demandé)
//            console.js : chaque changement de page retire c-page / c-home / c-opts / c-what (la classe c-opts restait et gardait les marges des Options), flou 7 px → 5 px, l'ancienne page « Réglages » (csettings)
//            est supprimée (openSettings / leaveSettings : l'entrée Options du menu ouvre la nouvelle interface, « Retour » revient à la page d'origine), « À quoi jouer ? » est une vraie page (vue « what »).
//            console.css reste INCHANGÉ (les styles vivent dans options.css, ps5.css et pages.css).
//   0.40.2 : (demandé : « intégrer le nouveau menu Options en mode console ; pastilles noir OLED · sombre · clair · personnalisé (+ une pastille avant « personnalisé » et liste déroulante comme au bureau) ;
//            touches en AZERTY et non QWERTY ; vrais logos de touches de manette ; menu de connexion du bureau plus homogène »)
//            console.js : nouvelle coque des réglages (barre du haut, liste à gauche, réglages à droite, carte d'aide), pastilles de thème + liste « Personnalisés ▾ », LB / RB = touches de POSITION Q / E
//            (écrites A / E sur un clavier AZERTY, via shared/kbdlayout.js), plus de ZQSD, boutons de manette dessinés en SVG (shared/glyphs.js). console.css est INCHANGÉ (les styles vivent dans options.css).
//   0.40.0 (3e passe) : (demandé)
//            console.js : plus de bouton Options (ni paintGear) en haut à droite ; touches colorées à la manette (padColor, classe « col », variable --kc) ; flou « Flou d'arrière-plan » 10 px → 7 px ;
//            la nouvelle transition est la seule (plus d'interrupteur d'essai). console.css est INCHANGÉ (les styles vivent dans ps5.css) ; les sons sont dans shared/sound.js.
//   0.40.0 (2e passe) : (demandé)
//            console.js : barre du haut réduite à Accueil + Bibliothèque, ancien « Menu » en feuille remplacé par le menu du bas (openGuide), liste « Arrêt », touche C, pages Social / Boutique
//            en pleine page (FULL_VIEWS, barre « Retour ») ; console.css perd les règles de l'ancienne feuille (.g-sheet, .g-short, .g-pow…) ; les nouveaux styles vivent dans dock.css.
//   0.40.0 : (demandé : nouvelle transition entre bureau et console, et style PS5 en option) console.js reçoit le crochet de la transition (hooks.enter /
//            previewTransition / testTransitionSound), la garde de la manette sous l'overlay (« mt-busy ») et l'attribut data-title des tuiles ; console.css est INCHANGÉ (le style PS5 vit dans ps5.css).
//   0.39.0 : Ctrl + F, surbrillance à la souris, bouton « Trier », bouton « Forcer la fermeture » (demandés dans le texte de la 0.39.0).
// 1.1.2 (demandé) : menu du haut à cinq sections, Options retirées du tour LB / RB, « Forcer la fermeture » sur l'accueil, curseur à la manette.
// 1.1.4 (demandé) : sons « Orbite » des thèmes Xbox, navigation des Options à la manette et fond de l'accueil, « Pour toi » dans le menu du bas ; console.css inchangé.
// 1.1.5 (demandé) : L1 / R1 changent de page dans la Boutique et le Social ; console.css inchangé.
// 1.1.8 (demandé) : console.js : le pavé déplace aussi le curseur de la roue,
//            lecture de la manette Sony en Bluetooth (shared/touchpad.js). console.css inchangé.
// 1.2.1 (demandé : lisibilité des Options du mode console) : console.js : la carte d'aide se cache quand elle n'a rien à dire et ignore la barre du haut.
//            console.css INCHANGÉ (les tailles des boutons vivent dans ps5.css et options.css).
// 1.4.8 (demandé : ordre haut / bas de l'accueil en styles Xbox et PS5) : console.js : de la rangée des jeux, « bas » va à Multimédia puis à la suite,
//            « haut » fait le chemin inverse. console.css inchangé.
// 1.4.10 (demandé, fenêtre « Réglages » de Prime Video) : console.js : les fenêtres de Multimédia se parcourent
//            rangée par rangée, et A passe au choix suivant d'un menu déroulant (sa liste ne se commande pas à la manette). console.css inchangé.
// 1.4.11 (demandé : audit, « remplace les thèmes du menu PS5 par PS5 et XBOX », « les notifications sont cachées », « les boutons dépassent, peut-être au milieu ») :
//            console.js : carte « Style » (PS5 / Xbox) à la place de « Thème », haut / bas entre un bouton du menu et sa carte, l'aide du bas rétrécit quand la place
//            manque (fitHints), une fonction jamais appelée retirée (btnKey). console.css INCHANGÉ (les styles vivent dans console2.css et dock.css).
// 1.4.12 (demandé) : « gauche / droite » depuis les boutons de
//            l'en-tête de « Jeux », rubriques de « Pour toi » (tabsNav), clavier à l'écran (shared/osk.js) pour les champs, les pages web, la Lecture et les
//            fenêtres ordinaires. console.css INCHANGÉ.
// 1.4.16 (demandé, maquettes validées) : console.js : menu « Social » (et X y cache ou montre les amis Steam), barre du haut Xbox en tuiles
//            (cloche, menu, pastille), Options rangées comme au bureau (groupes, recherche), déplacements à la manette sans saut ni blocage.
//            console.css INCHANGÉ (les styles vivent dans console2.css et options.css).
// 2.0 (demandé) : console.js : sur la page « Cartes », X ouvre le QR code du téléphone (aide du bas « QR code »). console.css INCHANGÉ.
// 2.0 (audit demandé) : console.js : dans les Options (style PS5), « bas » et « haut » ne sautent plus le curseur du volume. console.css INCHANGÉ.
// 2.0.2 (demandé) : retour aux deux styles de la 2.0, nommés « Cinéma » et « Mosaïque ». console.js est celui de la 2.0, avec seulement : sons et icônes
//            qui suivent le style (shared/consolestyle.js), clavier à la demande (Y) dans le Social, lecteur de « Mes fichiers » piloté à la manette,
//            « Y : Options » sur la Lecture, « bas » dans le menu qui ne saute plus « Écran principal ». console.css INCHANGÉ.
// 2.0.2 (demandé : mini lecteur) : console.js : le lecteur réduit rend la manette à Omni ; « Lecteur » dans les deux menus pour le rouvrir. console.css INCHANGÉ.
// 2.0.3 (demandé : manette pendant la lecture) : console.js : la manette reçue par la page de lecture est réunie à celle d'Omni, et Omni ne lui
//            reprend pas la main pendant la lecture. console.css INCHANGÉ.
module.exports = {
  js: '3ab6a2ba11d58be4ce674bf10227154d5339b772',
  css: 'e71aeac475109f74f38187b6cc96f7e4d8974e1a'
};
