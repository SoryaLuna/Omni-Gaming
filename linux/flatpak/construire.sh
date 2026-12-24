#!/bin/sh
# Fabrique « dist/OmniGaming-<version>-x86_64.flatpak ».
# À faire avant : npx electron-builder --linux dir --x64 (qui prépare dist/linux-unpacked).
# Il faut : flatpak, flatpak-builder, et le dépôt Flathub (pour le moteur « org.freedesktop.Platform » et la base Electron).
set -eu
ICI="$(cd "$(dirname "$0")" && pwd)"
RACINE="$(dirname "$(dirname "$ICI")")"
ID=io.github.SoryaLuna.OmniGaming
VERSION="$(node -p "require('$RACINE/package.json').version")"
PROGRAMME="${OMNI_PROGRAMME:-$RACINE/dist/linux-unpacked}"
SORTIE="${OMNI_SORTIE:-$RACINE/dist}"
[ -x "$PROGRAMME/omni-gaming.bin" ] || { echo "Programme introuvable : $PROGRAMME (lancer d'abord : npx electron-builder --linux dir --x64)" >&2; exit 1; }

TRAVAIL="$(mktemp -d "${TMPDIR:-/tmp}/omni-flatpak-XXXXXX")"
APP="$TRAVAIL/app"
mkdir -p "$APP/omni" "$SORTIE"
cp -a "$PROGRAMME/." "$APP/omni/"
cp "$ICI/omni-gaming.sh" "$ICI/$ID.desktop" "$APP/"
chmod 755 "$APP/omni-gaming.sh"
cp "$RACINE/src/assets/icon.png" "$APP/icone-256.png"
cp "$RACINE/build/icon.png" "$APP/icone-512.png"
sed -e "s/@VERSION@/$VERSION/" -e "s/@DATE@/$(date +%F)/" "$ICI/metainfo.xml.modele" > "$APP/$ID.metainfo.xml"
cp "$ICI/$ID.yml" "$TRAVAIL/"

# --disable-rofiles-fuse : la fabrication marche aussi sur les serveurs sans FUSE.
flatpak-builder --force-clean --disable-rofiles-fuse ${OMNI_BUILDER_OPTIONS:---user --install-deps-from=flathub} \
  --state-dir="$TRAVAIL/etat" --repo="$TRAVAIL/depot" "$TRAVAIL/build" "$TRAVAIL/$ID.yml"
flatpak build-bundle "$TRAVAIL/depot" "$SORTIE/OmniGaming-$VERSION-x86_64.flatpak" "$ID" \
  --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo
echo "Flatpak prêt : $SORTIE/OmniGaming-$VERSION-x86_64.flatpak"
echo "Dossier de travail (à supprimer si tu veux) : $TRAVAIL"
