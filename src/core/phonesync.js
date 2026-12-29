'use strict';
// 1.4.1 (demandé) : « Omni sur Android ». Le PC envoie au téléphone la liste des jeux, les collections, les roues et les cartes ;
// les cartes gagnées sur le téléphone reviennent. Aucun compte, mot de passe, jeton ni chemin du PC ne part.
// Transport : un petit serveur sur le réseau local, ouvert seulement pendant que la fenêtre « Téléphone » est affichée. La clé, neuve à chaque
// ouverture, n'est que dans le QR code ; tout est chiffré avec elle (AES-256-GCM), dans les deux sens.
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const F = require('../shared/filter');
const qrcode = require('../shared/vendor/qrcode');

const PREFIX = 'omni1';
const AAD_REQ = Buffer.from('omni-tel-1-demande'), AAD_RES = Buffer.from('omni-tel-1-reponse');
const MAX_BODY = 5 * 1024 * 1024, MAX_JSON = 60 * 1024 * 1024, MAX_BAD = 20;
const TTL = 10 * 60 * 1000;
// 1.4.12 : le téléphone envoie en DEUX temps (il reçoit la liste, puis il envoie ses cartes et ses roues). L'échange n'est fini que lorsqu'il ne demande plus rien.
// 1.4.14 : à CHAQUE envoi, le téléphone essaie les adresses du QR code l'une après l'autre (4 s par adresse muette) : huit secondes ne suffisaient pas, et le
// deuxième envoi trouvait la porte fermée. Après la première lecture, on attend longtemps ; après l'envoi des cartes, vingt secondes.
const QUIET = 20000, FIRST = 90000;
const PORT = 47831;   // toujours le même si possible : un pare-feu Linux (NixOS…) peut alors l'ouvrir une fois pour toutes
const COVERS_MAX = 25 * 1024 * 1024;   // jaquettes choisies à la main, au total

const text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const isHttps = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) && u.length < 1000;

function game(g, budget) {
  const sources = Array.isArray(g.sources) ? g.sources : [];
  const covers = [g.cover, g.coverFallback, g.meta && g.meta.header].filter(isHttps);
  const out = {
    id: String(g.id), t: text(g.title, 200), l: [...new Set(sources.map(s => text(s.launcher, 30)).filter(Boolean))],
    f: !!g.favorite, s: text(g.status, 12), h: F.gameHours(g), p: text(F.lastPlayedAt(g) || '', 30), i: F.isInstalled(g),
    g: (Array.isArray(g.genres) ? g.genres : []).filter(x => typeof x === 'string').slice(0, 4).map(x => x.slice(0, 40)),
    d: text(g.description, 600), c: [...new Set(covers)].slice(0, 3)
  };
  if (F.isSoftware(g)) out.sw = true;
  const steam = sources.find(s => s.launcher === 'Steam' && /^\d{1,10}$/.test(String(s.externalId || '')));
  if (steam) out.a = String(steam.externalId);
  if (typeof g.sagaName === 'string' && g.sagaName.trim()) out.sg = g.sagaName.trim().slice(0, 80);
  const own = typeof g.customCover === 'string' && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(g.customCover) ? g.customCover : '';
  if (own && own.length <= budget.left) { out.cc = own; budget.left -= own.length; }
  return out;
}

// Les roues de la « Roue des choix », telles qu'elle les garde : des blocs « === Nom === » suivis d'un choix par ligne.
function parseWheels(saved) {
  let data = '';
  try { data = String(JSON.parse(saved).data || ''); } catch (e) { return []; }
  const out = [];
  let cur = null;
  for (const line of data.split('\n')) {
    const m = /^=== (.+) ===\s*$/.exec(line);
    if (m) { cur = { name: m[1].slice(0, 80), items: [] }; out.push(cur); continue; }
    const item = line.trim();
    if (cur && item && cur.items.length < 500) cur.items.push(item.slice(0, 200));
  }
  // « Ma bibliothèque » : le téléphone la fait lui-même, à partir de sa liste.
  return out.filter(w => w.items.length && !/^(ma bibliothèque|my library)/i.test(w.name)).slice(0, 60);
}

