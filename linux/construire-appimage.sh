#!/usr/bin/env bash
# Fabrique le fichier AppImage d'Omni Gaming (dossier « dist »).
# Pensé pour NixOS, fonctionne aussi sur une autre distribution qui a déjà Node.js.
# Usage : bash linux/construire-appimage.sh
# Il faut Internet (environ 300 Mo la première fois) et 5 à 10 minutes.

[ -z "${BASH_VERSION:-}" ] && exec bash "$0" "$@"
SELF="$(readlink -f "$0")"
cd "$(dirname "$SELF")/.." || exit 1   # le dossier du projet (ce fichier est dans « linux »)

est_nixos() { [ -e /etc/NIXOS ] || grep -qi '^ID=nixos' /etc/os-release 2>/dev/null; }

# Lance la commande « $1 » dans un environnement avec Node.js et steam-run (un mini-Linux « classique », indispensable à Electron sous NixOS).
# On prend steam-run-free (libre, rien à autoriser) ; si ta version de nixpkgs ne l'a pas, steam-run avec l'autorisation « unfree » pour cette seule commande.
lancer_dans_nix() {
  local cmd="$1" fhs="steam-run-free"
  if command -v nix-shell >/dev/null 2>&1 && nix-instantiate --find-file nixpkgs >/dev/null 2>&1; then
    if ! nix-instantiate --eval -E 'with import <nixpkgs> {}; steam-run-free.name' >/dev/null 2>&1; then
      fhs="steam-run"; export NIXPKGS_ALLOW_UNFREE=1
    fi
    exec nix-shell -p nodejs "$fhs" --run "$cmd"
  elif command -v nix >/dev/null 2>&1; then
    local nx=(nix --extra-experimental-features 'nix-command flakes')
    if "${nx[@]}" eval nixpkgs#steam-run-free.name >/dev/null 2>&1; then
      exec "${nx[@]}" shell nixpkgs#nodejs nixpkgs#steam-run-free --command bash -c "$cmd"
    fi
    export NIXPKGS_ALLOW_UNFREE=1
    exec "${nx[@]}" shell --impure nixpkgs#nodejs nixpkgs#steam-run --command bash -c "$cmd"
  fi
  echo "Je ne trouve pas la commande « nix ». Vérifie que Nix est bien installé, puis relance."
  exit 1
}

# Le script se relance donc lui-même dans cet environnement.
if [ "${1:-}" != "--interne" ] && est_nixos; then
  echo "NixOS détecté : préparation de l'environnement (node + steam-run), la première fois ça télécharge un peu."
  CMD="steam-run bash $(printf '%q' "$SELF") --interne"
  for a in "$@"; do CMD="$CMD $(printf '%q' "$a")"; done
  lancer_dans_nix "$CMD"
fi
[ "${1:-}" = "--interne" ] && shift

echec() {
  echo
  echo "La fabrication a échoué à l'étape : $1"
  echo "Copie les messages ci-dessus et envoie-les moi."
  exit 1
}

if [ "$(uname -m)" != "x86_64" ]; then
  echo "Ce script fabrique l'AppImage pour les PC 64 bits classiques (x86_64). Ta machine est : $(uname -m)."
  exit 1
fi
command -v node >/dev/null 2>&1 || { echo "Node.js est introuvable. Installe-le (par exemple : nix-shell -p nodejs) puis relance."; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "npm est introuvable. Installe Node.js complet puis relance."; exit 1; }

VERSION="$(node -p "require('./package.json').version" 2>/dev/null)"
echo
echo "Fabrication d'Omni Gaming $VERSION (AppImage)."
echo

echo "[1/3] Installation des composants de base (Electron, environ 100 Mo)..."
npm install --no-audit --no-fund || echec "installation d'Electron"

echo
echo "[2/3] Installation de l'outil de fabrication (electron-builder)..."
npm install --no-save --no-audit --no-fund electron-builder@26.18.0 || echec "installation d'electron-builder"

echo
echo "[3/3] Fabrication de l'AppImage..."
export CSC_IDENTITY_AUTO_DISCOVERY=false
npx electron-builder --linux AppImage --x64 -c.compression=normal || echec "fabrication de l'AppImage"

FICHIER="$(ls -1 dist/*.AppImage 2>/dev/null | head -n 1)"
[ -n "$FICHIER" ] || echec "le fichier .AppImage est introuvable dans « dist »"
chmod +x "$FICHIER"

echo
echo "==========================================================="
echo " Terminé. Le fichier est ici :"
echo "   $PWD/$FICHIER"
echo
echo " Pour l'ouvrir sous NixOS :"
echo "   bash linux/lancer-appimage.sh"
echo "==========================================================="
