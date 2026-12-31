# Omni : connexion automatique avec GDM (GNOME). Lancé par pkexec ; une copie du fichier est gardée à côté.
R=@ROOT@; E=@E@; U=@U@
LC_ALL=C; export LC_ALL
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

case "$E" in true|false|absent|garder) ;; *) exit 67 ;; esac
case "$U" in absent|garder) ;; ''|[!a-z_]*|*[!a-z0-9_-]*) exit 67 ;; esac
[ "${#U}" -le 32 ] || exit 67
D="$R/etc/gdm"; F="$D/custom.conf"
mkdir -p "$D" || exit 67
CREE=non
if [ ! -e "$F" ]; then : > "$F" || exit 67; CREE=oui; fi
[ -r "$F" ] && [ -w "$F" ] || { echo "Fichier illisible ou protégé : /etc/gdm/custom.conf"; exit 63; }
A1=$(gdm_lire "$F" AutomaticLoginEnable); A2=$(gdm_lire "$F" AutomaticLogin)
case "$A1" in absent|true|false) ;; *) [ "$CREE" = oui ] && rm -f "$F"; echo "Le réglage actuel de /etc/gdm/custom.conf est inhabituel."; exit 68 ;; esac
case "$A2" in
  absent) ;;
  ''|[!a-z_]*|*[!a-z0-9_-]*) [ "$CREE" = oui ] && rm -f "$F"; echo "Le réglage actuel de /etc/gdm/custom.conf est inhabituel."; exit 68 ;;
esac
echo "AVANT gdm:$A1:$A2"
SAUVE="$F.omni-$(date +%Y%m%d-%H%M%S).bak"
if [ "$CREE" = non ]; then cp -p "$F" "$SAUVE" || { echo "Copie impossible."; exit 63; }; fi
T="$F.omni-tmp.$$"
retablir() { if [ "$CREE" = oui ]; then rm -f "$F"; else cat "$SAUVE" > "$F"; fi; rm -f "$T"; }
poser() { gdm_pose "$F" "$1" "$2" > "$T" && cat "$T" > "$F"; }
case "$E" in true) VE=True ;; false) VE=False ;; *) VE=$E ;; esac
if [ "$E" != garder ]; then poser AutomaticLoginEnable "$VE" || { retablir; echo "Écriture impossible."; exit 64; }; fi
if [ "$U" != garder ]; then poser AutomaticLogin "$U" || { retablir; echo "Écriture impossible."; exit 64; }; fi
rm -f "$T"
B1=$(gdm_lire "$F" AutomaticLoginEnable); B2=$(gdm_lire "$F" AutomaticLogin)
if { [ "$E" != garder ] && [ "$B1" != "$E" ]; } || { [ "$U" != garder ] && [ "$B2" != "$U" ]; }; then retablir; echo "Relu : $B1:$B2 au lieu de $E:$U."; exit 64; fi
echo "OK"
exit 0
