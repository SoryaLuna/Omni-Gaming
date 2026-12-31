'use strict';
// Omni 1.4.15 (demandé) : sous Linux, avec certaines cartes Wi-Fi, le téléphone et le PC
// ouvrent une liaison Wi-Fi directe (« TDLS ») qui reste à moitié montée : le PC ne peut plus répondre au téléphone (la première
// synchro passe, les suivantes non). Ce module repère la liaison et propose de la couper. Le mot de passe est demandé par le système (pkexec) : il ne passe
// jamais par Omni. Les scripts sont fixes ; les seuls éléments ajoutés sont des noms d'interfaces vérifiés.
const path = require('path').posix;
const { cleanEnv } = require('./linuxapps');
const { createAsRoot, NIX_PATH } = require('./asroot');

const DISPATCH = '/etc/NetworkManager/dispatcher.d/90-omni-tdls';
const IFACE = /^[A-Za-z0-9_.-]{1,15}$/;

// Lancé par NetworkManager à chaque connexion : le réglage revient après un redémarrage.
const SCRIPT = [
  '#!/bin/sh',
  '# Ajoute par Omni : coupe la liaison Wi-Fi directe (TDLS), qui peut empecher ce PC de repondre au telephone.',
  '# Pour annuler : Omni, fenetre du QR code, « Annuler la reparation » ; ou supprime ce fichier.',
  '[ "$2" = "up" ] || exit 0',
  '[ -e "/sys/class/net/$1/phy80211" ] || exit 0',
  'command -v wpa_cli >/dev/null 2>&1 || exit 0',
  'wpa_cli -i "$1" set tdls_disabled 1 >/dev/null 2>&1',
  'exit 0',
  ''
].join('\n').replace(/[«»]/g, '"');

// $1 : le contenu ci-dessus ; $2 : où l'écrire (vide : ne rien écrire) ; ensuite les interfaces Wi-Fi.
// Couper puis rallumer le Wi-Fi efface la liaison déjà ouverte. 3 : le système ne permet pas de la couper ; 4 : écriture impossible.
const APPLY = [
  NIX_PATH,
  'body="$1"; script="$2"; shift 2',
  'if [ -n "$script" ] && [ -d "${script%/*}" ]; then printf "%s" "$body" > "$script" || exit 4; chmod 755 "$script" || exit 4; fi',
  'nmcli radio wifi off; sleep 1; nmcli radio wifi on',
  'n=0',
  'while [ "$n" -lt 30 ]; do up=0; for f in "$@"; do wpa_cli -i "$f" status 2>/dev/null | grep -q "^wpa_state=COMPLETED" && up=1; done; [ "$up" = 1 ] && break; n=$((n+1)); sleep 1; done',
  'ok=0; for f in "$@"; do wpa_cli -i "$f" set tdls_disabled 1 2>/dev/null | grep -qx OK && ok=1; done',
  '[ "$ok" = 1 ] && exit 0',
  '[ -n "$script" ] && rm -f "$script"',
  'exit 3'
].join('\n');

const UNDO = [
  NIX_PATH,
  'script="$1"; shift',
  'rm -f "$script" || exit 4',
  'for f in "$@"; do wpa_cli -i "$f" set tdls_disabled 0 >/dev/null 2>&1; done',
  'exit 0'
].join('\n');

// o : { exec(fichier, args, opts) → { code, stdout, stderr }, exists(p), readdir(d), env, dirs (dossiers des programmes), home, log, script (tests) }
function createWifiTdls(o) {
  const env = o.env || {};
  const log = o.log || (() => {});
  const dispatch = o.dispatch || DISPATCH;
  const root = createAsRoot(o);
  const bin = root.bin;
  async function interfaces() {
    let names = [];
    try { names = await o.readdir('/sys/class/net'); } catch (e) { return []; }
    const out = [];
    for (const n of names.map(x => String((x && x.name) || x))) if (IFACE.test(n) && await o.exists('/sys/class/net/' + n + '/phy80211')) out.push(n);
    return out;
  }
  // Une liaison directe est-elle ouverte en ce moment ? (« iw » répond sans mot de passe)
  async function directLink(list) {
    const iw = await bin('iw');
    if (!iw) return false;
    for (const n of list) {
      const r = await o.exec(iw, ['dev', n, 'station', 'dump'], { env: cleanEnv(env), timeout: 5000 });
      if (r && r.code === 0 && /TDLS peer:\s*yes/.test(String(r.stdout))) return true;
    }
    return false;
  }
  // show : Omni peut proposer la réparation ici (Wi-Fi géré par NetworkManager et wpa_supplicant, avec la fenêtre de mot de passe du système).
  async function state() {
    const list = await interfaces();
    if (!list.length) return { ok: true, show: false, peer: false, repaired: false };
    const [pkexec, nmcli, wpa] = [await bin('pkexec'), await bin('nmcli'), await bin('wpa_cli')];
    const show = !!(pkexec && nmcli && wpa) && await o.exists('/run/wpa_supplicant');
    return { ok: true, show, peer: await directLink(list), repaired: await o.exists(dispatch) };
  }
  const asRoot = (script, args) => root.run(script, 'omni-wifi', args);
  const failed = r => {
    let detail = String((r && (r.stderr || r.stdout)) || '').trim().split(/\r?\n/).slice(-2).join(' | ');
    if (o.home) detail = detail.split(o.home).join('~');
    log('Téléphone : réparation Wi-Fi impossible (code ' + (r ? r.code : '?') + ') ' + detail.slice(0, 160));
    if (r && r.code === 126) return { ok: false, message: 'Réparation annulée : le mot de passe n\'a pas été donné.' };
    if (r && r.code === 127) return { ok: false, message: 'La fenêtre de mot de passe du système ne s\'est pas ouverte ou a refusé.' };
    if (r && r.code === 3) return { ok: false, message: 'Ce système ne permet pas à Omni de couper cette liaison.' };
    return { ok: false, message: 'La réparation n\'a pas abouti (détails dans journal.txt).' };
  };
  let busy = false;
  async function apply() {
    const list = await interfaces();
    if (!list.length) return { ok: false, message: 'Ce PC n\'a pas de Wi-Fi à réparer.' };
    if (busy) return { ok: false, message: 'La réparation est déjà en cours.' };
    busy = true;
    try {
      const nixos = await o.exists('/etc/NIXOS');
      const r = await asRoot(APPLY, [SCRIPT, nixos ? '' : dispatch].concat(list));
      if (!r || r.code !== 0) return failed(r);
      log('Téléphone : liaison Wi-Fi directe coupée' + (nixos ? ' jusqu\'à la prochaine reconnexion.' : ' (réglage gardé).'));
      return { ok: true, message: nixos ? 'Réparation faite jusqu\'à la prochaine reconnexion du Wi-Fi.' : 'Réparation faite : tu peux relancer la synchro.' };
    } finally { busy = false; }
  }
  async function undo() {
    const r = await asRoot(UNDO, [dispatch].concat(await interfaces()));
    if (!r || r.code !== 0) return failed(r);
    log('Téléphone : réparation Wi-Fi annulée.');
    return { ok: true, message: 'Réparation annulée.' };
  }
  return { state, apply, undo };
}

module.exports = { createWifiTdls, SCRIPT, APPLY, UNDO, DISPATCH };
