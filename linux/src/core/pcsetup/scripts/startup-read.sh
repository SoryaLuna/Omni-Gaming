# Omni : lire (sans mot de passe) le menu de démarrage, le gestionnaire de connexion et la connexion automatique.
R=@ROOT@
LC_ALL=C; export LC_ALL
lire() {
  l=$(grep -m1 -E "$2" "$1" 2>/dev/null)
  [ -n "$l" ] || { echo absent; return; }
  v=$(printf '%s\n' "$l" | sed -E "$3")
  case "$v" in ''|*[!0-9a-z]*) echo '?' ;; *) echo "$v" ;; esac
}

etat() { # chargeur fichier
  CHARGEUR="$1"
case "$CHARGEUR" in
  limine)
    RE1='^[[:space:]]*timeout[[:space:]]*:'; SED1='s/^[[:space:]]*timeout[[:space:]]*:[[:space:]]*([0-9]+)[[:space:]]*$/\1/'; PRE1='timeout: '; PLACE1=debut
    RE2='^[[:space:]]*quiet[[:space:]]*:'; SED2='s/^[[:space:]]*quiet[[:space:]]*:[[:space:]]*([a-z]+)[[:space:]]*$/\1/'; PRE2='quiet: '; PLACE2=debut ;;
  sdboot)
    RE1='^[[:space:]]*timeout[[:space:]]'; SED1='s/^[[:space:]]*timeout[[:space:]]+([0-9]+)[[:space:]]*$/\1/'; PRE1='timeout '; PLACE1=fin
    RE2=''; SED2=''; PRE2=''; PLACE2='' ;;
  grub)
    RE1='^GRUB_TIMEOUT='; SED1="s/^GRUB_TIMEOUT=['\"]?([0-9]+)['\"]?[[:space:]]*\$/\\1/"; PRE1='GRUB_TIMEOUT='; PLACE1=fin
    RE2='^GRUB_TIMEOUT_STYLE='; SED2="s/^GRUB_TIMEOUT_STYLE=['\"]?([a-z]+)['\"]?[[:space:]]*\$/\\1/"; PRE2='GRUB_TIMEOUT_STYLE='; PLACE2=fin ;;
esac

  F="$R$2"
  if [ ! -r "$F" ]; then echo "CHARGEUR $1 $2 ?:?"; return; fi
  a=$(lire "$F" "$RE1" "$SED1")
  if [ -n "$RE2" ]; then b=$(lire "$F" "$RE2" "$SED2"); else b=absent; fi
  echo "CHARGEUR $1 $2 $a:$b"
}
for f in /boot/limine.conf /efi/limine.conf /boot/EFI/limine/limine.conf /boot/limine/limine.conf; do
  [ -e "$R$f" ] && etat limine "$f"
done
if [ -e "$R/boot/grub/grub.cfg" ] && [ -e "$R/etc/default/grub" ]; then etat grub /etc/default/grub; fi
for f in /boot/loader/loader.conf /efi/loader/loader.conf; do
  [ -e "$R$f" ] && etat sdboot "$f"
done
DM=inconnu
if [ -n "$R" ]; then DM="${OMNI_TEST_DM:-inconnu}"; else
  N=0
  for u in sddm plasmalogin gdm; do
    if systemctl is-enabled "$u.service" >/dev/null 2>&1; then DM=$u; N=$((N+1)); fi
  done
  [ "$N" -le 1 ] || DM=inconnu
fi
echo "DM $DM"
gdm_val() {
  awk -v k="$2" '
    /^[[:space:]]*\[/ { s = ($0 ~ /^[[:space:]]*\[daemon\][[:space:]]*$/); next }
    s && $0 ~ "^[[:space:]]*" k "[[:space:]]*=" { sub(/^[^=]*=[[:space:]]*/, ""); sub(/[[:space:]]+$/, ""); print tolower($0); f=1; exit }
    END { if (!f) print "absent" }' "$1" 2>/dev/null
}
gdm_lire() {
  v=$(gdm_val "$1" "$2")
  case "$v" in ''|*[!0-9a-z_-]*) echo '?' ;; *) echo "$v" ;; esac
}
gdm_pose() {
  awk -v k="$2" -v v="$3" '
    BEGIN { s=0; vu=0 }
    /^[[:space:]]*\[/ { s = ($0 ~ /^[[:space:]]*\[daemon\][[:space:]]*$/); print; if (s) { vu=1; if (v != "absent") print k "=" v }; next }
    s && $0 ~ "^[[:space:]]*" k "[[:space:]]*=" { next }
    { print }
    END { if (!vu && v != "absent") { print "[daemon]"; print k "=" v } }' "$1"
}

G="$R/etc/gdm/custom.conf"
if [ ! -e "$G" ]; then echo "GDM absent absent"
elif [ ! -r "$G" ]; then echo "GDM ? ?"
else
  e=$(gdm_lire "$G" AutomaticLoginEnable); case "$e" in absent|true|false) ;; *) e='?' ;; esac
  u=$(gdm_lire "$G" AutomaticLogin); case "$u" in absent) ;; ''|[!a-z_]*|*[!a-z0-9_-]*) u='?' ;; esac
  echo "GDM $e $u"
fi
for d in sddm:/etc/sddm.conf.d plasmalogin:/etc/plasmalogin.conf.d; do
  n=${d%%:*}; p=${d#*:}
  f="$R$p/zz-omni-autologin.conf"
  if [ -e "$f" ]; then
    r=$(grep -m1 -E '^Relogin=' "$f" 2>/dev/null | sed 's/^Relogin=//')
    case "$r" in true|false) ;; *) r=- ;; esac
    echo "AUTOLOGIN $n oui $r"
  fi
  for g in "$R$p"/*.conf "$R/etc/${n}.conf"; do
    [ -f "$g" ] || continue
    [ "$g" = "$f" ] && continue
    if grep -qE '^[[:space:]]*User=[^[:space:]]' "$g" 2>/dev/null; then echo "AUTRE $n"; break; fi
  done
done
if [ -n "$R" ]; then U="${OMNI_TEST_ACCOUNT-test}"; else U=$(id -un 2>/dev/null); fi
echo "UTILISATEUR $U"
