# Omni : ouverture de session automatique et menu de démarrage sous NixOS (GLF OS), dans /etc/nixos/omni.nix.
set -u
ETC=@ETC@
SAVES=@SAVES@
FLAKE=@FLAKE@
KIND=@KIND@
CHOICE=@CHOICE@
GNOME=@GNOME@
@NIXLIB@
case "$KIND" in auto) TAG='# Omni connexion$' ;; menu) TAG='# Omni menu$' ;; *) saut 61 ;; esac
L=
case "$KIND:$CHOICE" in
  auto:on)
    U=$(id -nu "${PKEXEC_UID:-x}" 2>/dev/null)
    case "$U" in ''|root|[!a-z_]*|*[!a-z0-9_-]*) saut 64 ;; esac
    L="  services.displayManager.autoLogin.enable = lib.mkForce true; # Omni connexion
  services.displayManager.autoLogin.user = lib.mkForce \"$U\"; # Omni connexion"
    if [ "$GNOME" = 1 ]; then L="$L
  systemd.services.\"getty@tty1\".enable = lib.mkForce false; # Omni connexion
  systemd.services.\"autovt@tty1\".enable = lib.mkForce false; # Omni connexion"; fi ;;
  auto:off) L='  services.displayManager.autoLogin.enable = lib.mkForce false; # Omni connexion' ;;
  menu:hide) L='  boot.loader.timeout = lib.mkForce 0; # Omni menu' ;;
  menu:show) L='  boot.loader.timeout = lib.mkForce 5; # Omni menu' ;;
  auto:restore|menu:restore) [ -f "$OMNI" ] && grep -q -- "$TAG" "$OMNI" || { echo "OMNI:OK"; exit 0; } ;;
  *) saut 61 ;;
esac
nix_check
nix_write "$TAG" "$L"
if ! nix_rebuild; then restaurer; saut 62; fi
echo "OMNI:OK"
