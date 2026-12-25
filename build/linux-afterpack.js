'use strict';
// Étape automatique d'electron-builder, exécutée juste avant de fabriquer l'installateur, l'AppImage ou le Flatpak.
//
// Windows et Linux, 1.3.12 (audit S2) : elle ferme des interrupteurs qu'Electron laisse ouverts pour le développement. Avec eux, un autre programme
// de l'ordinateur pouvait faire tourner son propre code sous le nom d'Omni Gaming.
//
// Linux seulement : elle remplace le programme d'Electron par un petit lanceur qui règle trois choses :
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

# 1.0 (audit S4) : tout retrait du bac à sable de Chromium est écrit dans un petit fichier (et signalé au programme, qui le met dans son journal), pas seulement sur la sortie
# d'erreur que personne ne lit quand on lance l'application depuis un raccourci. Ce fichier ne dépasse jamais ~50 Ko.
if [ -n "$XDG_STATE_HOME" ]; then STATE="$XDG_STATE_HOME/omni-gaming"; else STATE="$HOME/.local/state/omni-gaming"; fi
LOG="$STATE/lanceur.log"
note() {
  mkdir -p "$STATE" 2>/dev/null || return 0
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 50000 ]; then tail -n 100 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"; fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$LOG" 2>/dev/null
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
  OMNI_SANDBOX_NOTE="sans bac à sable : ce système interdit les espaces de noms utilisateur"
  note "bac à sable de Chromium retiré : ce système interdit les espaces de noms utilisateur (voir le guide Linux)."
fi
if [ -n "$FORCED" ] && [ -n "$SANDBOX" ]; then
  OMNI_SANDBOX_NOTE="sans bac à sable : demandé avec OMNI_SANS_SANDBOX"
  note "bac à sable de Chromium retiré : demandé avec OMNI_SANS_SANDBOX."
fi
export OMNI_SANDBOX_NOTE

START=$(date +%s)
"$BIN" $BASE $SANDBOX "$@"
CODE=$?

# Plantage immédiat avec le bac à sable : on réessaie une fois sans, et on le dit.
if [ "$CODE" -ne 0 ] && [ -z "$FORCED" ] && [ -z "$SANDBOX" ]; then
  NOW=$(date +%s)
  if [ $((NOW - START)) -lt 15 ]; then
    echo "Omni Gaming s'est arrêté tout de suite (code $CODE) : nouvel essai sans le bac à sable de Chromium." >&2
    note "arrêt immédiat avec le bac à sable (code $CODE) : nouvel essai SANS le bac à sable de Chromium."
    OMNI_SANDBOX_NOTE="sans bac à sable : nouvel essai après un arrêt immédiat (code $CODE)"
    export OMNI_SANDBOX_NOTE
    exec "$BIN" $BASE --no-sandbox "$@"
  fi
fi
exit "$CODE"
`;

exports.WRAPPER = WRAPPER;

// Noms d'electron-builder (« electronFuses »). Ils ne peuvent pas être mis dans package.json : sous Linux, electron-builder les réglerait après
// cette étape, donc sur le petit lanceur au lieu du vrai programme.
const SWITCHES = {
  runAsNode: false,                             // ELECTRON_RUN_AS_NODE : exécuter n'importe quel fichier avec le programme d'Omni
  enableNodeOptionsEnvironmentVariable: false,  // NODE_OPTIONS : charger du code en plus au démarrage
  enableNodeCliInspectArguments: false,         // --inspect : prendre la main sur le programme
  onlyLoadAppFromAsar: true                     // seul le fichier app.asar est chargé, jamais un dossier « app » posé à côté
};
exports.SWITCHES = SWITCHES;

exports.default = async function afterPack(context) {
  if (!context) return;
  const p = context.packager;
  await p.addElectronFuses(context, await p.generateFuseConfig(SWITCHES));
  if (context.electronPlatformName !== 'linux') return;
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
