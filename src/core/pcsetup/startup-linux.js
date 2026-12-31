'use strict';
// 2.1.1 (demandé) : la connexion automatique et le menu de démarrage, avec le mot de passe demandé par le système.
// CachyOS (et la connexion seule sur Bazzite) : les scripts repris de l'outil modifient le fichier du système et gardent une copie à côté.
// GLF OS et NixOS : des lignes dans /etc/nixos/omni.nix, actives au prochain démarrage ; « Remettre comme avant » retire ces lignes.
// Le nom du compte ne sert qu'à la commande : il n'est ni affiché, ni gardé dans le carnet d'Omni, ni écrit dans le journal.
const DK = require('./disks-linux');

const { fill, sq, scriptText } = DK;
const IDS = ['startautologin', 'startmenu'];
const NIXOS = (distro) => distro === 'glf' || distro === 'nixos';
const SHOWN = (distro) => NIXOS(distro) || distro === 'cachyos' || distro === 'bazzite';

const LOADERS = ['limine', 'grub', 'sdboot'];
const FILES = {
  limine: ['/boot/limine.conf', '/efi/limine.conf', '/boot/EFI/limine/limine.conf', '/boot/limine/limine.conf'],
  grub: ['/etc/default/grub'], sdboot: ['/boot/loader/loader.conf', '/efi/loader/loader.conf']
};
const safeNumber = (v) => /^[0-9]{1,4}$/.test(v);
const safeWord = (v) => /^[a-z]{1,16}$/.test(v);
const safeAccount = (v) => /^[a-z_][a-z0-9_-]{0,31}$/.test(v);

const WARN_MENU = 'Le démarrage devient plus rapide, mais tu ne vois plus le menu qui sert à réparer le système (ancienne version du noyau, instantané). Pour le rouvrir : Limine, appuie plusieurs fois sur une touche dès l\'allumage ; GRUB, sur Échap ; systemd-boot, sur la barre Espace. Garde sous la main une clé USB d\'installation.';
const WARN_MENU_NIX = 'Le démarrage devient plus rapide, mais tu ne vois plus le menu qui permet de revenir à une ancienne version du système. Pour le rouvrir : appuie plusieurs fois sur la barre Espace juste après l\'allumage. Garde sous la main une clé USB d\'installation.';
const WARN_AUTO_GNOME = 'Quiconque allume ton PC ouvre ta session et voit tes fichiers. Le trousseau de GNOME (mots de passe enregistrés : Wi-Fi, e-mail, navigateurs) ne s\'ouvre plus tout seul : son mot de passe sera demandé. À éviter sur un portable que tu emportes.';
const WARN_AUTO_KDE = 'Quiconque allume ton PC ouvre ta session et voit tes fichiers. Le portefeuille KDE (mots de passe enregistrés) ne s\'ouvre plus tout seul : son mot de passe sera demandé. À éviter sur un portable que tu emportes.';
const UNREAD = 'inconnu sans le mot de passe administrateur';
const NOT_HERE = 'Pas encore pris en charge sur cette distribution.';
const OTHER_FILE = 'Un autre fichier du système active aussi la connexion automatique : elle reste active. Omni ne touche pas à ce qu\'il n\'a pas écrit.';

// La sortie de startup-read.sh.
function analyzeRead(text) {
  const out = { loaders: [], dm: 'inconnu', autologin: null, other: false, account: '', gdm: null };
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().split(/\s+/);
    if (m[0] === 'CHARGEUR' && m.length === 4 && LOADERS.includes(m[1]) && FILES[m[1]].includes(m[2])) out.loaders.push({ loader: m[1], file: m[2], value: m[3] });
    else if (m[0] === 'DM' && m.length === 2 && safeWord(m[1])) out.dm = m[1];
    else if (m[0] === 'AUTOLOGIN' && m.length === 4 && /^(sddm|plasmalogin)$/.test(m[1]) && /^(true|false|-)$/.test(m[3])) out.autologin = { dm: m[1], relogin: m[3] === 'true' };
    else if (/^AUTRE (sddm|plasmalogin)$/.test(line.trim())) out.other = true;
    else if (m[0] === 'UTILISATEUR' && m.length === 2 && safeAccount(m[1])) out.account = m[1];
    else if (m[0] === 'GDM' && m.length === 3 && /^(absent|\?|true|false)$/.test(m[1]) && (m[2] === 'absent' || m[2] === '?' || safeAccount(m[2]))) out.gdm = { enable: m[1], user: m[2] };
  }
  return out;
}

