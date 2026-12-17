#!/usr/bin/env bash
# Lanceur pour Linux. Usage : bash linux/demarrer.sh   (ou bash linux/demarrer.sh --sans-sandbox si l'application refuse de s'ouvrir)
# Ce fichier est dans le dossier « linux » : il travaille dans le dossier du projet (son parent).
cd "$(dirname "$(readlink -f "$0")")/.." || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js n'est pas installé. Installe la version LTS depuis https://nodejs.org/fr/download"
  echo "(ou avec le gestionnaire de paquets de ta distribution), puis relance bash linux/demarrer.sh"
  exit 1
fi

if [ ! -f node_modules/electron/package.json ]; then
  echo "Première installation : téléchargement des composants (une seule fois)..."
  npm install --no-audit --no-fund || { echo "L'installation a échoué. Vérifie ta connexion Internet."; exit 1; }
fi

# Mise à jour d'Electron préparée par l'application (Options > Outils et connexion) : installée ici, avant l'ouverture.
if [ -f maj-electron.txt ]; then
  EV="$(tr -d '\r\n ' < maj-electron.txt)"
  rm -f maj-electron.txt
  if printf '%s' "$EV" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
    echo "Mise à jour d'Electron (le moteur de l'application, avec Chromium) vers $EV : environ 100 Mo, quelques minutes."
    if ! npm install "electron@$EV" --no-save --no-audit --no-fund; then
      echo "La mise à jour d'Electron a échoué : retour à la version précédente."
      npm install --no-audit --no-fund
    fi
  fi
fi

echo "Au tout premier lancement, Electron (le moteur de l'application, environ 100 Mo) se télécharge d'abord."
echo "Aucune fenêtre n'apparaît pendant ce temps : c'est normal."
# Réglages propres à Linux (variables à mettre devant la commande) :
#   OMNI_SANS_SANDBOX=1 (ou l'option --sans-sandbox) : retire le bac à sable de Chromium, si l'application refuse de s'ouvrir
#   OMNI_X11=1 : force X11 (XWayland) au lieu de Wayland     OMNI_SANS_GPU=1 : désactive l'accélération graphique
userns_ok() {
  if command -v unshare >/dev/null 2>&1; then
    unshare --user true >/dev/null 2>&1
    return $?
  fi
  [ "$(cat /proc/sys/user/max_user_namespaces 2>/dev/null || echo 0)" -gt 0 ]
}
# 1.0 (audit S4) : tout retrait du bac à sable de Chromium est écrit dans un petit fichier (et signalé au programme, qui le met dans son journal).
if [ -n "$XDG_STATE_HOME" ]; then STATE="$XDG_STATE_HOME/omni-gaming"; else STATE="$HOME/.local/state/omni-gaming"; fi
LOG="$STATE/lanceur.log"
note() {
  mkdir -p "$STATE" 2>/dev/null || return 0
  if [ -f "$LOG" ] && [ "$(wc -c < "$LOG" 2>/dev/null || echo 0)" -gt 50000 ]; then tail -n 100 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"; fi
  echo "$(date '+%Y-%m-%d %H:%M:%S') $1" >> "$LOG" 2>/dev/null
}
BASE=""
if [ -n "$OMNI_X11" ]; then BASE="--ozone-platform=x11"; else BASE="--ozone-platform-hint=auto"; fi
if [ -n "$OMNI_SANS_GPU" ]; then BASE="$BASE --disable-gpu"; fi
SANDBOX=""
FORCED=""
if [ "$1" = "--sans-sandbox" ] || [ -n "$OMNI_SANS_SANDBOX" ]; then
  SANDBOX="--no-sandbox"; FORCED=1
elif ! userns_ok; then
  SANDBOX="--no-sandbox"
  OMNI_SANDBOX_NOTE="sans bac à sable : ce système interdit les espaces de noms utilisateur"
  note "bac à sable de Chromium retiré : ce système interdit les espaces de noms utilisateur (voir le guide Linux)."
fi
if [ -n "$FORCED" ] && [ -n "$SANDBOX" ]; then
  OMNI_SANDBOX_NOTE="sans bac à sable : demandé avec OMNI_SANS_SANDBOX"
  note "bac à sable de Chromium retiré : demandé avec OMNI_SANS_SANDBOX ou --sans-sandbox."
fi
export OMNI_SANDBOX_NOTE

START=$(date +%s)
./node_modules/.bin/electron . $BASE $SANDBOX
CODE=$?
# Arrêt immédiat avec le bac à sable : un seul nouvel essai sans, annoncé clairement.
if [ "$CODE" -ne 0 ] && [ -z "$FORCED" ] && [ -z "$SANDBOX" ] && [ $(( $(date +%s) - START )) -lt 15 ]; then
  echo "Omni Gaming s'est arrêté tout de suite (code $CODE) : nouvel essai sans le bac à sable de Chromium."
  note "arrêt immédiat avec le bac à sable (code $CODE) : nouvel essai SANS le bac à sable de Chromium."
  OMNI_SANDBOX_NOTE="sans bac à sable : nouvel essai après un arrêt immédiat (code $CODE)"
  export OMNI_SANDBOX_NOTE
  exec ./node_modules/.bin/electron . $BASE --no-sandbox
fi
exit "$CODE"
