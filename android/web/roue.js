'use strict';
// Omni pour Android : la Roue des choix est la page du PC (renderer/roue), dans sa version téléphone. Elle vit dans un cadre et
// demande à l'application ce qu'elle demande à Omni sur PC : enregistrer, copier, les jaquettes, la bibliothèque et les boosters.
// « Ouvrir un booster » (page Cartes) utilise la même page : mêmes animations et mêmes sons que sur PC.
window.OmniRoueHost = function (app) {
  const U = window.OmniUI, P = U.P, N = U.N, h = U.h, S = app.S;
  const PAGE = 'renderer/roue/roue.html?mode=mobile&lang=fr';
  const THEME = { bg: '#0B0B14', surface: '#14141F', surface2: '#1B1B2A', border: '#26263A', text: '#F1F0FA', muted: '#B3B1C9', accent: '#A78BFA', onAccent: '#14101F', light: false };
  let frame = null, layer = null, pack = null;   // la roue ; le booster et son cadre
  const covers = new Map();

  const makeFrame = extra => h('iframe', { class: 'roue-frame', src: PAGE + extra, title: 'Roue des choix', allow: 'autoplay' });
  const send = (f, msg) => { try { f.contentWindow.postMessage(Object.assign({ omniRoue: 1 }, msg), '*'); } catch (e) { /* cadre fermé */ } };
  const inside = f => (f && f.isConnected ? f.contentWindow : null);

  // Une jaquette en « données » : la page de la roue n'a pas le droit d'aller sur internet, l'application la télécharge pour elle.
  async function cover(sources) {
    for (const url of sources) {
      if (url.startsWith('data:image/')) return url;
      if (!covers.has(url)) {
        if (covers.size > 40) covers.clear();
        covers.set(url, app.ask(id => N.image(id, url)).then(r => (r.ok ? r.data : '')));
      }
      const data = await covers.get(url);
      if (data) return data;
    }
    return '';
  }
  async function pictures(names) {
    const found = P.lookup(names, app.games()), out = {};
    await Promise.all(Object.keys(found).map(async name => {
      const f = found[name];
      out[name] = { title: f.title, genres: f.genres, image: await cover(f.sources) };
    }));
    return out;
  }

  // Enregistrer depuis la roue : la sauvegarde automatique reste dans l'application, le reste va où tu choisis.
  async function write(m) {
    const name = String(m.name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 80) || 'roue.json';
    const content = new Blob([m.content == null ? '' : m.content]);   // texte ou image : les octets tels quels
    if (m.folder === 'BackUp') return { ok: N.save('rouebackup', await content.text()), name };
    return exportBytes(name, new Uint8Array(await content.arrayBuffer()));
  }
  async function exportBytes(name, bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    const r = await app.ask(id => N.exportFile(id, name, btoa(bin)));
    return r.ok ? { ok: true, name } : { ok: false, cancel: true };
  }

  async function answer(m) {
    if (m.t === 'library') return { ok: true, games: P.libraryList(app.games()) };
    if (m.t === 'cards') return { ok: true, cards: await pictures(m.names) };
    if (m.t === 'boosterOpen') {
      const r = P.openBooster(S.cards, app.games(), Date.now(), U.pick);
      if (r.ok) app.saveCards();
      return { ok: r.ok, reason: r.reason, cards: r.cards, status: r.status };
    }
    if (m.t === 'write') return write(m);
    if (m.t === 'list') return { ok: true, files: [] };
    if (m.t === 'clipboard') {
      if (m.kind === 'text') { N.copy(String(m.data)); return { ok: true }; }
      const image = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(m.data));   // « partager » : l'image est enregistrée
      return image ? exportBytes('omni-roue.png', Uint8Array.from(atob(image[1]), c => c.charCodeAt(0))) : { ok: false };
    }
    return { ok: false };
  }

  window.addEventListener('message', e => {
    const m = e.data;
    if (!m || m.omniRoue !== 1) return;
    const f = [pack, frame].find(x => x && e.source === x.contentWindow);
    if (!f) return;
    if (m.t === 'ready') return send(f, { t: 'theme', vars: THEME });
    if (m.t === 'exit') return f === pack ? closeBooster() : app.tab('jeux');
    // tiroir ouvert sur la roue : sa barre remplace le menu du bas de l'application
    if (m.t === 'drawer') return f === frame ? drawer(!!m.open) : undefined;
    if (!m.id) return;
    Promise.resolve().then(() => answer(m)).then(result => send(f, { t: 'reply', id: m.id, result }), () => send(f, { t: 'reply', id: m.id, result: { ok: false } }));
  });

  const drawer = open => { document.body.classList.toggle('roue-tiroir', open); };

  function closeBooster() {
    if (!layer) return;
    layer.remove();
    layer = pack = null;
    app.render();
  }

  return {
    view(page) {
      drawer(false);
      frame = makeFrame('');
      page.append(frame);
    },
    // On garde les changements avant de fermer le cadre.
    leave() {
      const w = inside(frame);
      if (w) { try { w.persist(); } catch (e) { /* pas encore chargée */ } }
      if (frame) frame.remove();
      frame = null;
      drawer(false);
    },
    booster() {
      if (layer) return;
      pack = makeFrame('&booster=1');
      layer = h('div', { id: 'booster-layer' }, pack);
      document.body.append(layer);
    },
    // Le bouton « retour » d'Android : d'abord le booster, puis les fenêtres et menus de la roue.
    back() {
      if (layer) {
        const w = inside(pack);
        if (!(w && w.OmniBooster && w.OmniBooster.back())) closeBooster();
        return true;
      }
      const w = inside(frame);
      if (!w) return false;
      try { return !!((w.OmniBooster && w.OmniBooster.back()) || w.backClose()); } catch (e) { return false; }
    }
  };
};
