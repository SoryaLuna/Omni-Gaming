// SPDX-License-Identifier: GPL-3.0-or-later
// 2.1.1 (demandé) : les pannes connues et leurs commandes, à copier dans un terminal.
// Omni ne lance aucune de ces commandes. Les champs {nom} sont remplis par la personne et mis entre guillemets si besoin.
'use strict';

const s = (t, cmds, more) => Object.assign({ t, cmds: cmds || [] }, more || {});

// Les trois types de champ à remplir : ce qui est accepté.
const FIELDS = {
  paquet: { label: 'Nom du paquet à garder', example: 'vlc', pattern: '^[a-z0-9@._+-]{1,100}$' },
  dossier: { label: 'Dossier du disque', example: '/mnt/Jeux', pattern: '^/[^\\x00-\\x1f]{0,300}$' },
  fichier: { label: 'Nom du fichier AppImage', example: 'Nexus-Launcher.AppImage', pattern: '^[^/\\x00-\\x1f-][^/\\x00-\\x1f]{0,200}$' },
  appid: { label: 'Identifiant du Flatpak', example: 'org.videolan.VLC', pattern: '^[A-Za-z0-9._-]{1,200}$' }
};

// « any » : commandes Flatpak, les mêmes sur les trois systèmes. Les autres sont écrites pour CachyOS.
const PROBLEMS = [
  {
    id: 'signature', title: 'La mise à jour s\'arrête avec « signature invalide » ou « paquet corrompu »',
    summary: 'pacman refuse d\'installer un paquet parce que sa signature numérique n\'est pas reconnue. Le plus souvent, l\'heure de l\'ordinateur est fausse, la liste des miroirs est mauvaise ou les clés de confiance sont en retard. Fais les étapes dans l\'ordre et relance la mise à jour après chacune : dès qu\'elle passe, tu peux t\'arrêter.',
    steps: [
      s('Vérifie que l\'heure de l\'ordinateur est juste. La ligne « System clock synchronized » doit dire « yes ».', ['timedatectl']),
      s('Si elle dit « no », active la synchronisation de l\'heure, attends une minute, puis relance la commande précédente.', ['sudo timedatectl set-ntp true']),
      s('Choisis de nouveaux miroirs (les serveurs d\'où viennent les paquets). Cela peut durer un moment.', ['sudo cachyos-rate-mirrors'], { note: 'Cette commande réécrit les listes de miroirs de CachyOS et d\'Arch : c\'est son rôle.' }),
      s('Réinstalle les trousseaux de clés d\'Arch et de CachyOS.', ['sudo pacman -Sy archlinux-keyring cachyos-keyring'], { note: 'Enchaîne tout de suite avec l\'étape suivante : sinon le système reste à moitié à jour.' }),
      s('Termine la mise à jour du système. Si pacman propose de supprimer un fichier corrompu, appuie sur Entrée.', ['sudo pacman -Su']),
      s('Dernier recours : efface le trousseau de clés de pacman, puis recrée-le. Lance les quatre commandes une par une, dans l\'ordre.', ['sudo rm -rf /etc/pacman.d/gnupg', 'sudo pacman-key --init', 'sudo pacman-key --populate archlinux cachyos', 'sudo pacman -Syu'], { note: 'La première commande supprime un dossier : copie-la telle quelle, sans rien changer.', danger: true })
    ],
    tip: 'Si un seul paquet est signalé comme corrompu, refaire l\'étape des miroirs ou réessayer plus tard suffit souvent.',
    sources: ['https://discuss.cachyos.org/t/problems-with-pacman-and-cachyos-keyring/16266', 'https://discuss.cachyos.org/t/cachyos-will-not-update-invalid-signature/767']
  },
  {
    id: 'verrou', title: 'pacman dit « unable to lock database » (base de données verrouillée)',
    summary: 'pacman pose un fichier verrou pendant qu\'il travaille. Si une mise à jour tourne encore (Discover, un autre terminal), attends qu\'elle finisse et ne supprime rien.',
    steps: [
      s('Regarde si pacman tourne encore. Si la commande n\'affiche rien, rien ne tourne.', ['pgrep -a -x \'pacman|paru|yay\''], { note: 'Si une ligne s\'affiche, attends la fin de ce programme, puis réessaie.' }),
      s('Si rien ne tourne, supprime le fichier verrou, puis relance ta commande.', ['sudo rm /var/lib/pacman/db.lck'])
    ],
    tip: 'Un verrou qui revient souvent indique un programme qui plante pendant les mises à jour : note le moment où cela arrive.',
    sources: ['https://bugs.archlinux.org/task/67847', 'https://itsfoss.com/failed-to-synchronize-all-databases/']
  },
  {
    id: 'miroirs', title: 'Les mises à jour sont très lentes ou s\'arrêtent sur un miroir',
    summary: 'Les paquets viennent de serveurs appelés miroirs. Quand l\'un est lent ou en panne, les téléchargements n\'avancent plus.',
    steps: [
      s('Reclasse les miroirs maintenant. Cela prend un moment.', ['sudo cachyos-rate-mirrors']),
      s('Vérifie que le reclassement automatique est actif.', ['systemctl status cachyos-rate-mirrors.timer']),
      s('Relance la mise à jour.', ['sudo pacman -Syu'])
    ],
    tip: 'Des miroirs peuvent être lents quelques heures pour tout le monde : si rien ne change, réessaie plus tard.',
    sources: ['https://discuss.cachyos.org/t/how-do-i-update-the-download-mirrors/29010']
  },
  {
    id: 'orphelins', title: 'Retirer les paquets devenus inutiles (orphelins)',
    summary: 'Un paquet « orphelin » a été installé seulement parce qu\'un autre en avait besoin, et plus rien ne l\'utilise. Lis la liste avant de supprimer.',
    steps: [
      s('Affiche la liste des orphelins. Si rien ne s\'affiche, tu n\'en as pas.', ['pacman -Qdt']),
      s('Si la liste te paraît sans danger, retire-les. « argument \'-\' specified with empty stdin » veut dire qu\'il n\'y avait rien à retirer.', ['pacman -Qdtq | sudo pacman -Rn -'], { note: 'Si de nouveaux orphelins apparaissent ensuite, répète les deux étapes.' }),
      s('Pour garder un paquet de la liste, marque-le comme installé volontairement.', ['sudo pacman -D --asexplicit {paquet}'])
    ],
    fields: ['paquet'],
    tip: 'Ne retire que ce que tu comprends. Un orphelin qui revient après chaque mise à jour sert souvent à un logiciel de l\'AUR.',
    sources: ['https://wiki.archlinux.org/title/Pacman/Tips_and_tricks']
  },
  {
    id: 'cache', title: 'Le disque se remplit à cause des anciens paquets (cache de pacman)',
    summary: 'pacman garde les anciens fichiers de paquets pour pouvoir revenir en arrière, mais cela prend de la place. paccache ne garde que les trois plus récents de chaque paquet.',
    steps: [
      s('Regarde la taille du cache.', ['du -sh /var/cache/pacman/pkg']),
      s('Simule le nettoyage : rien n\'est effacé. Si la commande n\'existe pas, installe d\'abord « pacman-contrib ».', ['paccache -d']),
      s('Supprime les anciennes versions et garde les trois dernières de chaque paquet.', ['sudo paccache -r']),
      s('Pour que ce nettoyage se fasse seul chaque semaine.', ['sudo systemctl enable --now paccache.timer'])
    ],
    tip: 'Évite « pacman -Scc » : il vide tout le cache, y compris ce qui sert à revenir en arrière.',
    sources: ['https://man.archlinux.org/man/paccache.8']
  },
  {
    id: 'instantanes', title: 'Revenir en arrière quand une mise à jour a tout cassé (instantanés btrfs)',
    summary: 'Si CachyOS est installé en btrfs, des copies figées du système sont prises à chaque mise à jour. Ce ne sont pas des sauvegardes : elles restent sur le même disque. Omni ne s\'en sert jamais.',
    steps: [
      s('Vérifie que ton système est en btrfs : la commande doit répondre « btrfs ».', ['findmnt -no FSTYPE /']),
      s('Liste les instantanés existants.', ['sudo snapper list']),
      s('Avant un gros changement, crée un instantané à la main.', ['sudo snapper create --type single --description "Avant mon changement"']),
      s('Revenir en arrière avec Limine : au démarrage, ouvre « Snapshots », choisis l\'instantané, puis accepte la restauration proposée.'),
      s('Revenir en arrière avec GRUB : démarre sur l\'instantané depuis le menu, puis ouvre Btrfs Assistant, « Browse/Restore », « Restore », et redémarre.', ['btrfs-assistant-launcher']),
      s('Instantanés absents du menu avec Limine : régénère les entrées.', ['sudo limine-mkinitcpio'], { danger: true }),
      s('La même chose avec GRUB (le paquet grub-btrfs-support doit être installé).', ['sudo grub-mkconfig -o /boot/grub/grub.cfg'], { danger: true }),
      s('La même chose avec systemd-boot.', ['sudo sdboot-manage gen'], { danger: true })
    ],
    tip: 'Lance seulement la commande de TON gestionnaire de démarrage. Les instantanés n\'aident pas après une panne de matériel.',
    sources: ['https://wiki.cachyos.org/configuration/btrfs_snapshots/']
  },
  {
    id: 'steam-disque', any: true, title: 'Steam (Flatpak) ne voit pas mon disque de jeux',
    summary: 'Un Flatpak ne voit que quelques dossiers. Un disque ajouté ailleurs reste invisible pour Steam tant qu\'on ne l\'autorise pas. Écris d\'abord le dossier du disque ci-dessous.',
    steps: [
      s('Donne à Steam le droit de voir le dossier du disque.', ['flatpak override --user --filesystem={dossier} com.valvesoftware.Steam']),
      s('Ferme complètement Steam. S\'il ne se ferme pas, cette commande l\'arrête.', ['flatpak kill com.valvesoftware.Steam']),
      s('Relance Steam, puis ajoute le dossier dans ses Paramètres, section Stockage.'),
      s('Pour vérifier ce que Steam a le droit de voir.', ['flatpak override --user --show com.valvesoftware.Steam']),
      s('Pour annuler tous les droits que tu as ajoutés à Steam.', ['flatpak override --user --reset com.valvesoftware.Steam'])
    ],
    fields: ['dossier'],
    tip: 'Si le disque change de dossier, refais la première étape avec le nouveau dossier.',
    sources: ['https://discourse.flathub.org/t/how-to-add-a-new-library-to-steam/2359']
  },
  {
    id: 'appimage', title: 'Une AppImage ne se lance pas (rien ne se passe, ou erreur « FUSE »)',
    summary: 'Beaucoup d\'AppImage ont besoin de FUSE 2, qui n\'est pas installé d\'office sur CachyOS. Le terminal montre le message d\'erreur que le double-clic cache.',
    steps: [
      s('Lance l\'AppImage depuis le terminal pour lire le message d\'erreur.', ['~/AppImage/{fichier}']),
      s('Si le message parle de « libfuse.so.2 », installe FUSE 2.', ['sudo pacman -S fuse2']),
      s('Si le message dit « Permission denied », rends le fichier exécutable.', ['chmod +x ~/AppImage/{fichier}'])
    ],
    fields: ['fichier'],
    tip: 'Pour un autre message, cherche le nom du logiciel avec ce message sur le site du projet.',
    sources: ['https://docs.appimage.org/user-guide/troubleshooting/fuse.html']
  },
  {
    id: 'flatpak', any: true, title: 'Un Flatpak ne démarre plus, ou Flatpak se comporte bizarrement',
    summary: 'Après une coupure ou un téléchargement interrompu, Flatpak peut contenir des fichiers abîmés. Il sait se réparer lui-même. Omni installe les Flatpak pour ton compte (« user »).',
    steps: [
      s('Trouve l\'identifiant du logiciel : c\'est la colonne de droite.', ['flatpak list --app --columns=name,application']),
      s('Lance-le depuis le terminal pour lire le message d\'erreur.', ['flatpak run {appid}']),
      s('Répare les Flatpak de ton compte.', ['flatpak repair --user']),
      s('Si tu as aussi des Flatpak installés pour tout le PC, répare-les aussi.', ['sudo flatpak repair']),
      s('Retire les composants que plus aucun logiciel n\'utilise. Flatpak demande confirmation.', ['flatpak uninstall --unused']),
      s('Dernier recours : désinstalle puis réinstalle le logiciel. Tes données restent (n\'ajoute pas « --delete-data »).', ['flatpak uninstall {appid}', 'flatpak install --user flathub {appid}'])
    ],
    fields: ['appid'],
    tip: 'Un seul logiciel qui plante vient souvent de lui-même : lis le message de « flatpak run » avant de réparer.',
    sources: ['https://docs.flatpak.org/en/latest/using-flatpak.html']
  }
];

// Ce qu'on montre sur ce système : tout sur CachyOS, seulement les commandes Flatpak ailleurs.
function forDistro(id) {
  const all = id === 'cachyos';
  return { tested: all, fields: FIELDS, list: PROBLEMS.filter(p => all || p.any) };
}

module.exports = { PROBLEMS, FIELDS, forDistro };
