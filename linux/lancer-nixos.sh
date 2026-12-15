#!/usr/bin/env bash
# Ouvre Omni Gaming directement depuis les fichiers du dossier, sans fabriquer d'AppImage (test rapide sous NixOS).
# Au premier lancement, Electron (environ 100 Mo) se télécharge : aucune fenêtre n'apparaît pendant ce temps.
# Usage : bash linux/lancer-nixos.sh            (ajoute --sans-sandbox si l'application refuse de s'ouvrir)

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

if [ "${1:-}" != "--interne" ] && est_nixos; then
  CMD="steam-run bash $(printf '%q' "$SELF") --interne"
  for a in "$@"; do CMD="$CMD $(printf '%q' "$a")"; done
  lancer_dans_nix "$CMD"
fi
[ "${1:-}" = "--interne" ] && shift

exec bash ./linux/demarrer.sh "$@"
