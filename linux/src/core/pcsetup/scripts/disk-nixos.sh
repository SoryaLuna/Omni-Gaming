# Omni : ajouter un disque de données sous NixOS (GLF OS). Rien n'est écrit dans /etc/fstab : le disque va dans /etc/nixos/omni.nix.
set -u
DEV=@DEV@
KEY=@KEY@
KEYVAL=@KEYVAL@
NAME=@NAME@
DIR=@DIR@
FS=@FS@
OPTS=@OPTS@
OPTNIX=@OPTNIX@
U=@U@
G=@G@
FORMAT=@FORMAT@
TAKE=@TAKE@
UNMOUNT=@UNMOUNT@
LINUXFS=@LINUXFS@
ETC=@ETC@
SAVES=@SAVES@
FLAKE=@FLAKE@
@NIXLIB@
[ "$(LC_ALL=C stat -L -c %F -- "$DEV" 2>/dev/null)" = "block special file" ] || saut 40
[ "$(blkid -s "$KEY" -o value "$DEV" 2>/dev/null | tr 'A-F' 'a-f')" = "$KEYVAL" ] || saut 41
for M in $(findmnt -rn -S "$DEV" -o TARGET 2>/dev/null); do
  case "$M" in
    /|/boot|/boot/*|/efi|/efi/*|/home|/usr|/usr/*|/var|/var/*|/opt|/opt/*|/nix|/nix/*|/etc|/srv) saut 42 ;;
  esac
done
if [ -e "$DIR" ] && [ ! -d "$DIR" ]; then saut 43; fi
if [ -d "$DIR" ] && ! mountpoint -q "$DIR" && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then saut 43; fi
nix_check
if [ "$UNMOUNT" = 1 ]; then umount -A "$DEV" || saut 44; fi
if findmnt -rn -S "$DEV" >/dev/null 2>&1; then saut 45; fi
if [ "$FORMAT" = 1 ]; then
  wipefs -a "$DEV" >/dev/null 2>&1
  mkfs.ext4 -F -m 0 -L "$NAME" "$DEV" >/dev/null 2>&1 || saut 46
  udevadm settle 2>/dev/null
fi
UUID=$(blkid -s UUID -o value "$DEV" 2>/dev/null)
case "$UUID" in
  ''|*[!0-9A-Fa-f-]*) saut 47 ;;
esac
if [ -f "$OMNI" ] && grep -qF "by-uuid/$UUID\"" "$OMNI"; then saut 48; fi
mkdir -p "$DIR" || saut 43
nix_write 'X-RIEN-X' "  fileSystems.\"$DIR\" = { device = \"/dev/disk/by-uuid/$UUID\"; fsType = \"$FS\"; options = [ $OPTNIX ]; }; # Omni disque"
if ! nix_rebuild; then restaurer; saut 62; fi
if ! mountpoint -q "$DIR"; then
  mount -t "$FS" -o "$OPTS" "/dev/disk/by-uuid/$UUID" "$DIR" || { restaurer; nix_rebuild; saut 52; }
fi
if [ "$LINUXFS" = 1 ]; then
  { chown "$U:$G" "$DIR" && chmod u+rwx "$DIR"; } || saut 53
  if command -v setfacl >/dev/null 2>&1; then setfacl -d -m "u:$U:rwx" "$DIR" 2>/dev/null; fi
  if [ "$TAKE" = 1 ]; then chown -R "$U:$G" "$DIR" 2>/dev/null; chmod -R u+rwX "$DIR" 2>/dev/null; fi
fi
echo "OMNI:OK"
