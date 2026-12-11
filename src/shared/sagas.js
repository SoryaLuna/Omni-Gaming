'use strict';
// Sagas (séries de jeux) : détection automatique, sans internet ; les jeux d'une saga sont rangés par date de sortie. Module pur, chargé par la page et testé par Node.
//
// Une saga se décide, par ordre de priorité :
//   1. à la main : le champ « Saga » de la fiche du jeu (un tiret « - » = ne classer ce jeu dans aucune saga) ;
//   2. la liste intégrée ci-dessous : des séries connues ;
//   3. la détection par le titre : « Borderlands », « Borderlands 2 » et « Borderlands: The Pre-Sequel » sont de la même saga ;
//      une saga n'existe qu'à partir de deux jeux dans la bibliothèque.
// Dans une saga, l'ordre est celui de la date de sortie, puis le numéro dans le titre (plus d'ordre « chronologique de l'histoire » depuis la 0.26).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniSagas = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SAGA_MIN = 2;
  const NO_SAGA = '-';   // à saisir dans le champ « Saga » pour sortir un jeu de toute saga

  function fold(s) {
    return String(s == null ? '' : s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
  }

  // ---------- Titre simplifié ----------
  const EDITION_WORDS = '(?:game of the year|goty|definitive|enhanced|complete|ultimate|deluxe|gold|special|anniversary|legendary|premium|standard|digital|collector\'?s|director\'?s|directors|remastered|remaster|remake|hd|redux|royal|launch|classic|steam|pc|windows|next gen|next-gen|expanded|extended|platinum|master|vr|diamond|goty)';
  const EDITION_TAIL = new RegExp('(?:\\s*[:\\-]\\s*|\\s+)(?:the\\s+)?(?:' + EDITION_WORDS + '\\s*)+(?:edition|collection|version|cut|pack|bundle|trilogy)?\\s*$');
  const EDITION_TAIL2 = /(?:\s*[:-]\s*|\s+)(?:edition|collection|version|bundle)\s*$/;

  function norm(title) {
    let t = String(title == null ? '' : title).replace(/[®™©℠]/g, '').replace(/[’‘`´]/g, '\'').replace(/[–—]/g, '-');
    t = t.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
    t = fold(t).replace(/&/g, ' and ').replace(/[^a-z0-9'\-:., ]/g, ' ').replace(/\s+/g, ' ').trim();
    return t;
  }

  // Titre sans « Édition », « Remastered », « Game of the Year »… (plusieurs fois si besoin).
  function baseTitle(title) {
    let t = norm(title);
    for (let i = 0; i < 4; i++) {
      const u = t.replace(EDITION_TAIL, '').replace(EDITION_TAIL2, '').trim();
      if (u === t || u.length < 3) break;
      t = u;
    }
    return t.replace(/[:\-,.\s]+$/, '').trim();
  }

  const ROMAN = 'ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv';
  const NUM_TAIL = new RegExp('[\\s:,-]+(?:(?:part|chapter|episode|vol\\.?|volume|season|book)\\s*)?(?:\\d{1,2}|(?:19|20)\\d{2}|' + ROMAN + ')$');
  function stripNum(s) {
    let t = String(s || '');
    for (let i = 0; i < 2; i++) { const u = t.replace(NUM_TAIL, '').trim(); if (u === t || u.length < 3) break; t = u; }
    return t.replace(/[:\-,.\s]+$/, '').trim();
  }
  // Numéro de suite dans le titre (« Borderlands 2 » = 2, « Dark Souls III » = 3) ; 0 s'il n'y en a pas.
  function numberOf(title) {
    const t = baseTitle(title);
    const m = new RegExp('(?:^|[\\s:,-])(?:part\\s*)?(\\d{1,2}|' + ROMAN + ')$').exec(t.replace(/(?:^|[\s:])(?:19|20)\d{2}$/, ''));
    if (!m) return 0;
    const v = m[1];
    if (/^\d+$/.test(v)) return Number(v);
    return { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10, xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15 }[v] || 0;
  }

  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for', 'with', 'vs', 'at', 'my', 'your', 'is', 'it', 'game', 'games', 'super', 'ultimate', 'new', 'old', 'edition', 'simulator', 'tycoon']);
  // Mots seuls trop courants pour désigner une saga (un seul de ces mots en commun ne veut rien dire).
  const SINGLE_STOP = new Set(['dead', 'dark', 'black', 'white', 'red', 'blue', 'green', 'little', 'super', 'star', 'stars', 'grand', 'world', 'space', 'war', 'age', 'lost', 'last', 'dragon', 'dragons', 'king', 'lord', 'lords', 'call', 'game', 'project', 'hero', 'heroes', 'inside', 'journey', 'ghost', 'night', 'blood', 'iron', 'steel', 'shadow', 'shadows', 'crystal', 'island', 'planet', 'city', 'cities', 'death', 'life', 'love', 'time', 'tower', 'castle', 'sword', 'wolf', 'fire', 'ice', 'sea', 'sky', 'mini', 'tiny', 'big', 'mega', 'ultra', 'metal', 'pixel', 'cyber', 'hyper', 'neon', 'rogue', 'alien', 'aliens', 'zombie', 'zombies', 'knight', 'knights', 'hunt', 'escape', 'survival', 'farm', 'house', 'home', 'forest', 'mountain', 'ocean', 'river', 'train', 'truck', 'racing', 'football', 'soccer', 'golf', 'poker', 'puzzle', 'adventure', 'legend', 'legends', 'tales', 'tale', 'story', 'stories', 'chronicles', 'saga', 'quest', 'battle', 'battlefield', 'empire', 'empires', 'kingdom', 'kingdoms', 'master', 'masters', 'wars', 'rising', 'fall', 'falling', 'rise', 'return', 'returns', 'origins', 'ultimate', 'definitive', 'complete', 'remastered', 'demo', 'prologue', 'playtest', 'beta']);

  function validKey(k) {
    if (!k || k.length < 4) return false;
    const w = k.split(' ');
    if (w.length === 1) return !SINGLE_STOP.has(k) && !STOP.has(k);
    return k.length >= 8 && w.some(x => x.length >= 4 && !STOP.has(x));
  }
  // Deux premiers mots seulement : aucun des deux ne doit être un mot de liaison (« Guild of », « Tower of », « LEGO The » ne font pas une saga).
  const validPair = (a, b) => !STOP.has(a) && !STOP.has(b) && a.length >= 3 && b.length >= 3 && validKey(a + ' ' + b);

  // Éléments qui ne sont pas des jeux à part entière (bêta, démo, bande originale, éditeur, extension…) : jamais comptés dans une saga.
  const EXTRA = /\b(?:beta|public test(?:ing)?|test branch|tech test|playtest|demo|soundtrack|ost|goodies?|goodie pack|resource archiver|pre-?game editor|editor|content|character creator|storage|expansion(?: \d+)?|dlc|artbook|art book|bonus|dedicated server|sdk|season pass|upgrade|supporter pack|starter pack)\b|\bmultiplayer$|\bzombies$|\btouch$/;
  const isExtra = title => EXTRA.test(baseTitle(title));
  // Deux titres qui ne diffèrent que par l'édition (ou la ponctuation) sont le même jeu : ils ne font pas une saga à eux deux.
  const sameGameKey = title => baseTitle(title).replace(/^(?:the|a|an)\s+/, '').replace(/[^a-z0-9]+/g, '');

  // Préfixes d'éditeur qu'on ne retient pas pour reconnaître une saga (« Tom Clancy's Rainbow Six » -> « rainbow six »).
  const PUBLISHER_PREFIX = /^(?:tom clancy'?s|sid meier'?s|marvel'?s|marvels|dc|disney|disney's)\s+/;

  // Clés possibles d'un titre : la même clé chez deux jeux = même saga.
  function candidateKeys(title) {
    let t = baseTitle(title).replace(/^(?:the|a|an)\s+/, '').replace(PUBLISHER_PREFIX, '');
    const keys = new Set();
    const add = k => { k = String(k || '').replace(/^(?:the|a|an)\s+/, '').trim(); if (validKey(k)) keys.add(k); };
    add(stripNum(t));
    const parts = t.split(/\s*:\s*|\s+-\s+/);
    if (parts.length > 1 && parts[0].length >= 4) { add(parts[0]); add(stripNum(parts[0])); }
    if (parts.length > 2 && parts[0].length >= 4) add(parts[0] + ': ' + parts[1]);   // « Vampire: The Masquerade - … »
    const words = (parts[0] || '').split(' ');
    if (words.length >= 2 && !/[:,]/.test(words[0] + words[1]) && validPair(words[0], words[1])) add(words[0] + ' ' + words[1]);
    return Array.from(keys);
  }

  // ---------- Liste intégrée ----------
  // name : nom affiché ; key : reconnaît les titres de la série.
  // Les expressions s'appliquent au titre simplifié (minuscules, sans accents ni ®™, « edition » retiré).
  const SERIES = [
    { name: 'Assassin\'s Creed', key: /^assassin'?s creed\b/ },
    { name: 'The Elder Scrolls', key: /^elder scrolls\b/ },
    { name: 'Fallout', key: /^fallout\b/ },
    { name: 'Metal Gear', key: /^metal gear\b/ },
    { name: 'Star Wars', key: /^star wars\b/ },
    { name: 'Mafia', key: /^mafia\b/ },
    { name: 'BioShock', key: /^bioshock\b/ },
    { name: 'Batman: Arkham', key: /^batman:? arkham\b/ },
    { name: 'Gears of War', key: /^gears\b|^gears of war\b/ },
    { name: 'Wolfenstein', key: /^wolfenstein\b|castle wolfenstein/ },
    { name: 'Half-Life', key: /^half-life\b|^half life\b/ },
    { name: 'Life is Strange', key: /^life is strange\b/ },
    { name: 'Borderlands', key: /^borderlands\b|^tales from the borderlands/ },
    { name: 'S.T.A.L.K.E.R.', key: /^s\.?t\.?a\.?l\.?k\.?e\.?r\.?\b/ },
    { name: 'Yakuza / Like a Dragon', key: /^yakuza\b|^like a dragon\b|^ryu ga gotoku\b/ },
    { name: 'Devil May Cry', key: /^devil may cry\b|^dmc\b/ },
    { name: 'Dishonored', key: /^dishonored\b/ },
    { name: 'Resident Evil', key: /^resident evil\b|^biohazard\b/ },
    { name: 'Call of Duty', key: /^call of duty\b/ },
    { name: 'Battlefield', key: /^battlefield\b/ },
    { name: 'Far Cry', key: /^far cry\b/ },
    { name: 'Final Fantasy', key: /^final fantasy\b|^dissidia final fantasy\b|^crisis core\b/ },
    { name: 'Dark Souls', key: /^dark souls\b/ },
    { name: 'The Witcher', key: /^witcher\b|^the witcher\b/ },
    { name: 'Tomb Raider', key: /^tomb raider\b|^rise of the tomb raider\b|^shadow of the tomb raider\b|^lara croft\b/ },
    { name: 'Hitman', key: /^hitman\b/ },
    { name: 'Mass Effect', key: /^mass effect\b/ },
    { name: 'Dragon Age', key: /^dragon age\b/ },
    { name: 'Diablo', key: /^diablo\b/ },
    { name: 'DOOM', key: /^doom\b/ },
    { name: 'Quake', key: /^quake\b/ },
    { name: 'Civilization', key: /^civilization\b|^sid meier'?s civilization\b/ },
    { name: 'Total War', key: /^total war\b/ },
    { name: 'Age of Empires', key: /^age of empires\b/ },
    { name: 'Forza', key: /^forza\b/ },
    { name: 'Need for Speed', key: /^need for speed\b/ },
    { name: 'Grand Theft Auto', key: /^grand theft auto\b|^gta\b/ },
    { name: 'Red Dead', key: /^red dead\b/ },
    { name: 'Max Payne', key: /^max payne\b/ },
    { name: 'Dead Space', key: /^dead space\b/ },
    { name: 'Dying Light', key: /^dying light\b/ },
    { name: 'Dead Rising', key: /^dead rising\b/ },
    { name: 'Metro', key: /^metro(?: 2033| last light| exodus|:)/ },
    { name: 'Sniper Elite', key: /^sniper elite\b/ },
    { name: 'Rainbow Six', key: /^rainbow six\b/ },
    { name: 'Splinter Cell', key: /^splinter cell\b/ },
    { name: 'Ghost Recon', key: /^ghost recon\b/ },
    { name: 'Monster Hunter', key: /^monster hunter\b/ },
    { name: 'Persona', key: /^persona\b/ },
    { name: 'Nier', key: /^nier\b/ },
    { name: 'Sonic', key: /^sonic\b/ },
    { name: 'Crysis', key: /^crysis\b/ },
    { name: 'Left 4 Dead', key: /^left 4 dead\b/ },
    { name: 'Portal', key: /^portal(?:\s*:\s*(?:still alive|revolution|reloaded)|\s+(?:2|stories|reloaded|revolution))?$/ },
    { name: 'Counter-Strike', key: /^counter-?strike\b/ },
    { name: 'Hades', key: /^hades\b/ },
    { name: 'Ori', key: /^ori and the\b/ },
    { name: 'Hollow Knight', key: /^hollow knight\b/ },
    { name: 'Subnautica', key: /^subnautica\b/ },
    { name: 'The Sims', key: /^sims\b|^the sims\b/ },
    { name: 'Cities: Skylines', key: /^cities:? skylines\b/ },
    { name: 'Anno', key: /^anno\b/ },
    { name: 'Tropico', key: /^tropico\b/ },
    { name: 'Deus Ex', key: /^deus ex\b/ },
    { name: 'Thief', key: /^thief\b/ },
    { name: 'The Legend of Heroes (Trails)', key: /^the legend of heroes\b|^legend of heroes\b|^trails\b/ },
    { name: 'Atelier', key: /^atelier\b/ },
    { name: 'Warhammer 40,000', key: /^warhammer 40,?000\b|^warhammer 40k\b/ },
    { name: 'Halo', key: /^halo\b/ },
    { name: 'Darksiders', key: /^darksiders\b/ },
    { name: 'Shadowrun', key: /^shadowrun\b/ },
    { name: 'DiRT', key: /^dirt\b/ },
    { name: 'Minecraft', key: /^minecraft\b/ },
    { name: 'Bloons', key: /^bloons\b/ },
    { name: 'ARK', key: /^ark:|^ark survival\b/ },
    { name: 'Endless', key: /^endless\b/ },
    { name: 'Alan Wake', key: /^alan wake\b/ },
    { name: 'Control', key: /^control$/ },
    { name: 'Kingdom Hearts', key: /^kingdom hearts\b/ },
    { name: 'Prince of Persia', key: /^prince of persia\b/ },
    { name: 'God of War', key: /^god of war\b/ },
    { name: 'Uncharted', key: /^uncharted\b/ },
    { name: 'The Last of Us', key: /^last of us\b|^the last of us\b/ },
    { name: 'Horizon', key: /^horizon (?:zero dawn|forbidden west|call of the mountain)/ },
    { name: 'Mortal Kombat', key: /^mortal kombat\b/ },
    { name: 'Street Fighter', key: /^street fighter\b/ },
    { name: 'Tekken', key: /^tekken\b/ },
    { name: 'The Dark Pictures', key: /^the dark pictures\b|^dark pictures\b|^little hope\b|^house of ashes\b|^man of medan\b|^the devil in me\b/ },
    { name: 'Outlast', key: /^outlast\b/ },
    { name: 'Amnesia', key: /^amnesia\b/ },
    { name: 'Layers of Fear', key: /^layers of fear\b/ },
    { name: 'Little Nightmares', key: /^little nightmares\b/ },
    { name: 'Stronghold', key: /^stronghold\b/ },
    { name: 'Football Manager', key: /^football manager\b/ },
    { name: 'FIFA / EA Sports FC', key: /^fifa\b|^ea sports fc\b/ },
    { name: 'Pro Evolution Soccer / eFootball', key: /^pro evolution soccer\b|^efootball\b/ }
  ];

  // ---------- Date et ordre ----------
  function yearOf(g) {
    const m = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(String(g && g.releaseDate || ''));
    return m ? Number(m[1]) : 0;
  }
  // Date de sortie en nombre (ms), pour trier : « 12 mars 2026 », « Mar 12, 2026 », « 2019-05-03 », « 2019 » ; 0 si inconnue (« Bientôt », vide).
  const MONTHS = { janvier: 0, janv: 0, jan: 0, january: 0, fevrier: 1, fev: 1, feb: 1, february: 1, mars: 2, mar: 2, march: 2, avril: 3, avr: 3, apr: 3, april: 3, mai: 4, may: 4,
    juin: 5, jun: 5, june: 5, juillet: 6, juil: 6, jul: 6, july: 6, aout: 7, aou: 7, aug: 7, august: 7, septembre: 8, sept: 8, sep: 8, september: 8,
    octobre: 9, oct: 9, october: 9, novembre: 10, nov: 10, november: 10, decembre: 11, dec: 11, december: 11 };
  function releaseKey(g) {
    const t = fold(g && g.releaseDate).replace(/[.,]/g, ' ');
    const y = /(?:^|\D)((?:19|20)\d{2})(?:\D|$)/.exec(t);
    if (!y) return 0;
    const year = Number(y[1]);
    const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(t);
    if (iso) return Date.UTC(year, Number(iso[2]) - 1, Number(iso[3]));
    let month = 0, day = 1;
    const m = /([a-z]+)/.exec(t.replace(/\d+/g, ' ').trim().split(/\s+/).find(w => MONTHS[w] !== undefined) || '');
    if (m) month = MONTHS[m[1]];
    const d = /(?:^|\D)(\d{1,2})(?:er)?(?:\D|$)/.exec(t.replace(String(year), ' '));
    if (d && Number(d[1]) >= 1 && Number(d[1]) <= 31) day = Number(d[1]);
    return Date.UTC(year, month, day);
  }

  function seriesOf(base) {
    for (const s of SERIES) if (s.key.test(base)) return s;
    return null;
  }

  // Nom d'affichage d'une saga trouvée par le titre : le début du titre d'un des jeux, avec ses vraies majuscules.
  function displayFor(key, members) {
    const sorted = members.slice().sort((a, b) => String(a.title).length - String(b.title).length);
    for (const g of sorted) {
      let raw = String(g.title || '').replace(/[®™©℠]/g, '').replace(/[’‘`´]/g, '\'').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
      raw = raw.replace(/^(?:the|a|an)\s+/i, '');
      const f = fold(raw);
      if (f.length !== raw.length) continue;   // lettres spéciales : on garde le repli ci-dessous
      const cut = f.replace(PUBLISHER_PREFIX, '');
      const i = cut.indexOf(key);
      if (i === 0) {
        const start = f.length - cut.length;
        const shown = raw.slice(start, start + key.length).replace(/[:\-,.\s]+$/, '');
        if (shown) return shown;
      }
    }
    const pretty = key.replace(/\b[a-z]/g, c => c.toUpperCase());
    return members.some(g => /\s&\s/.test(String(g.title || ''))) ? pretty.replace(/ And /g, ' & ') : pretty;
  }

  // ---------- Index des sagas d'une bibliothèque ----------
  // -> { byId: Map(id -> { name, source }), groups: [{ id, name, source, games }] }
  const cache = new WeakMap();

  function build(games) {
    const list = Array.isArray(games) ? games : [];
    const info = new Map();   // id -> { name, source }
    const pending = [];       // jeux à classer par le titre

    for (const g of list) {
      if (!g) continue;
      const manual = String(g.sagaName == null ? '' : g.sagaName).trim();
      if (manual === NO_SAGA) { info.set(g.id, null); continue; }
      if (manual) { info.set(g.id, { name: manual, source: 'manuel' }); continue; }
      if (isExtra(g.title)) { info.set(g.id, null); continue; }
      const base = baseTitle(g.title);
      const series = seriesOf(base.replace(/^(?:the|a|an)\s+/, '').replace(PUBLISHER_PREFIX, '')) || seriesOf(base);
      if (series) { info.set(g.id, { name: series.name, source: 'liste' }); continue; }
      pending.push(g);
    }

    // Détection par le titre pour les jeux restants.
    const keysOf = new Map();
    const count = new Map();
    for (const g of pending) {
      const ks = candidateKeys(g.title);
      keysOf.set(g.id, ks);
      for (const k of ks) count.set(k, (count.get(k) || 0) + 1);
    }
    // Une clé n'est retenue que si elle réunit au moins deux jeux vraiment différents (pas deux éditions du même jeu).
    const distinct = new Map();
    for (const g of pending) for (const k of keysOf.get(g.id) || []) { if (!distinct.has(k)) distinct.set(k, new Set()); distinct.get(k).add(sameGameKey(g.title)); }
    const found = new Map();   // clé -> jeux
    for (const g of pending) {
      const best = (keysOf.get(g.id) || []).filter(k => count.get(k) >= SAGA_MIN && distinct.get(k).size >= SAGA_MIN).sort((a, b) => b.length - a.length)[0];
      if (!best) continue;
      if (!found.has(best)) found.set(best, []);
      found.get(best).push(g);
    }
    // Une clé qui commence par une autre clé retenue (« naruto shippuden: ultimate ninja storm » et « naruto shippuden ») : une seule saga.
    const fkeys = Array.from(found.keys()).sort((a, b) => a.length - b.length);
    for (const long of fkeys) {
      const short = fkeys.find(k => k !== long && found.has(k) && (long.startsWith(k + ' ') || long.startsWith(k + ':')));
      if (short && found.has(long)) { found.get(short).push(...found.get(long)); found.delete(long); }
    }
    for (const [key, members] of found) {
      const name = displayFor(key, members);
      for (const g of members) info.set(g.id, { name, source: 'titre' });
    }

    // Groupes (les noms identiques, sans tenir compte des accents ni des majuscules, sont réunis).
    const groups = new Map();
    for (const g of list) {
      const x = g && info.get(g.id);
      if (!x) continue;
      const k = fold(x.name).replace(/\s+/g, ' ').trim();
      if (!groups.has(k)) groups.set(k, { id: k, name: x.name, source: x.source, games: [] });
      const grp = groups.get(k);
      if (x.source === 'liste' && grp.source !== 'liste') { grp.name = x.name; grp.source = 'liste'; }   // le nom de la liste intégrée gagne
      grp.games.push(g);
    }
    const byId = new Map();
    const out = [];
    // Dans une saga : par date de sortie (la plus ancienne d'abord) ; sans date, à la fin ; à date égale, par numéro dans le titre puis par titre.
    const cmp = (a, b) => {
      const ka = releaseKey(a) || Infinity, kb = releaseKey(b) || Infinity;
      if (ka !== kb) return ka < kb ? -1 : 1;
      const na = numberOf(a.title), nb = numberOf(b.title);
      if (na !== nb) return na - nb;
      return String(a.title).localeCompare(String(b.title), 'fr', { numeric: true });
    };
    const alpha = (a, b) => fold(a.name).localeCompare(fold(b.name), 'fr') || a.name.localeCompare(b.name, 'fr');
    for (const grp of Array.from(groups.values()).sort(alpha)) {
      grp.games.sort(cmp);
      grp.count = grp.games.length;
      const manualGroup = grp.games.some(g => info.get(g.id).source === 'manuel');
      grp.collection = manualGroup ? grp.games.length >= SAGA_MIN : new Set(grp.games.map(g => sameGameKey(g.title))).size >= SAGA_MIN;
      grp.games.forEach((g, i) => byId.set(g.id, { name: grp.name, position: i + 1, of: grp.games.length, source: info.get(g.id).source, collection: grp.collection }));
      out.push(grp);
    }
    return { byId, groups: out };
  }

  function index(games) {
    const key = Array.isArray(games) ? games : [];
    const hit = cache.get(key);
    if (hit && hit.len === key.length) return hit.value;   // la page fabrique un nouveau tableau à chaque relecture de la bibliothèque
    const value = build(key);
    cache.set(key, { len: key.length, value });
    return value;
  }

  // Saga d'un jeu : { name, position, of, source ('manuel' | 'liste' | 'titre'), collection } ou null.
  function infoOf(games, g) {
    return (index(games).byId.get(g && g.id)) || null;
  }

  // Saga d'un jeu (nom), ou '' s'il n'est dans aucune saga de deux jeux ou plus.
  function sagaNameOf(games, g) {
    const x = index(games).byId.get(g && g.id);
    return x ? x.name : '';
  }

  return { SAGA_MIN, NO_SAGA, SERIES, isExtra, sameGameKey, norm, baseTitle, stripNum, numberOf, candidateKeys, yearOf, releaseKey, index, build, infoOf, sagaNameOf };
});
