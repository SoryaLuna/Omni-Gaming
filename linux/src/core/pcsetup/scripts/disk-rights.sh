# Omni : donner à ton compte les droits sur un disque Linux déjà monté.
set -u
PATH=$PATH:/run/wrappers/bin:/run/current-system/sw/bin   # NixOS
export PATH
DIR=@DIR@
U=@U@
G=@G@
TAKE=@TAKE@
saut() { echo "OMNI:$1"; exit "$1"; }
mountpoint -q "$DIR" || saut 40
case "$DIR" in
  /|/boot|/boot/*|/efi|/efi/*|/home|/usr|/usr/*|/var|/etc|/opt|/nix|/srv) saut 42 ;;
esac
{ chown "$U:$G" "$DIR" && chmod u+rwx "$DIR"; } || saut 53
if command -v setfacl >/dev/null 2>&1; then setfacl -d -m "u:$U:rwx" "$DIR" 2>/dev/null; fi
if [ "$TAKE" = 1 ]; then chown -R "$U:$G" "$DIR" 2>/dev/null; chmod -R u+rwX "$DIR" 2>/dev/null; fi
echo "OMNI:OK"
