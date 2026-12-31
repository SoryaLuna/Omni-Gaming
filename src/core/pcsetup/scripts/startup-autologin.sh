# Omni : connexion automatique avec SDDM ou Plasma Login Manager. Lancé par pkexec.
R=@ROOT@; ACTION=@ACTION@; DM=@DM@; COMPTE=@ACCOUNT@; RELOGIN=@RELOGIN@
case "$DM" in sddm) D="$R/etc/sddm.conf.d" ;; plasmalogin) D="$R/etc/plasmalogin.conf.d" ;; *) exit 67 ;; esac
F="$D/zz-omni-autologin.conf"
if [ "$ACTION" = desactiver ]; then
  [ -e "$F" ] || { echo "OK"; exit 0; }
  mv -f "$F" "$F.omni-desactive.bak" || exit 67
  [ ! -e "$F" ] || exit 67
  echo "OK"; exit 0
fi
if [ -e "$R/usr/share/wayland-sessions/plasma.desktop" ]; then SESSION=plasma.desktop
elif [ -e "$R/usr/share/xsessions/plasmax11.desktop" ]; then SESSION=plasmax11.desktop
elif [ -e "$R/usr/share/xsessions/plasma.desktop" ]; then SESSION=plasma.desktop
else echo "Session Plasma introuvable."; exit 66; fi
mkdir -p "$D" || exit 67
{
  printf '%s\n' '# Écrit par Omni. Pour désactiver : renomme ou supprime ce fichier.'
  printf '%s\n' '[Autologin]' "User=$COMPTE" "Session=$SESSION"
  [ "$RELOGIN" = - ] || printf 'Relogin=%s\n' "$RELOGIN"
} > "$F" || exit 67
grep -qx "User=$COMPTE" "$F" || { mv -f "$F" "$F.omni-echec.bak"; exit 67; }
echo "OK"
exit 0
