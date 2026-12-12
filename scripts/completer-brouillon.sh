#!/usr/bin/env bash
# Complète le BROUILLON de version sur GitHub avec les fichiers fabriqués dans le dossier dist/ (lancé par .github/workflows/release.yml, juste après la fabrication).
#     bash scripts/completer-brouillon.sh v0.38.0 0.38.0 NOM_DE_FICHIER [NOM_DE_FICHIER...]
# Tu n'as jamais besoin de le lancer toi-même.
#
# Pourquoi : l'outil de fabrication (electron-builder) dépose normalement tout seul ses fichiers dans le brouillon, mais il arrive qu'il n'en dépose qu'une partie
# (par exemple seulement le .blockmap). Les machines de fabrication disparaissant à la fin du travail, ce script envoie ce qui manque TOUT DE SUITE,
# tant que le dossier dist/ existe. Il ne publie rien : la publication est faite plus tard par scripts/publier-release.sh.
set -euo pipefail
# NOTE : on lit la liste directement (grep -q ... <<< "$liste") et on n'utilise pas « printf | grep -q » : avec « pipefail », ce tuyau se trompe au hasard.

TAG="${1:?étiquette manquante (exemple : v0.38.0)}"
VER="${2:?numéro de version manquant (exemple : 0.38.0)}"
shift 2
[ "$#" -gt 0 ] || { echo "Aucun nom de fichier donné."; exit 1; }
NOMS=("$@")
SHA="${GITHUB_SHA:-}"

echo "Contenu du dossier dist :"
ls -la dist 2>/dev/null || echo "(le dossier dist n'existe pas)"

existe=0
deja=""
if deja="$(gh release view "$TAG" --json assets --jq '.assets[].name' 2>/dev/null)"; then existe=1; fi
echo "Déjà dans le brouillon ${TAG} :"
if [ "$existe" = 1 ]; then printf '%s\n' "$deja" | sed 's/^/  /'; else echo "  (pas de brouillon pour le moment)"; fi

ajouter=()
manque=0
for n in "${NOMS[@]}"; do
  if [ "$existe" = 1 ] && grep -qxF "$n" <<< "$deja"; then
    echo "Déjà là : $n"
  elif [ -f "dist/$n" ]; then
    echo "À envoyer : $n"
    ajouter+=("dist/$n")
  else
    echo "INTROUVABLE (ni sur GitHub, ni dans dist) : $n"
    manque=1
  fi
done
if [ "$manque" = 1 ]; then
  echo "La fabrication n'a pas produit tous les fichiers attendus : impossible de compléter le brouillon."
  exit 1
fi

if [ "${#ajouter[@]}" -gt 0 ]; then
  if [ "$existe" = 1 ]; then
    echo "Envoi des fichiers manquants dans le brouillon ${TAG}."
    gh release upload "$TAG" "${ajouter[@]}" --clobber
  else
    CIBLE=()
    if [ -n "$SHA" ]; then CIBLE=(--target "$SHA"); fi
    echo "Création du brouillon ${TAG} avec ses fichiers."
    gh release create "$TAG" "${ajouter[@]}" --draft --title "Omni Gaming ${VER}" --notes "Omni Gaming ${VER}" ${CIBLE[@]+"${CIBLE[@]}"}
  fi
fi

# Vérification : tout doit y être maintenant.
fin="$(gh release view "$TAG" --json assets --jq '.assets[].name')"
echo "Fichiers du brouillon ${TAG} :"
printf '%s\n' "$fin" | sed 's/^/  /'
for n in "${NOMS[@]}"; do
  if ! grep -qxF "$n" <<< "$fin"; then
    echo "ERREUR : $n n'est toujours pas dans le brouillon."
    exit 1
  fi
done
echo "Brouillon ${TAG} complet."
