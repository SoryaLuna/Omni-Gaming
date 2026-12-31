'use strict';
// « Premier démarrage » sous Linux : les disques (2.1.1). Voir les disques, ajouter un disque de données (montage permanent), le formater en ext4
// avant de l'ajouter (mot FORMATER recopié), et donner à ton compte les droits dessus.
// Règles : la page n'envoie que « quelle partition, quelle action, quel nom ». Ici on relit lsblk et fstab au moment d'agir et on fabrique
// soi-même la commande. Une partition du système n'est jamais proposée ni touchée. Un seul mot de passe (pkexec), tapé dans la fenêtre du système.
// Sous NixOS (GLF OS), /etc/fstab est fabriqué par le système : le disque va dans un fichier de configuration à part (scripts/disk-nixos.sh).
const fsn = require('fs');
const path = require('path');

const FS_LINUX = ['ext2', 'ext3', 'ext4', 'btrfs', 'xfs', 'f2fs', 'jfs', 'reiserfs'];
const FS_WINDOWS = { ntfs: 'ntfs3', exfat: 'exfat', vfat: 'vfat' };
const WORD = 'FORMATER';
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/;
const KEY_OK = /^[0-9a-f-]{4,64}$/;
const DEV_OK = /^\/dev\/[A-Za-z0-9/_-]{1,60}$/;
const COLUMNS = 'NAME,KNAME,PATH,TYPE,SIZE,FSTYPE,LABEL,UUID,PARTUUID,PARTTYPE,MOUNTPOINTS,RM,RO,HOTPLUG,MODEL,TRAN';

// Ce que les scripts disent avec « OMNI:<numéro> ».
const CODES = {
  40: 'Le disque n\'est plus là (débranché ?). Actualise la liste.',
  41: 'Ce n\'est plus la même partition. Actualise la liste.',
  42: 'Cette partition sert au système : Omni n\'y touche jamais.',
  43: 'Le dossier du disque existe déjà et n\'est pas vide, ou n\'a pas pu être créé.',
  44: 'Le disque n\'a pas pu être démonté : ferme les fichiers ouverts dessus, puis recommence.',
  45: 'La partition est encore montée ailleurs : Omni n\'y touche pas.',
  46: 'Le formatage a échoué : rien n\'a été ajouté.',
  47: 'L\'identifiant du disque est illisible : rien n\'a été ajouté.',
  48: 'Ce disque est déjà ajouté.',
  49: 'La sauvegarde a échoué : rien n\'a été modifié.',
  50: 'L\'écriture a échoué : l\'ancien fichier a été remis.',
  51: 'La vérification a trouvé une erreur : l\'ancien fichier a été remis.',
  52: 'Le disque ne s\'est pas monté : l\'ancien fichier a été remis.',
  53: 'L\'écriture n\'a pas pu être autorisée sur ce disque.',
  60: 'La configuration du système n\'a pas été trouvée : rien n\'a été modifié.',
  61: 'La configuration du système a une forme qu\'Omni ne connaît pas : rien n\'a été modifié.',
  62: 'Le système n\'a pas pu être reconstruit : l\'ancienne configuration a été remise.',
  63: 'Une mise à jour du système est en cours : réessaie quand elle est finie.',
  64: 'Le compte en cours n\'a pas pu être lu : rien n\'a été fait.'
};

const text = (v) => (v === null || v === undefined ? '' : String(v)).trim();
const flag = (v) => v === true || v === 1 || v === '1';

function parseFstab(content) {
  const unescape = (t) => String(t).replace(/\\([0-7]{3})/g, (m, o) => String.fromCharCode(parseInt(o, 8)));
  const out = [];
  for (const raw of String(content || '').split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const f = line.split(/\s+/);
    if (f.length >= 2) out.push({ spec: unescape(f[0]), dir: unescape(f[1]), fs: f[2] || '', options: f[3] || '' });
  }
  return out;
}

