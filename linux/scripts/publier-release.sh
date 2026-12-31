#!/usr/bin/env bash
# Termine la mise en ligne d'une version sur GitHub (page « Releases »).
# Lancé automatiquement par .github/workflows/release.yml, une fois le .exe (Windows), l'AppImage et le Flatpak (Linux) fabriqués :
#     bash scripts/publier-release.sh v0.38.0 0.38.0
# Tu n'as jamais besoin de le lancer toi-même.
#
# Le programme de fabrication (electron-builder) a déjà déposé le .exe dans un BROUILLON de version (invisible du public), et la fabrication Linux
# y a déposé l'AppImage. Ce script : vérifie que les 3 fichiers Windows sont bien dans le brouillon (il ajoute ceux qui manquent depuis le dossier dist/),
# vérifie aussi les 3 fichiers Linux : s'ils manquent (fabrication Linux en échec), la version Windows est PUBLIÉE QUAND MÊME et le manque est signalé
# (une prochaine fabrication ajoutera l'AppImage à la version déjà publiée, sans changer de numéro) ; avec OMNI_LINUX_OBLIGATOIRE=1, rien n'est publié sans eux,
# fixe l'étiquette (« tag ») et le texte de la version, puis PUBLIE le brouillon. Les mises à jour automatiques ne voient donc
# jamais une version à moitié envoyée. (GitHub avait refusé de créer directement une version publiée : erreur 422.)
set -euo pipefail
# NOTE : pour savoir si un nom est dans une liste, on lit la liste directement (grep -q ... <<< "$liste") et on n'utilise PAS « printf | grep -q » :
# avec « pipefail », ce tuyau se trompe au hasard (grep s'arrête dès qu'il a trouvé, et printf reçoit alors une erreur) et ferait croire à tort qu'un fichier manque.

TAG="${1:?étiquette manquante (exemple : v0.35.0)}"
VER="${2:?numéro de version manquant (exemple : 0.35.0)}"
SHA="${GITHUB_SHA:-}"
REPO="${GH_REPO:-}"

NOMS=("Omni-${VER}-installateur.exe" "Omni-${VER}-installateur.exe.blockmap" "latest.yml")
NOMS_LINUX=("Omni-${VER}-x86_64.AppImage" "latest-linux.yml" "Omni-${VER}-x86_64.flatpak")
if [ "${OMNI_LINUX_OBLIGATOIRE:-}" = "1" ]; then NOMS+=("${NOMS_LINUX[@]}"); NOMS_LINUX=(); fi
# Réglage de secours : avec OMNI_SANS_LINUX=1, les fichiers Linux ne sont pas attendus (utilisé pendant la 2.1).
if [ "${OMNI_SANS_LINUX:-}" = "1" ]; then NOMS_LINUX=(); echo "Linux : pas de fichiers dans cette version."; fi

echo "Contenu du dossier dist :"
ls -la dist 2>/dev/null || echo "(le dossier dist n'existe pas)"

# 1. Ce que GitHub a déjà reçu pour cette version (brouillon déposé par electron-builder).
existe=0
deja=""
if deja="$(gh release view "$TAG" --json assets --jq '.assets[].name' 2>/dev/null)"; then existe=1; fi

# 2. Fichiers à ajouter : ceux qui ne sont pas encore dans la version et qu'on a dans dist/.
ajouter=()
manque=0
for n in "${NOMS[@]}"; do
  if [ "$existe" = 1 ] && grep -qxF "$n" <<< "$deja"; then
    echo "Déjà dans la version : $n"
  elif [ -f "dist/$n" ]; then
    ajouter+=("dist/$n")
  else
    echo "Introuvable (ni sur GitHub, ni dans dist) : $n"
    manque=1
  fi
done
if [ "$manque" = 1 ]; then
  echo "La fabrication n'a pas produit tous les fichiers attendus : rien n'est publié."
  exit 1
fi

# Fichiers Linux : on les ajoute s'ils sont là ; sinon on prévient, sans bloquer la version Windows.
linux_ok=1
for n in ${NOMS_LINUX[@]+"${NOMS_LINUX[@]}"}; do
  if [ "$existe" = 1 ] && grep -qxF "$n" <<< "$deja"; then
    echo "Déjà dans la version : $n"
  elif [ -f "dist/$n" ]; then
    ajouter+=("dist/$n")
  else
    echo "ATTENTION : $n est introuvable (une fabrication Linux n'a pas abouti). La version Windows est publiée sans ce fichier Linux."
    linux_ok=0
  fi
done

# 3. Texte de la version.
if [ -f docs/notes-de-version.md ]; then
  NOTES=(--notes-file docs/notes-de-version.md)
else
  NOTES=(--notes "Omni ${VER}")
fi

# 4. L'étiquette v0.35.0 doit désigner l'état exact du projet qui vient d'être fabriqué.
if [ -n "$SHA" ] && [ -n "$REPO" ]; then
  actuel="$(gh api "repos/${REPO}/git/ref/tags/${TAG}" --jq '.object.sha' 2>/dev/null || true)"
  if [ -z "$actuel" ]; then
    echo "Création de l'étiquette ${TAG}."
    gh api -X POST "repos/${REPO}/git/refs" -f "ref=refs/tags/${TAG}" -f "sha=${SHA}" --silent \
      || echo "(création impossible maintenant : GitHub la créera à la publication)"
  elif [ "$actuel" != "$SHA" ]; then
    echo "L'étiquette ${TAG} date d'un essai précédent : on la déplace sur la version fabriquée."
    gh api -X PATCH "repos/${REPO}/git/refs/tags/${TAG}" -f "sha=${SHA}" -F force=true --silent \
      || echo "(déplacement impossible : on continue)"
  fi
fi

# 5. Brouillon : créé s'il n'existe pas, complété sinon.
if [ "$existe" = 1 ]; then
  if [ "${#ajouter[@]}" -gt 0 ]; then
    echo "Ajout des fichiers manquants à la version ${TAG}."
    gh release upload "$TAG" "${ajouter[@]}" --clobber
  fi
  gh release edit "$TAG" --title "Omni ${VER}" "${NOTES[@]}"
else
  CIBLE=()
  if [ -n "$SHA" ]; then CIBLE=(--target "$SHA"); fi
  echo "Création de la version ${TAG} en brouillon, avec ses fichiers."
  gh release create "$TAG" "${ajouter[@]}" --draft --title "Omni ${VER}" "${NOTES[@]}" ${CIBLE[@]+"${CIBLE[@]}"}
fi

# 6. Publication, puis vérification de ce que voit le public.
echo "Publication de la version ${TAG}."
gh release edit "$TAG" --draft=false

fin="$(gh release view "$TAG" --json assets --jq '.assets[].name')"
echo "Fichiers publiés :"
printf '%s\n' "$fin"
for n in "${NOMS[@]}"; do
  if ! grep -qxF "$n" <<< "$fin"; then
    echo "ERREUR : $n n'apparaît pas sur la page de la version."
    exit 1
  fi
done
echo "Terminé : la version ${TAG} est en ligne."
for n in ${NOMS_LINUX[@]+"${NOMS_LINUX[@]}"}; do
  if ! grep -qxF "$n" <<< "$fin"; then
    echo "ATTENTION : la version Linux n'est pas complète sur la page de la version : $n manque. Relance la fabrication (Actions > Run workflow) pour l'ajouter."
    linux_ok=0
  fi
done
if [ "$linux_ok" = 1 ] && [ "${#NOMS_LINUX[@]}" -gt 0 ]; then echo "L'AppImage Linux est bien publiée avec la version Windows, avec le Flatpak."; fi
