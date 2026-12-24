#!/bin/sh
# Lanceur d'Omni Gaming dans le Flatpak.
#   OMNI_X11=1       force X11 (XWayland) au lieu de Wayland
#   OMNI_SANS_GPU=1  désactive l'accélération graphique (si la fenêtre reste noire)
# Dossier provisoire partagé avec l'ordinateur : icône près de l'horloge et « une seule fenêtre ».
export TMPDIR="$XDG_RUNTIME_DIR/app/$FLATPAK_ID"
BASE="--ozone-platform-hint=auto"
[ -n "$OMNI_X11" ] && BASE="--ozone-platform=x11"
[ -n "$OMNI_SANS_GPU" ] && BASE="$BASE --disable-gpu"
# « zypak » (fourni avec la base Electron de Flatpak) garde le bac à sable de Chromium à l'intérieur du Flatpak.
exec zypak-wrapper /app/omni/omni-gaming.bin $BASE --class=omni-gaming "$@"