// Tout ce qui part vers le téléphone.
function pack({ games, userCats, wheels, cards, media, version, ack, links, updates, now }) {
  const budget = { left: COVERS_MAX };
  const list = (games || []).filter(g => g && g.id && typeof g.title === 'string' && g.title.trim()).map(g => game(g, budget));
  const ids = new Set(list.map(g => g.id));
  const cats = (Array.isArray(userCats) ? userCats : []).filter(c => c && c.id && typeof c.name === 'string')
    .map(c => ({ id: String(c.id), name: c.name.slice(0, 80), games: (Array.isArray(c.games) ? c.games : []).map(String).filter(id => ids.has(id)) }));
  return {
    app: 'omni-gaming', kind: 'phone', v: 1, version: text(version, 20), at: new Date(now || Date.now()).toISOString(),
    games: list, cats, wheels: wheels || [], cards: cards || { v: 1, packs: 0, cards: {} },
    media: { custom: ((media && media.custom) || []).filter(s => s && isHttps(s.url)).map(s => ({ name: text(s.name, 40), url: s.url })), hidden: ((media && media.hidden) || []).map(String).slice(0, 100) },
    ack: (Array.isArray(ack) ? ack : []).slice(-2000),
    // 1.4.2 : pour les roues créées sur le téléphone (voir core/phonewheels.js)
    wheelLinks: links || {}, wheelUpdates: updates || {}
  };
}

function seal(key, obj, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(aad);
  const data = zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'));
  return Buffer.concat([iv, c.update(data), c.final(), c.getAuthTag()]);
}

function unseal(key, buf, aad) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 + 16) throw new Error('trop court');
  const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAAD(aad);
  d.setAuthTag(buf.subarray(buf.length - 16));
  const data = Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]);
  return JSON.parse(zlib.gunzipSync(data, { maxOutputLength: MAX_JSON }).toString('utf8'));
}

// Les adresses du PC sur le réseau de la maison (les cartes réseau virtuelles sont écartées) ; 192.168 d'abord.
function addresses(ifaces) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces || {})) {
    if (/^(lo|docker|br-|veth|virbr|vmnet|vboxnet|tun|tap|wg|zt|tailscale)/i.test(name) || /virtual|vethernet|hyper-v|vmware|virtualbox|loopback|bluetooth|wsl/i.test(name)) continue;
    for (const a of list || []) if ((a.family === 'IPv4' || a.family === 4) && !a.internal && !/^169\.254\./.test(a.address)) out.push(a.address);
  }
  // Seulement des adresses de réseau local : le téléphone refuse les autres (un code piégé ne doit pas viser Internet).
  const rank = a => (/^192\.168\./.test(a) ? 0 : /^10\./.test(a) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a) ? 3 : 4);
  return [...new Set(out)].filter(a => rank(a) < 4).sort((a, b) => rank(a) - rank(b)).slice(0, 4);
}

const qrText = (hosts, port, key) => [PREFIX, hosts.join(','), port, key.toString('base64url')].join(':');

function qrSvg(value) {
  const q = qrcode(0, 'M');
  q.addData(value);
  q.make();
  const n = q.getModuleCount(), m = 4;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += 'M' + (x + m) + ' ' + (y + m) + 'h1v1h-1z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (n + 2 * m) + ' ' + (n + 2 * m) + '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
}