// « limine:5:absent » → le menu ; autre chose : null.
function menuOf(t) {
  const m = String(t || '').split(':');
  if (m.length !== 3) return null;
  const [loader, delay, second] = m;
  if (!LOADERS.includes(loader) || !(safeNumber(delay) || delay === 'absent') || !(safeWord(second) || second === 'absent')) return null;
  if (loader === 'sdboot' && second !== 'absent') return null;
  if (loader === 'limine' && !['yes', 'no', 'absent'].includes(second)) return null;
  if (loader === 'grub' && !['menu', 'countdown', 'hidden', 'absent'].includes(second)) return null;
  return { loader, delay, second };
}
const menuHidden = (m) => (m.loader === 'limine' ? m.delay === '0' || m.second === 'yes' : m.loader === 'grub' ? m.second === 'hidden' : m.delay === '0');

// GDM : « on » pour ce compte, « off » (mot de passe demandé), « other » (un autre compte ou des lignes inhabituelles : on n'y touche pas).
function gdmState(enable, user, account) {
  if (enable === '?' || user === '?') return 'other';
  if (enable === 'true') return account && user === account ? 'on' : 'other';
  return 'off';
}

// Ce que les lignes d'Omni demandent dans /etc/nixos/omni.nix.
function nixState(text) {
  const lines = String(text || '').split(/\r?\n/);
  const auto = lines.find(l => /# Omni connexion$/.test(l) && /autoLogin\.enable/.test(l));
  const menu = lines.find(l => /# Omni menu$/.test(l) && /boot\.loader\.timeout/.test(l));
  const delay = menu && /mkForce ([0-9]+)/.exec(menu);
  return { auto: auto ? (/mkForce true/.test(auto) ? 'on' : 'off') : '', menu: delay ? (delay[1] === '0' ? 'hide' : 'show') : '' };
}

const AUTO_LABEL = { on: 'Activée au démarrage', relogin: 'Activée, aussi après une déconnexion', off: 'Désactivée' };
const AUTO_CHOICES = [['off', 'Je tape mon mot de passe (normal)'], ['on', 'Ouvrir ma session toute seule'], ['relogin', 'Aussi après une déconnexion']];
const MENU_LABEL = { hide: 'Caché (démarrage plus rapide)', show: 'Affiché' };
const MENU_CHOICES = [['hide', 'Caché : démarre tout de suite'], ['show', 'Affiché quelques secondes']];

// o : { distro, desktop, read (analyzeRead), omni (texte de omni.nix), record (carnet : réglages changés) } → les lignes de la page.
function items(o) {
  if (!o.desktop || !SHOWN(o.distro)) return [];
  const read = o.read || analyzeRead('');
  const nix = NIXOS(o.distro) ? nixState(o.omni) : { auto: '', menu: '' };
  const row = (id, name, desc, codes, current, label, extra) => Object.assign({
    id, group: 'startup', kind: 'admin', name, desc, now: current, note: '', admin: true, danger: false, noUndo: false,
    choices: codes.map(([code, l]) => ({ code, label: l })), choice: current || codes.find(c => c[0] === 'off' || c[0] === 'show')[0], current: label,
    changed: !!(o.record && o.record[id]) || (id === 'startautologin' ? !!nix.auto : !!nix.menu), unavailable: '', warn: '', risky: id === 'startautologin' ? ['on', 'relogin'] : ['hide']
  }, extra || {});
  const none = (id, name, desc, why) => row(id, name, desc, id === 'startautologin' ? AUTO_CHOICES.slice(0, 2) : MENU_CHOICES, '', '', { unavailable: why, choices: [] });
  const AUTO = ['startautologin', 'Connexion automatique', 'Ouvre ta session sans taper le mot de passe au démarrage.'];
  const MENU = ['startmenu', 'Menu de démarrage', 'Le menu qui s\'affiche avant le système : le cacher fait démarrer le PC plus vite.'];
  const warnAuto = o.desktop === 'gnome' ? WARN_AUTO_GNOME : WARN_AUTO_KDE;
  let auto, menu;

  if (NIXOS(o.distro)) {
    const system = o.desktop === 'gnome' ? (read.gdm && read.gdm.enable === 'true' ? 'on' : 'off') : (read.other || read.autologin ? 'on' : 'off');
    const now = nix.auto || system;
    auto = row(...AUTO, AUTO_CHOICES.slice(0, 2), now, AUTO_LABEL[now], { warn: warnAuto, note: 'Pris en compte au prochain démarrage. La mise à jour du système est préparée : cela peut prendre plusieurs minutes.' });
    const sd = read.loaders.length === 1 ? menuOf(read.loaders[0].loader + ':' + read.loaders[0].value) : null;
    const shown = nix.menu || (sd ? (menuHidden(sd) ? 'hide' : 'show') : '');
    menu = row(...MENU, MENU_CHOICES, shown, shown ? MENU_LABEL[shown] : UNREAD, { warn: WARN_MENU_NIX, note: 'Pris en compte au prochain démarrage. La mise à jour du système est préparée : cela peut prendre plusieurs minutes.' });
    return [auto, menu];
  }

  if (read.dm === 'gdm') {
    const s = read.gdm ? gdmState(read.gdm.enable, read.gdm.user, read.account) : '';
    if (!s) auto = none(...AUTO, 'Le réglage de la connexion n\'a pas pu être lu : Omni ne propose rien.');
    else if (s === 'other') auto = none(...AUTO, 'La connexion automatique est réglée pour un autre compte, ou d\'une façon inhabituelle : Omni n\'y touche pas.');
    else auto = row(...AUTO, AUTO_CHOICES.slice(0, 2), s, AUTO_LABEL[s], { warn: warnAuto });
  } else if (read.dm === 'sddm' || read.dm === 'plasmalogin') {
    const s = read.autologin ? (read.autologin.relogin ? 'relogin' : 'on') : 'off';
    const label = !read.autologin && read.other ? 'Activée par un autre fichier du système (Omni n\'y touche pas)' : AUTO_LABEL[s];
    auto = row(...AUTO, AUTO_CHOICES, s, label, { warn: warnAuto, now: !read.autologin && read.other ? '' : s });
  } else auto = none(...AUTO, 'L\'écran de connexion de ce système n\'est pas reconnu : Omni n\'y touche pas.');

  if (o.distro !== 'cachyos') menu = none(...MENU, NOT_HERE);
  else if (read.loaders.length > 1) menu = none(...MENU, 'Plusieurs menus de démarrage trouvés : Omni ne sait pas lequel est utilisé, il n\'y touche pas.');
  else {
    const m = read.loaders.length ? menuOf(read.loaders[0].loader + ':' + read.loaders[0].value) : null;
    const code = m ? (menuHidden(m) ? 'hide' : 'show') : '';
    menu = row(...MENU, MENU_CHOICES, code, code ? MENU_LABEL[code] : UNREAD, { warn: WARN_MENU });
  }
  return [auto, menu];
}

// Les messages des scripts repris de l'outil (menu et GDM) : le code de sortie dit ce qui s'est passé.
const MENU_CODES = {
  61: 'Aucun menu de démarrage connu (Limine, GRUB ou systemd-boot) : rien n\'a été changé.',
  62: 'Plusieurs menus de démarrage trouvés : Omni ne sait pas lequel est utilisé, il n\'y touche pas.',
  63: 'Le fichier est illisible ou protégé : rien n\'a été changé.',
  64: 'Le fichier a été remis comme avant : la relecture n\'a pas donné le résultat prévu.',
  65: 'GRUB n\'a pas pu refaire son menu : le réglage d\'avant a été remis.',
  67: 'Le menu de démarrage n\'est plus le même qu\'au moment du changement : rien n\'a été remis.',
  68: 'Le réglage actuel est inhabituel : Omni n\'y touche pas.'
};
const GDM_CODES = { 63: MENU_CODES[63], 64: MENU_CODES[64], 67: 'Une valeur a été refusée par prudence : rien n\'a été changé.', 68: MENU_CODES[68] };
const SDDM_CODES = { 66: 'La session Plasma est introuvable : la connexion automatique n\'a pas été activée.', 67: 'Le fichier n\'a pas pu être écrit : rien n\'a été changé.' };
const before = (text) => { const l = /^AVANT (\S+)/m.exec(String(text || '')); return l ? l[1] : ''; };

// Une demande → { script, codes, keep(sortie) } ; { same: true } si c'est déjà le cas ; { error } sinon.
// Après le changement, relire : l'état obtenu est-il celui demandé ? (« null » : pas lisible sans mot de passe.)
function check(id, choice, read, old) {
  if (id === 'startmenu') {
    const m = read.loaders.length === 1 ? menuOf(read.loaders[0].loader + ':' + read.loaders[0].value) : null;
    if (!m) return null;
    const was = choice === 'restore' ? menuOf(old && old[0]) : null;
    return menuHidden(m) === (was ? menuHidden(was) : choice === 'hide');
  }
  const target = choice === 'restore' ? String((old && old[0]) || '') : choice;
  if (read.dm === 'gdm') {
    if (!read.gdm) return null;
    const now = gdmState(read.gdm.enable, read.gdm.user, read.account);
    const want = /^gdm:/.test(target) ? (target.startsWith('gdm:true:') ? 'on' : 'off') : target;
    return now === want;
  }
  const now = read.autologin ? (read.autologin.relogin ? 'relogin' : 'on') : 'off';
  return now === target;
}

// « choice » : un code de la page, ou « restore » ; « old » : la valeur d'avant gardée dans le carnet.
function plan(id, choice, o, old) {
  if (!IDS.includes(id) || !SHOWN(o.distro)) return { error: NOT_HERE };
  const read = o.read || analyzeRead('');
  const restore = choice === 'restore';
  if (NIXOS(o.distro)) {
    const kind = id === 'startautologin' ? 'auto' : 'menu';
    if (!restore && !(kind === 'auto' ? ['on', 'off'] : ['hide', 'show']).includes(choice)) return { error: 'Ce choix n\'existe pas pour ce réglage.' };
    const values = Object.assign({ KIND: sq(kind), CHOICE: sq(restore ? 'restore' : choice), GNOME: o.desktop === 'gnome' ? '1' : '0' },
      DK.nixValues(Object.assign({ flake: o.distro === 'glf' ? 'GLF-OS' : '' }, o)));
    return { nixos: true, script: fill(scriptText('startup-nixos.sh'), values), codes: DK.CODES, keep: () => ['nixos'] };
  }
  if (id === 'startmenu') {
    if (o.distro !== 'cachyos') return { error: NOT_HERE };
    let action, want = '-', val = '-', style = '-';
    if (restore) {
      const m = menuOf(old && old[0]);
      if (!m) return { error: 'Il n\'y a rien à remettre.' };
      action = 'remettre'; want = m.loader; val = m.delay; style = m.second;
    } else if (choice === 'hide') action = 'cacher';
    else if (choice === 'show') action = 'afficher';
    else return { error: 'Ce choix n\'existe pas pour ce réglage.' };
    const script = fill(scriptText('startup-menu.sh'), { ROOT: sq(o.root || ''), ACTION: sq(action), WANT: sq(want), VAL: sq(val), STYLE: sq(style), REGEN: sq(o.root ? 'non' : 'oui') });
    return { script, codes: MENU_CODES, keep: (out) => (menuOf(before(out)) ? [before(out)] : null) };
  }
  if (read.dm === 'gdm') {
    const s = read.gdm ? gdmState(read.gdm.enable, read.gdm.user, read.account) : '';
    if (!s || s === 'other') return { error: 'La connexion automatique est réglée pour un autre compte, ou d\'une façon inhabituelle : Omni n\'y touche pas.' };
    let e, u;
    if (restore) {
      const m = /^gdm:(absent|true|false):(absent|moi)$/.exec(String(old && old[0]));
      if (!m) return { error: 'Il n\'y a rien à remettre.' };
      e = m[1]; u = m[2] === 'moi' ? read.account : 'absent';
      if (!u) return { error: 'Le compte en cours n\'a pas pu être lu : rien n\'a été fait.' };
    } else if (choice === 'on') {
      if (s === 'on') return { same: true };
      if (!read.account || read.account === 'absent' || read.account === 'garder') return { error: 'Le compte en cours n\'a pas pu être lu : rien n\'a été fait.' };
      e = 'true'; u = read.account;
    } else if (choice === 'off') {
      if (s === 'off') return { same: true };
      e = 'false'; u = 'garder';
    } else return { error: 'Ce choix n\'existe pas pour ce réglage.' };
    const script = fill(scriptText('startup-gdm.sh'), { ROOT: sq(o.root || ''), E: sq(e), U: sq(u) });
    const keep = (out) => {
      const m = /^gdm:(absent|true|false):([a-z0-9_-]+)$/.exec(before(out));
      return m ? ['gdm:' + m[1] + ':' + (m[2] === 'absent' ? 'absent' : 'moi')] : null;
    };
    return { script, codes: GDM_CODES, keep };
  }
  if (read.dm !== 'sddm' && read.dm !== 'plasmalogin') return { error: 'L\'écran de connexion de ce système n\'est pas reconnu : Omni n\'y touche pas.' };
  const was = read.autologin ? (read.autologin.relogin ? 'relogin' : 'on') : 'off';
  if (choice === 'off' && !read.autologin && read.other) return { error: OTHER_FILE };
  let target = choice;
  if (restore) {
    target = String((old && old[0]) || '');
    if (!['on', 'relogin', 'off'].includes(target)) return { error: 'Il n\'y a rien à remettre.' };
  }
  if (!['on', 'relogin', 'off'].includes(target)) return { error: 'Ce choix n\'existe pas pour ce réglage.' };
  if (!restore && target === was) return { same: true };
  const action = target === 'off' ? 'desactiver' : 'activer';
  if (action === 'activer' && !read.account) return { error: 'Le compte en cours n\'a pas pu être lu : rien n\'a été fait.' };
  const script = fill(scriptText('startup-autologin.sh'), {
    ROOT: sq(o.root || ''), ACTION: sq(action), DM: sq(read.dm), ACCOUNT: sq(action === 'activer' ? read.account : '-'),
    RELOGIN: sq(action === 'activer' ? String(target === 'relogin') : '-')
  });
  return { script, codes: SDDM_CODES, keep: () => [was], extra: target === 'off' && read.other ? OTHER_FILE : '' };
}

module.exports = { IDS, NIXOS, analyzeRead, menuOf, menuHidden, gdmState, nixState, items, check, plan };
