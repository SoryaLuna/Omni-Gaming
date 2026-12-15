#!/usr/bin/env bash
# Ouvre l'AppImage d'Omni Gaming fabriquée par linux/construire-appimage.sh (ou n'importe quel .AppImage donné en argument).
# Usage : bash linux/lancer-appimage.sh                (cherche le fichier dans « dist »)
#         bash linux/lancer-appimage.sh /chemin/OmniGaming.AppImage
# Les variables OMNI_SANS_SANDBOX=1, OMNI_X11=1 et OMNI_SANS_GPU=1 peuvent être mises devant la commande.

[ -z "${BASH_VERSION:-}" ] && exec bash "$0" "$@"
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1   # le dossier du projet (ce fichier est dans « linux »)

if [ -n "${1:-}" ] && [ -f "$1" ]; then
  FICHIER="$1"; shift
else
  FICHIER="$(ls -1t dist/*.AppImage 2>/dev/null | head -n 1)"
fi
if [ -z "$FICHIER" ] || [ ! -f "$FICHIER" ]; then
  echo "Aucun fichier .AppImage trouvé. Fabrique-le d'abord : bash linux/construire-appimage.sh"
  exit 1
fi
chmod +x "$FICHIER" 2>/dev/null

est_nixos() { [ -e /etc/NIXOS ] || grep -qi '^ID=nixos' /etc/os-release 2>/dev/null; }

if est_nixos; then
  if command -v appimage-run >/dev/null 2>&1; then
    exec appimage-run "$FICHIER" "$@"
  fi
  echo "« appimage-run » n'est pas installé de façon permanente : je l'utilise le temps de cette ouverture."
  if command -v nix-shell >/dev/null 2>&1 && nix-instantiate --find-file nixpkgs >/dev/null 2>&1; then
    exec nix-shell -p appimage-run --run "appimage-run $(printf '%q' "$FICHIER")$(for a in "$@"; do printf ' %q' "$a"; done)"
  fi
  exec nix --extra-experimental-features 'nix-command flakes' shell nixpkgs#appimage-run --command appimage-run "$FICHIER" "$@"
fi
exec "$FICHIER" "$@"
