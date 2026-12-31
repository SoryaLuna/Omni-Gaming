# Omni : changer le menu de démarrage (CachyOS et autres). Lancé par pkexec ; une copie du fichier est gardée à côté.
R=@ROOT@; ACTION=@ACTION@; WANT=@WANT@; VAL=@VAL@; STYLE=@STYLE@; REGEN=@REGEN@
LC_ALL=C; export LC_ALL
lire() {
  l=$(grep -m1 -E "$2" "$1" 2>/dev/null)
  [ -n "$l" ] || { echo absent; return; }
  v=$(printf '%s\n' "$l" | sed -E "$3")
  case "$v" in ''|*[!0-9a-z]*) echo '?' ;; *) echo "$v" ;; esac
}

N=0; LISTE=''
cand() { if [ -e "$R$2" ]; then N=$((N+1)); LISTE="$LISTE $2"; C_CH="$1"; C_F="$2"; fi; }
for f in /boot/limine.conf /efi/limine.conf /boot/EFI/limine/limine.conf /boot/limine/limine.conf; do cand limine "$f"; done
if [ -e "$R/boot/grub/grub.cfg" ]; then cand grub /etc/default/grub; fi
for f in /boot/loader/loader.conf /efi/loader/loader.conf; do cand sdboot "$f"; done
[ "$N" -ge 1 ] || { echo "Aucun menu de démarrage connu."; exit 61; }
[ "$N" -eq 1 ] || { echo "Plusieurs menus :$LISTE"; exit 62; }
CHARGEUR=$C_CH; FICHIER=$C_F
[ "$WANT" = - ] || [ "$WANT" = "$CHARGEUR" ] || { echo "Le chargeur est $CHARGEUR et non $WANT."; exit 67; }
echo "CHARGEUR $CHARGEUR $FICHIER"
F="$R$FICHIER"
[ -r "$F" ] && [ -w "$F" ] || { echo "Fichier illisible ou protégé : $FICHIER"; exit 63; }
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

V1=$(lire "$F" "$RE1" "$SED1")
if [ -n "$RE2" ]; then V2=$(lire "$F" "$RE2" "$SED2"); else V2=absent; fi
case "$V1" in absent|[0-9]|[0-9][0-9]|[0-9][0-9][0-9]|[0-9][0-9][0-9][0-9]) ;; *) echo "Le réglage actuel de $FICHIER est inhabituel."; exit 68 ;; esac
case "$V2" in absent|yes|no|menu|countdown|hidden) ;; *) echo "Le réglage actuel de $FICHIER est inhabituel."; exit 68 ;; esac
echo "AVANT $CHARGEUR:$V1:$V2"
case "$ACTION" in
  cacher) case "$CHARGEUR" in limine) N1=1; N2=yes ;; sdboot) N1=0; N2=absent ;; grub) N1=1; N2=hidden ;; esac ;;
  afficher) case "$CHARGEUR" in limine) N1=5; N2=absent ;; sdboot) N1=5; N2=absent ;; grub) N1=5; N2=menu ;; esac ;;
  remettre) N1=$VAL; N2=$STYLE ;;
  *) exit 63 ;;
esac
case "$N1" in absent|[0-9]|[0-9][0-9]|[0-9][0-9][0-9]|[0-9][0-9][0-9][0-9]) ;; *) exit 63 ;; esac
case "$N2" in absent|yes|no|menu|countdown|hidden) ;; *) exit 63 ;; esac
[ -n "$RE2" ] || [ "$N2" = absent ] || exit 63
SAUVE="$F.omni-$(date +%Y%m%d-%H%M%S).bak"
cp -p "$F" "$SAUVE" || { echo "Copie impossible."; exit 63; }
T="$F.omni-tmp.$$"
rm_tmp() { rm -f "$T" 2>/dev/null; true; }
retablir() { cat "$SAUVE" > "$F"; rm_tmp; }
pose() { # fichier regex ligne place valeur (« absent » : la ligne est retirée)
  if [ "$5" = absent ]; then
    grep -vE "$2" "$1" > "$T"; [ $? -le 1 ]
  elif grep -qE "$2" "$1"; then
    awk -v re="$2" -v l="$3" '$0 ~ re { if (!d) { print l; d=1 }; next } { print }' "$1" > "$T"
  elif [ "$4" = debut ]; then
    { printf '%s\n' "$3"; cat "$1"; } > "$T"
  else
    { cat "$1"; [ -n "$(tail -c1 "$1")" ] && echo; printf '%s\n' "$3"; } > "$T"
  fi
}
pose "$F" "$RE1" "$PRE1$N1" "$PLACE1" "$N1" && cat "$T" > "$F" || { retablir; echo "Écriture impossible."; exit 64; }
if [ -n "$RE2" ]; then
  pose "$F" "$RE2" "$PRE2$N2" "$PLACE2" "$N2" && cat "$T" > "$F" || { retablir; echo "Écriture impossible."; exit 64; }
fi
rm_tmp
A1=$(lire "$F" "$RE1" "$SED1")
if [ -n "$RE2" ]; then A2=$(lire "$F" "$RE2" "$SED2"); else A2=absent; fi
if [ "$A1" != "$N1" ] || [ "$A2" != "$N2" ]; then retablir; echo "Relu : $A1:$A2 au lieu de $N1:$N2."; exit 64; fi
if [ "$CHARGEUR" = grub ] && [ "$REGEN" = oui ]; then
  grub-mkconfig -o "$R/boot/grub/grub.cfg" >/dev/null 2>&1 || { retablir; echo "grub-mkconfig a échoué."; exit 65; }
fi
echo "OK"
exit 0
