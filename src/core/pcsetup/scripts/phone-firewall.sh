# Omni : laisser passer le téléphone à chaque démarrage, sous NixOS (GLF OS). Une ligne dans /etc/nixos/omni.nix, pour le seul port de la synchro.
set -u
ETC=@ETC@
SAVES=@SAVES@
FLAKE=@FLAKE@
KEEP=@KEEP@
PORT=@PORT@
NOW=@NOW@
@NIXLIB@
for N in "$PORT" "$NOW"; do case "$N" in ''|*[!0-9]*) saut 61 ;; esac; done
if [ "$KEEP" = 1 ]; then
  L="  networking.firewall.allowedTCPPorts = [ $PORT ]; # Omni telephone"
else
  [ -f "$OMNI" ] && grep -q -- '# Omni telephone$' "$OMNI" || { echo "OMNI:OK"; exit 0; }
  L=
fi
nix_check
nix_write '# Omni telephone$' "$L"
if ! nix_rebuild; then restaurer; saut 62; fi
# Tout de suite aussi, sans attendre le redémarrage.
if [ "$KEEP" = 1 ]; then nixos-firewall-tool open tcp "$NOW" >/dev/null 2>&1; fi
echo "OMNI:OK"
