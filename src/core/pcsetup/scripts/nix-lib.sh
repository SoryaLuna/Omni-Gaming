# Omni : le fichier /etc/nixos/omni.nix, appelé par configuration.nix. Les deux sont copiés avant ; au moindre échec, ils sont remis.
# Rien n'est activé tout de suite : « nixos-rebuild boot » prépare le prochain démarrage, comme la mise à jour de GLF OS.
PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH
export PATH
CONF="$ETC/configuration.nix"
OMNI="$ETC/omni.nix"
STAMP=$(date +%Y%m%d-%H%M%S)-$$
EDITED=0
HAD=0
saut() { echo "OMNI:$1"; exit "$1"; }
restaurer() {
  [ "$EDITED" = 1 ] || return 0
  cp -p "$SAVES/configuration.nix.$STAMP" "$CONF"
  if [ "$HAD" = 1 ]; then cp -p "$SAVES/omni.nix.$STAMP" "$OMNI"; else rm -f "$OMNI"; fi
}
sans_commentaires() { grep -v '^[[:space:]]*#' "$1"; }
# La configuration doit être reconnue et aucune mise à jour ne doit tourner.
nix_check() {
  [ -f "$CONF" ] || saut 60
  if ! sans_commentaires "$CONF" | grep -qF './omni.nix'; then
    sans_commentaires "$CONF" | grep -qF './hardware-configuration.nix' || saut 61
  fi
  case "$(systemctl is-active glfos-update.service 2>/dev/null)" in active|activating|reloading) saut 63 ;; esac
  if [ -e /run/lock/glf-update.lock ] && command -v flock >/dev/null 2>&1 && ! flock -n /run/lock/glf-update.lock true; then saut 63; fi
}
# $1 : les lignes d'Omni à retirer (motif) ; $2 : les lignes à ajouter (peut être vide).
nix_write() {
  mkdir -p "$SAVES" && chmod 700 "$SAVES" || saut 49
  cp -p "$CONF" "$SAVES/configuration.nix.$STAMP" || saut 49
  if [ -f "$OMNI" ]; then HAD=1; cp -p "$OMNI" "$SAVES/omni.nix.$STAMP" || saut 49; fi
  EDITED=1
  TMP=$(mktemp) || { restaurer; saut 50; }
  {
    echo "# Ajouts d'Omni (disques, démarrage, téléphone). Une ligne par ajout ; pour en retirer un, supprime sa ligne puis mets le système à jour."
    echo "{ lib, ... }:"
    echo "{"
    if [ "$HAD" = 1 ]; then grep -E '# Omni( [a-z]+)?$' "$OMNI" | grep -v -- "$1"; fi
    if [ -n "$2" ]; then printf '%s\n' "$2"; fi
    echo "}"
  } > "$TMP"
  cat "$TMP" > "$OMNI" || { rm -f "$TMP"; restaurer; saut 50; }
  chmod 644 "$OMNI"
  if ! sans_commentaires "$CONF" | grep -qF './omni.nix'; then
    awk '!fait && $0 !~ /^[[:space:]]*#/ && index($0, "./hardware-configuration.nix") {
           p = index($0, "./hardware-configuration.nix"); n = length("./hardware-configuration.nix")
           $0 = substr($0, 1, p + n - 1) " ./omni.nix" substr($0, p + n); fait = 1
         } { print }' "$CONF" > "$TMP" || { rm -f "$TMP"; restaurer; saut 50; }
    cat "$TMP" > "$CONF" || { rm -f "$TMP"; restaurer; saut 50; }
  fi
  rm -f "$TMP"
  if [ -d "$ETC/.git" ] && command -v git >/dev/null 2>&1; then git -C "$ETC" add -N omni.nix >/dev/null 2>&1; fi
}
nix_rebuild() {
  if [ -z "$FLAKE" ] && [ -e "$ETC/flake.nix" ]; then
    H=$(uname -n)
    NAMES=$(sans_commentaires "$ETC/flake.nix" | grep -oE 'nixosConfigurations\."?[A-Za-z0-9_-]+' | sed 's/^nixosConfigurations\.//; s/"//' | sort -u)
    if [ -n "$NAMES" ] && ! printf '%s\n' "$NAMES" | grep -qx -- "$H" && [ "$(printf '%s\n' "$NAMES" | wc -l)" = 1 ]; then FLAKE=$NAMES; fi
  fi
  if [ -n "$FLAKE" ]; then nixos-rebuild boot --flake "$ETC#$FLAKE" >"$SAVES/dernier.log" 2>&1
  else nixos-rebuild boot >"$SAVES/dernier.log" 2>&1; fi
}
