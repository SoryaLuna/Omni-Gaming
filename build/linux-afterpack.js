'use strict';
// Étape automatique d'electron-builder, exécutée juste avant de fabriquer l'AppImage (et ignorée pour Windows).
// Elle remplace le programme d'Electron par un petit lanceur qui règle trois choses propres à Linux :
//  - le bac à sable de Chromium (gardé quand le système le permet, retiré sinon, avec un nouvel essai automatique si ça plante) ;
//  - Wayland / X11 (détection automatique, ou X11 forcé avec OMNI_X11=1) ;
//  - un interrupteur de secours pour la carte graphique (OMNI_SANS_GPU=1).
// Le vrai programme d'Electron est renommé « omni-gaming.bin ».

const fs = require('fs');
const path = require('path');

const WRAPPER = String.raw`#!/bin/sh
# Lanceur d'Omni Gaming pour Linux (créé à la fabrication de l'AppImage).
# Variables utiles (à mettre devant la commande) :
#   OMNI_SANS_SANDBOX=1   retire le bac à sable de Chromium (si l'application refuse de s'ouvrir)
#   OMNI_AVEC_SANDBOX=1   impose le bac à sable, sans essai de repli
#   OMNI_X11=1            force X11 (XWayland) au lieu de Wayland
#   OMNI_SANS_GPU=1       désactive l'accélération graphique (si la fenêtre reste noire)
HERE="$(dirname "$(readlink -f "$0")")"
BIN="$HERE/omni-gaming.bin"

userns_ok() {
  if command -v unshare >/dev/null 2>&1; then
    unshare --user true >/dev/null 2>&1
    return $?
  fi
  [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null || echo 0)" -gt 0 ]
}

BASE=""
# --class : nom de fenêtre « omni-gaming » (le programme d'Electron s'appelle « omni-gaming.bin ») ; la barre des tâches l'associe ainsi au raccourci et au logo d'Omni Gaming.
if [ -n "$OMNI_X11" ]; then BASE="--ozone-platform=x11"; else BASE="--ozone-platform-hint=auto"; fi
BASE="$BASE --class=omni-gaming"
if [ -n "$OMNI_SANS_GPU" ]; then BASE="$BASE --disable-gpu"; fi

SANDBOX=""
FORCED=""
if [ -n "$OMNI_SANS_SANDBOX" ]; then
  SANDBOX="--no-sandbox"; FORCED=1
elif [ -n "$OMNI_AVEC_SANDBOX" ]; then
  FORCED=1
elif ! userns_ok; then
  SANDBOX="--no-sandbox"
fi

START=$(date +%s)
"$BIN" $BASE $SANDBOX "$@"
CODE=$?

# Plantage immédiat avec le bac à sable : on réessaie une fois sans, et on le dit.
if [ "$CODE" -ne 0 ] && [ -z "$FORCED" ] && [ -z "$SANDBOX" ]; then
  NOW=$(date +%s)
  if [ $((NOW - START)) -lt 15 ]; then
    echo "Omni Gaming s'est arrêté tout de suite (code $CODE) : nouvel essai sans le bac à sable de Chromium." >&2
    exec "$BIN" $BASE --no-sandbox "$@"
  fi
fi
exit "$CODE"
`;

exports.WRAPPER = WRAPPER;

exports.default = async function afterPack(context) {
  if (!context || context.electronPlatformName !== 'linux') return;
  const dir = context.appOutDir;
  const name = (context.packager && context.packager.executableName) || 'omni-gaming';
  const real = path.join(dir, name);
  const moved = real + '.bin';
  if (!fs.existsSync(real)) throw new Error('afterPack Linux : programme introuvable : ' + real);
  fs.renameSync(real, moved);
  fs.writeFileSync(real, WRAPPER, { mode: 0o755 });
  fs.chmodSync(real, 0o755);
  // Le lanceur cherche « omni-gaming.bin » : le nom doit correspondre à celui qu'on vient de créer.
  if (path.basename(moved) !== 'omni-gaming.bin') {
    fs.writeFileSync(real, WRAPPER.replace('omni-gaming.bin', path.basename(moved)), { mode: 0o755 });
  }
};
