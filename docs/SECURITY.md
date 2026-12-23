# Sécurité

## Versions suivies

Seule la dernière version publiée sur GitHub reçoit des corrections.

## Signaler une faille

Utiliser **Security → Report a vulnerability** sur la page GitHub du projet (signalement privé).
Si ce bouton n'est pas disponible, ouvrir un ticket sans détail technique en demandant un contact privé.

Indiquer la version d'Omni Gaming, le système, et les étapes pour reproduire.
Ne jamais joindre de mot de passe, de jeton, de cookie ni de code de connexion.

## Principes

- Connexion aux comptes sur les pages officielles ; aucun mot de passe n'est enregistré ni journalisé.
- Une seule exception, à la demande : pour les téléchargements Steam, le mot de passe peut être tapé dans l'application, qui le transmet à Aurelia (par son environnement, jamais en ligne de commande) puis l'oublie. Le QR code reste possible.
- Aucun jeton, cookie ou code dans le journal.
- Aucune modification ni contournement des protections (DRM) : seuls les outils des boutiques sont utilisés.
- Interface isolée (context isolation, sandbox, politique de contenu) ; pont fermé entre la page et le programme.
- Les programmes non signés déclenchent un avertissement de Windows : ne télécharger que depuis la page GitHub du projet.

Voir aussi : [Ce qu'Omni Gaming fait avec vos données](vos-donnees.md).
