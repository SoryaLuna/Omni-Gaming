# Omni 2.1.2 : creer un compte sur ce PC. Lance par pkexec ; le mot de passe arrive par l'entree standard, jamais dans les arguments.
# $1 = nom de connexion, $2 = nom affiche, $3 = 1 pour un administrateur.
PATH="/run/wrappers/bin:/run/current-system/sw/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export PATH
login="$1"; full="$2"; admin="$3"
case "$login" in ''|[!a-z_]*|*[!a-z0-9_-]*) exit 2 ;; esac
getent passwd "$login" >/dev/null 2>&1 && exit 10
IFS= read -r pass || exit 11
[ -n "$pass" ] || exit 11
if [ -e /etc/NIXOS ]; then shell=/run/current-system/sw/bin/bash; group=users; else shell=/bin/bash; group=''; fi
useradd -m ${group:+-g "$group"} -s "$shell" -c "$full" "$login" || exit 12
if ! printf '%s:%s\n' "$login" "$pass" | chpasswd; then userdel -r "$login" >/dev/null 2>&1; exit 13; fi
if [ "$admin" = 1 ]; then usermod -a -G wheel "$login" || exit 14; fi
exit 0