function fstabMeans(line, p) {
  const s = line.spec, bare = (v) => v.replace(/^["']|["']$/g, '');
  const same = (a, b) => !!b && a.toLowerCase() === b.toLowerCase();
  let m = /^(UUID|PARTUUID|LABEL)=(.*)$/.exec(s);
  if (m) return m[1] === 'LABEL' ? !!p.label && bare(m[2]) === p.label : same(bare(m[2]), m[1] === 'UUID' ? p.uuid : p.partuuid);
  m = /^\/dev\/disk\/by-(uuid|partuuid|label)\/(.*)$/.exec(s);
  if (m) return m[1] === 'label' ? !!p.label && m[2] === p.label : same(m[2], m[1] === 'uuid' ? p.uuid : p.partuuid);
  return s.startsWith('/dev/') && s === p.path;
}

// Ce point de montage appartient-il au système (et non à un disque de données) ?
function isSystemMount(mount) {
  if (mount === '[SWAP]') return true;
  const mp = String(mount).replace(/\/+$/, '');
  if (!mp) return true;
  if (mp.startsWith('/var/mnt/') || mp.startsWith('/var/media/')) return false;   // Bazzite : /mnt vit sous /var
  if (mp === '/var/home' || mp === '/home') return true;
  let m = /^\/(?:var\/)?home\/(.*)$/.exec(mp);
  if (m) return !m[1].includes('/');   // le dossier personnel lui-même ; un dossier dedans est un disque ajouté
  return ['/boot', '/efi', '/usr', '/var', '/etc', '/opt', '/srv', '/nix', '/root', '/sysroot', '/tmp', '/proc', '/sys', '/dev', '/run/host', '/bin', '/sbin', '/lib', '/lib64']
    .some(r => mp === r || mp.startsWith(r + '/'));
}

const TECHNICAL = ['c12a7328-f81f-11d2-ba4b-00a0c93ec93b', '0xef', '0657fd6d-a4ab-43c4-84e5-0933c84b4f4f', '0x82', 'e3c9e316-0b5c-4db8-817d-f92df00215ae',
  'de94bba4-06d1-4d40-a16a-bfd50179d6ac', '0x27', '21686148-6449-6e6f-744e-656564454649'];
const UNSUPPORTED = {
  crypto_LUKS: 'Disque chiffré : pas géré.', LVM2_member: 'Volume LVM : pas géré.', linux_raid_member: 'Grappe RAID : pas gérée.',
  BitLocker: 'Chiffré par BitLocker : pas géré.', zfs_member: 'Volume ZFS : pas géré.'
};

const mountsOf = (n) => [].concat(n.mountpoints || [], n.mountpoint || []).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
const allMounts = (n) => [].concat(n.children || []).reduce((a, c) => a.concat(allMounts(c)), mountsOf(n));
const deepParts = (n) => [].concat(n.children || []).reduce((a, c) => a.concat(c.type === 'part' || !c.children ? [c] : deepParts(c)), []);

// La sortie de « lsblk -J » et le contenu de fstab → les disques et l'état de chaque partition. Aucune commande ici.
function analyze(data, fstab) {
  const lines = parseFstab(fstab);
  const disks = [];
  for (const dv of [].concat((data && data.blockdevices) || [])) {
    const name = text(dv.kname) || text(dv.name);
    if (!dv || dv.type !== 'disk' || /^(zram|ram|loop|sr|fd)/.test(name)) continue;
    let found = deepParts(dv);
    if (!found.length && text(dv.fstype)) found = [dv];
    const disk = {
      name, model: text(dv.model), size: Number(dv.size) || 0, bus: text(dv.tran), removable: flag(dv.rm) || flag(dv.hotplug),
      system: allMounts(dv).some(isSystemMount), blank: !found.length, parts: []
    };
    for (const n of found) {
      const p = {
        fs: text(n.fstype), label: text(n.label), uuid: text(n.uuid).toLowerCase(), partuuid: text(n.partuuid).toLowerCase(),
        path: text(n.path) || '/dev/' + (text(n.kname) || text(n.name)), size: Number(n.size) || 0, mounts: allMounts(n), state: 'free', note: '', dir: ''
      };
      p.key = p.partuuid || p.uuid;
      const sys = p.mounts.find(isSystemMount);
      const line = lines.find(l => fstabMeans(l, p));
      const set = (state, note) => { p.state = state; p.note = note || ''; };
      if (sys) set('system', 'Utilisée par le système : Omni n\'y touche jamais.');
      else if (/^(ventoy|vtoyefi)$/i.test(p.label)) set('technical', 'Clé Ventoy : laissée telle quelle.');
      else if (TECHNICAL.includes(text(n.parttype).toLowerCase()) || p.fs === 'swap') set('technical', 'Partition technique : laissée telle quelle.');
      else if (!p.key || !KEY_OK.test(p.key) || !DEV_OK.test(p.path)) set('unsupported', 'Sans identifiant sûr : pas gérée.');
      else if (line) { set('added', 'Déjà ajoutée.'); p.dir = p.mounts.find(m => !isSystemMount(m)) || line.dir; }
      else if (UNSUPPORTED[p.fs]) set('unsupported', UNSUPPORTED[p.fs]);
      else if (p.fs && !FS_LINUX.includes(p.fs) && !FS_WINDOWS[p.fs]) set('unsupported', 'Format non géré.');
      else if (p.mounts.length) { set('mounted', 'Ouverte pour cette fois seulement : pas encore ajoutée.'); p.dir = p.mounts[0]; }
      else if (!p.fs) set('blank', 'Vide : à formater.');
      else set('free', 'Prête à être ajoutée.');
      disk.parts.push(p);
    }
    disks.push(disk);
  }
  // Deux partitions avec le même identifiant (disque copié) : on n'en désigne aucune.
  const seen = new Map();
  for (const d of disks) for (const p of d.parts) if (p.key) seen.set(p.key, (seen.get(p.key) || 0) + 1);
  for (const d of disks) {
    for (const p of d.parts) {
      if (seen.get(p.key) > 1 && ['free', 'blank', 'mounted'].includes(p.state)) { p.state = 'unsupported'; p.note = 'Même identifiant qu\'une autre partition : pas gérée.'; }
    }
  }
  return { disks, taken: lines.map(l => l.dir).concat(disks.reduce((a, d) => a.concat(d.parts.reduce((b, p) => b.concat(p.mounts), [])), [])) };
}

// Ce qu'on peut faire avec une partition.
function actionsFor(disk, p) {
  const out = [];
  const sessionOnly = p.mounts.every(m => /^\/(run\/media|media|var\/run\/media)\//.test(m));
  if (p.state === 'free' || (p.state === 'mounted' && sessionOnly)) out.push('add');
  if ((p.state === 'free' || p.state === 'blank') && !disk.system && p.partuuid) out.push('format');
  if ((p.state === 'added' || p.state === 'mounted') && FS_LINUX.includes(p.fs) && p.mounts.includes(p.dir) && !isSystemMount(p.dir)) out.push('rights');
  return out;
}

function proposeName(label, fallback, taken) {
  const plain = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20).replace(/-+$/, '');
  const base = plain || fallback || 'disque';
  let name = base;
  for (let n = 2; n < 100 && isTaken(taken, name); n++) name = base + '-' + n;
  return name;
}
const isTaken = (taken, name) => (taken || []).some(d => String(d).replace(/\/+$/, '').toLowerCase() === ('/mnt/' + name).toLowerCase() ||
  String(d).replace(/\/+$/, '').toLowerCase() === ('/var/mnt/' + name).toLowerCase());

// Type et options du montage. « nofail » : un disque absent ne bloque pas le démarrage.
function mountOptions(fs, uid, gid) {
  const end = ['nofail', 'x-gvfs-show'];
  if (FS_LINUX.includes(fs)) return { type: fs, options: ['defaults'].concat(end), linux: true };
  if (FS_WINDOWS[fs]) return { type: FS_WINDOWS[fs], options: ['uid=' + uid, 'gid=' + gid, 'umask=022'].concat(end), linux: false };
  return null;
}

const sq = (v) => '\'' + String(v).replace(/'/g, '\'\\\'\'') + '\'';
const scriptText = (name) => fsn.readFileSync(path.join(__dirname, 'scripts', name), 'utf8').replace(/\r\n/g, '\n');
function fill(template, values) {
  return template.replace(/@([A-Z0-9]+)@/g, (m, k) => (Object.prototype.hasOwnProperty.call(values, k) ? values[k] : m));
}

// Ce que demandent les scripts NixOS : la configuration, les sauvegardes, le nom du système et la partie commune.
const nixValues = (o) => ({ ETC: sq(o.etc || '/etc/nixos'), SAVES: sq(o.saves || '/var/lib/omni/sauvegardes'), FLAKE: sq(o.flake || ''), NIXLIB: scriptText('nix-lib.sh') });

// La demande de la page, vérifiée contre ce qui est là maintenant. → { script, dir, format, part } ou { error }.
function plan(request, found, o) {
  const r = request && typeof request === 'object' ? request : {};
  const action = ['add', 'format', 'rights'].includes(r.action) ? r.action : '';
  let disk = null, p = null;
  for (const d of found.disks) for (const x of d.parts) if (x.key && x.key === r.key) { disk = d; p = x; }
  if (!action || !p) return { error: CODES[41] };
  if (!actionsFor(disk, p).includes(action)) return { error: p.note || CODES[45] };
  const { uid, gid } = o;
  const take = r.take ? '1' : '0';
  if (action === 'rights') return { dir: p.dir, part: p, format: false, script: fill(scriptText('disk-rights.sh'), { DIR: sq(p.dir), U: String(uid), G: String(gid), TAKE: take }) };
  const format = action === 'format';
  if (format && r.word !== WORD) return { error: 'Recopie le mot FORMATER pour confirmer.' };
  const name = String(r.name || '').trim();
  if (!NAME_OK.test(name)) return { error: 'Nom de dossier refusé : lettres sans accent, chiffres et tirets seulement (24 au plus).' };
  if (isTaken(found.taken, name)) return { error: 'Ce nom de dossier est déjà pris : choisis-en un autre.' };
  const m = mountOptions(format ? 'ext4' : p.fs, uid, gid);
  if (!m) return { error: CODES[45] };
  const dir = '/mnt/' + name;
  const values = {
    DEV: sq(p.path), KEY: sq(p.partuuid ? 'PARTUUID' : 'UUID'), KEYVAL: sq(p.partuuid || p.uuid), NAME: sq(format ? name.slice(0, 16) : name), DIR: sq(dir), FS: sq(m.type),
    U: String(uid), G: String(gid), FORMAT: format ? '1' : '0', TAKE: m.linux ? take : '0', UNMOUNT: p.state === 'mounted' ? '1' : '0', LINUXFS: m.linux ? '1' : '0'
  };
  if (o.nixos) {
    // Dans le fichier .nix, chaque option est une chaîne : uniquement nos mots et des nombres.
    Object.assign(values, { OPTNIX: sq(m.options.map(x => '"' + x + '"').join(' ')), OPTS: sq(m.options.join(',')) }, nixValues(o));
    values.NAME = sq(name.slice(0, 16));
    return { dir, part: p, format, script: fill(scriptText('disk-nixos.sh'), values) };
  }
  Object.assign(values, { OPT: sq(m.options.join(',')), FSTAB: sq(o.fstab || '/etc/fstab') });
  return { dir, part: p, format, script: fill(scriptText('disk-add.sh'), values) };
}

module.exports = { WORD, CODES, COLUMNS, parseFstab, isSystemMount, analyze, actionsFor, proposeName, mountOptions, plan, fill, sq, scriptText, nixValues };