// onRequest(demande) → la réponse (objet). onSent() : tout est parti et le téléphone ne demande plus rien. onClose(raison) : la porte s'est fermée toute seule.
function createPhoneServer({ onRequest, onSent, onClose, onNote, hosts, ttl, listen, port: wanted, quiet, first }) {
  const note = text => { if (onNote) onNote(text); };   // 1.4.14 : le journal du PC dit ce qui arrive du téléphone, refus compris
  let server = null, timer = null, over = null, busy = 0, bad = 0;
  const key = crypto.randomBytes(32);
  const stop = reason => {
    if (!server) return;
    clearTimeout(timer);
    clearTimeout(over);
    const s = server;
    server = null;
    s.close();
    if (s.closeAllConnections) s.closeAllConnections();
    if (reason && onClose) onClose(reason);
  };
  const reply = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/octet-stream', connection: 'close' }); res.end(body || ''); };
  function handle(req, res) {
    if (req.method !== 'POST' || req.url !== '/omni') { note('un appareil du réseau a ouvert l\'adresse (essai) : le PC est joignable.'); return reply(res, 404); }
    note('demande reçue.');
    const chunks = [];
    let size = 0;
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { note('demande trop grosse, refusée.'); reply(res, 413); req.destroy(); } else chunks.push(c); });
    req.on('error', () => {});
    req.on('end', async () => {
      if (size > MAX_BODY) return;
      let demand;
      try { demand = unseal(key, Buffer.concat(chunks), AAD_REQ); } catch (e) {
        note('demande d\'un ancien QR code, refusée.');
        reply(res, 403);
        if (++bad >= MAX_BAD) stop('refus');
        return;
      }
      clearTimeout(over);
      busy++;
      try {
        // 2.0.1 : un livre passe en de nombreux petits morceaux : chacun repousse la fermeture de la porte.
        const books = !!(demand && demand.book);
        if (books) { clearTimeout(timer); timer = setTimeout(() => stop('delai'), ttl || TTL); if (timer.unref) timer.unref(); }
        const answer = seal(key, await onRequest(demand), AAD_RES);
        // Le premier envoi ne fait que lire : les cartes et les roues suivent. On reconnaît le dernier à ce qu'il apporte.
        const last = books ? !!demand.book.done : !!(demand && (demand.cards || (demand.boosters || []).length || (demand.wheels || []).length));
        const wait = last ? (quiet === undefined ? QUIET : quiet) : (first === undefined ? (quiet === undefined ? FIRST : quiet) : first);
        // 1.4.6 : le PC ne ferme sa fenêtre qu'une fois la réponse partie, sinon la fermeture coupe l'envoi au téléphone.
        // 1.4.12 : et seulement quand aucune autre demande n'arrive, sinon les cartes et les roues du téléphone (deuxième envoi) ne passaient jamais.
        if (onSent) res.once('finish', () => {
          clearTimeout(over);
          if (server && !busy) over = setTimeout(() => { if (server) onSent(); }, wait);
        });
        busy--;
        reply(res, 200, answer);
      } catch (e) { busy--; note('échec de la réponse (' + String((e && (e.code || e.message)) || e).slice(0, 80) + ').'); reply(res, 500); }
    });
  }
  return {
    key,
    async start() {
      if (!hosts.length) return { ok: false, reason: 'reseau' };
      server = http.createServer(handle);
      server.headersTimeout = 15000;
      server.requestTimeout = 30000;
      const open = p => new Promise((resolve, reject) => {
        const fail = e => { server.removeListener('listening', done); reject(e); };
        const done = () => { server.removeListener('error', fail); resolve(); };
        server.once('error', fail).once('listening', done).listen(p, listen || '0.0.0.0');
      });
      try { await open(wanted === undefined ? PORT : wanted); } catch (e) { await open(0); }   // déjà pris : un autre
      const port = server.address().port;
      timer = setTimeout(() => stop('delai'), ttl || TTL);
      if (timer.unref) timer.unref();
      const code = qrText(hosts, port, key);
      return { ok: true, code, svg: qrSvg(code), hosts, port };
    },
    stop: () => stop('')
  };
}

module.exports = { PORT, pack, parseWheels, seal, unseal, addresses, qrText, qrSvg, createPhoneServer, AAD_REQ, AAD_RES, PREFIX };
