#!/bin/sh
# Fabrique l'APK d'Omni pour Android, sans Android Studio.
# Il faut : un JDK, Node, et les paquets Debian/Ubuntu aapt, apksigner, zipalign, dalvik-exchange, android-sdk-platform-23.
# Usage : OMNI_CLE=chemin/omni-android.keystore OMNI_CLE_MDP=mot-de-passe [OMNI_BLOCAGES=liens.txt] sh android/construire-apk.sh [dossier de sortie]
# La clé de signature reste chez toi : elle ne doit jamais aller sur GitHub. Sans la même clé, une mise à jour ne s'installe pas par-dessus.
set -eu
ICI=$(cd "$(dirname "$0")" && pwd)
SORTIE=${1:-"$ICI/build"}
ANDROID_JAR=${ANDROID_JAR:-/usr/lib/android-sdk/platforms/android-23/android.jar}
: "${OMNI_CLE:?donne le chemin de la clé dans OMNI_CLE}" "${OMNI_CLE_MDP:?donne son mot de passe dans OMNI_CLE_MDP}"
VERSION=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ICI/AndroidManifest.xml")
T=$(mktemp -d)
trap 'find "$T" -delete' EXIT
mkdir -p "$T/gen" "$T/obj" "$T/assets" "$SORTIE"

node "$ICI/bundle.js" > "$T/assets/shared.js"
cp "$ICI/web/index.html" "$ICI/web/app.css" "$ICI/web/ui.js" "$ICI/web/roue.js" "$ICI/web/cards.js" "$ICI/web/media.js" "$ICI/web/reading.js" "$ICI/web/radio.js" "$ICI/web/app.js" "$ICI/web/vendor/jsQR.js" "$ICI/web/vendor/jsQR.LICENSE" "$T/assets/"
# Le lecteur de la page « Lecture » : les mêmes fichiers que sur PC (reprise à la page, antipub, QR code).
cp "$ICI/../src/lecture/assets/position.js" "$ICI/../src/lecture/assets/adblock.txt" "$ICI/../src/lecture/assets/qrcode.js" "$ICI/../src/lecture/assets/qr.js" "$ICI/../src/lecture/assets/LICENSE-qrcode-generator-MIT.txt" "$T/assets/"
# Le dessin des cartes de collection : le même que sur PC (1.4.16).
cp "$ICI/../src/shared/tcg.js" "$ICI/../src/shared/tcg.css" "$T/assets/"
# Les icônes : la même famille que sur PC, avec sa licence (2.1.3).
cp "$ICI/../src/shared/icons.js" "$ICI/../src/shared/LICENCE-Phosphor.txt" "$T/assets/"
# « Mes livres » (2.0.1) : le même lecteur que sur PC (PDF, EPUB, CBZ, CBR), avec ses bibliothèques et leurs licences.
LIVRES="$ICI/../src/lecture/books"
cp "$ICI/web/books.js" "$LIVRES/formats.js" "$LIVRES/meta.js" "$LIVRES/vendor/fflate.js" "$T/assets/"
cp "$LIVRES"/vendor/LICENSE*fflate* "$T/assets/"
mkdir -p "$T/assets/lecture/books" "$T/assets/shared"
cp "$LIVRES/reader.html" "$LIVRES/reader.css" "$LIVRES/reader.js" "$LIVRES/formats.js" "$LIVRES/meta.js" "$LIVRES/host-android.js" "$T/assets/lecture/books/"
cp -R "$LIVRES/vendor" "$T/assets/lecture/books/"
# La police de lecture (Literata, licence OFL) et sa licence (2.0.2).
cp -R "$LIVRES/fonts" "$T/assets/lecture/books/"
cp "$ICI/../src/shared/i18n.js" "$ICI/../src/shared/lang-en.js" "$T/assets/shared/"
# La roue : la page du PC, avec ses fichiers.
node "$ICI/roue-page.js" "$T/assets"
# Blocages préparés à part (un lien par ligne) : ils restent hors des sources publiques. Sans ce fichier, la liste est vide.
node "$ICI/blocages.js" "${OMNI_BLOCAGES:-}" > "$T/assets/blocages.js"
# 2.1.5 : un réglage d'Android plus récent que le SDK 23 (voir android/attrs). Ses avertissements sont attendus : ils ne s'affichent qu'en cas d'échec.
aapt package -f -x -M "$ICI/attrs/AndroidManifest.xml" -S "$ICI/attrs/res" -F "$T/attrs.apk" > "$T/aapt.log" 2>&1 || { cat "$T/aapt.log" >&2; exit 1; }
aapt package -f -m -J "$T/gen" -M "$ICI/AndroidManifest.xml" -S "$ICI/res" -I "$ANDROID_JAR" -I "$T/attrs.apk" > "$T/aapt.log" 2>&1 || { cat "$T/aapt.log" >&2; exit 1; }
# « stubs » : des classes d'Android plus récentes que le SDK 23, pour compiler seulement (elles sont déjà sur le téléphone, jamais dans l'APK).
mkdir -p "$T/stubs"
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR" -d "$T/stubs" $(find "$ICI/stubs" -name '*.java')
javac -nowarn -encoding UTF-8 -source 8 -target 8 -bootclasspath "$ANDROID_JAR" -classpath "$ANDROID_JAR:$T/stubs" -d "$T/obj" $(find "$ICI/java" "$T/gen" -name '*.java')
dalvik-exchange --dex --output="$T/classes.dex" "$T/obj"
aapt package -f -0 arsc -M "$ICI/AndroidManifest.xml" -S "$ICI/res" -A "$T/assets" -I "$ANDROID_JAR" -I "$T/attrs.apk" -F "$T/brut.apk" > "$T/aapt.log" 2>&1 || { cat "$T/aapt.log" >&2; exit 1; }
(cd "$T" && aapt add brut.apk classes.dex > /dev/null)
zipalign -f 4 "$T/brut.apk" "$T/aligne.apk"
apksigner sign --ks "$OMNI_CLE" --ks-pass env:OMNI_CLE_MDP --out "$SORTIE/OmniAndroid-$VERSION.apk" "$T/aligne.apk"
apksigner verify "$SORTIE/OmniAndroid-$VERSION.apk"
echo "OK : $SORTIE/OmniAndroid-$VERSION.apk"
