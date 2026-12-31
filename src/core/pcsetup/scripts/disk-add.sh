# Omni : ajouter un disque de données (montage permanent dans /etc/fstab). Lancé par pkexec ; les valeurs sont posées et contrôlées par Omni.
set -u
DEV=@DEV@
KEY=@KEY@
KEYVAL=@KEYVAL@
NAME=@NAME@
DIR=@DIR@
FS=@FS@
OPT=@OPT@
FSTAB=@FSTAB@
U=@U@
G=@G@
FORMAT=@FORMAT@
TAKE=@TAKE@
UNMOUNT=@UNMOUNT@
LINUXFS=@LINUXFS@
CREE=0
SAUV=
saut() { echo "OMNI:$1"; exit "$1"; }
restaurer() {
  if [ -n "$SAUV" ]; then cp -p "$SAUV" "$FSTAB"; fi
  if [ "$CREE" = 1 ]; then rmdir "$DIR" 2>/dev/null; fi
}
[ "$(LC_ALL=C stat -L -c %F -- "$DEV" 2>/dev/null)" = "block special file" ] || saut 40
[ "$(blkid -s "$KEY" -o value "$DEV" 2>/dev/null | tr 'A-F' 'a-f')" = "$KEYVAL" ] || saut 41
for M in $(findmnt -rn -S "$DEV" -o TARGET 2>/dev/null); do
  case "$M" in
    /|/boot|/boot/*|/efi|/efi/*|/home|/usr|/usr/*|/var|/var/*|/opt|/opt/*|/nix|/nix/*|/etc|/srv) saut 42 ;;
  esac
done
if [ -e "$DIR" ] && [ ! -d "$DIR" ]; then saut 43; fi
if [ -d "$DIR" ] && ! mountpoint -q "$DIR" && [ -n "$(ls -A "$DIR" 2>/dev/null)" ]; then saut 43; fi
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
if grep -Eq "^[[:space:]]*UUID=[\"']?$UUID" "$FSTAB"; then saut 48; fi
if [ ! -d "$DIR" ]; then CREE=1; fi
mkdir -p "$DIR" || saut 43
SAUV="$FSTAB.omni-$(date +%Y%m%d-%H%M%S).bak"
cp -p "$FSTAB" "$SAUV" || { SAUV=; saut 49; }
E0=$(LC_ALL=C findmnt --verify --tab-file "$FSTAB" 2>&1 | grep -c '\[E\]')
[ -z "$(tail -c1 "$FSTAB")" ] || printf '\n' >> "$FSTAB"
printf '%s\n%s\n' "# Omni : $NAME (ajouté le $(date +%Y-%m-%d))" "UUID=$UUID $DIR $FS $OPT 0 0" >> "$FSTAB" || { restaurer; saut 50; }
E1=$(LC_ALL=C findmnt --verify --tab-file "$FSTAB" 2>&1 | grep -c '\[E\]')
if [ "$E1" -gt "$E0" ]; then restaurer; saut 51; fi
systemctl daemon-reload 2>/dev/null
if ! mount "$DIR"; then restaurer; systemctl daemon-reload 2>/dev/null; saut 52; fi
if [ "$LINUXFS" = 1 ]; then
  { chown "$U:$G" "$DIR" && chmod u+rwx "$DIR"; } || saut 53
  if command -v setfacl >/dev/null 2>&1; then setfacl -d -m "u:$U:rwx" "$DIR" 2>/dev/null; fi
  if [ "$TAKE" = 1 ]; then chown -R "$U:$G" "$DIR" 2>/dev/null; chmod -R u+rwX "$DIR" 2>/dev/null; fi
fi
echo "OMNI:OK"
