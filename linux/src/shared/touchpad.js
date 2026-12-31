(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniTouchpad = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Pavé tactile des manettes Sony (DualSense, DualShock 4), 1.1.2 : il sert à déplacer le curseur du mode console sous Windows.
  // La « manette » que voit une page web ne donne pas la position du doigt : on lit donc les rapports bruts de la manette (WebHID).
  // Seules les manettes Sony sont autorisées (voir main.js). Lecture seule : rien n'est écrit sur la manette ; en Bluetooth, on lit une
  // fois son réglage d'usine (ce que font aussi les jeux) pour qu'elle envoie la position du doigt.
  // Sous Linux, le système fait déjà bouger la souris avec le pavé : ce module n'y est pas utilisé.

  const SONY = 0x054c;
  const DUALSENSE = [0x0ce6, 0x0df2];
  const DUALSHOCK = [0x05c4, 0x09cc, 0x0ba0];
  const supported = (vendorId, productId) => vendorId === SONY && (DUALSENSE.includes(productId) || DUALSHOCK.includes(productId));

  // Position du premier doigt dans un rapport de la manette, ou null si ce rapport n'en contient pas.
  // `data` est un DataView sans l'octet « numéro de rapport ». Câble (rapport 1) et Bluetooth (rapport 0x31 ou 0x11) n'ont pas le même décalage.
  function parse(productId, reportId, data) {
    const n = data && data.byteLength;
    let at = -1;
    if (DUALSENSE.includes(productId)) {
      if (reportId === 0x01 && n >= 63) at = 32;
      else if (reportId === 0x31 && n >= 70) at = 33;
    } else if (DUALSHOCK.includes(productId)) {
      if (reportId === 0x01 && n >= 63) at = 34;
      else if (reportId >= 0x11 && reportId <= 0x19 && n >= 70) at = 36;
    }
    if (at < 0 || at + 4 > n) return null;
    const b0 = data.getUint8(at), b1 = data.getUint8(at + 1), b2 = data.getUint8(at + 2), b3 = data.getUint8(at + 3);
    return { down: (b0 & 0x80) === 0, id: b0 & 0x7f, x: b1 | ((b2 & 0x0f) << 8), y: (b2 >> 4) | (b3 << 4) };
  }

  // Transforme des positions successives en déplacements : rien quand on pose le doigt, puis la différence tant que c'est le même doigt.
  function createTracker() {
    let last = null;
    return (p) => {
      if (!p || !p.down) { last = null; return null; }
      const d = last && last.id === p.id ? { dx: p.x - last.x, dy: p.y - last.y } : null;
      last = p;
      return d && (d.dx || d.dy) ? d : null;
    };
  }

  // 1.1.8 : en Bluetooth, la lecture du pavé fait passer la manette en « rapports complets », que le navigateur ne sait pas lire : la manette
  // semblait alors absente (aucun bouton, aucun stick). Omni lit donc aussi les boutons et les sticks dans ces rapports, et présente une
  // manette « standard » à la place. En USB, et en Bluetooth simple, le navigateur la lit lui-même : rien n'est ajouté.
  const DPAD = [[12], [12, 15], [15], [13, 15], [13], [13, 14], [14], [12, 14]];
  function parsePad(productId, reportId, data) {
    const n = data && data.byteLength;
    let sticks = -1, btn = -1, trig = -1;
    if (DUALSENSE.includes(productId) && reportId === 0x31 && n >= 70) { sticks = 1; trig = 5; btn = 8; }
    else if (DUALSHOCK.includes(productId) && reportId >= 0x11 && reportId <= 0x19 && n >= 70) { sticks = 2; btn = 6; trig = 9; }
    if (sticks < 0) return null;
    const b1 = data.getUint8(btn), b2 = data.getUint8(btn + 1), b3 = data.getUint8(btn + 2);
    const pressed = new Array(18).fill(false);
    const set = (i, on) => { if (on) pressed[i] = true; };
    for (const i of DPAD[b1 & 0x0f] || []) pressed[i] = true;
    set(2, b1 & 0x10); set(0, b1 & 0x20); set(1, b1 & 0x40); set(3, b1 & 0x80);                 // carré, croix, rond, triangle
    set(4, b2 & 0x01); set(5, b2 & 0x02); set(6, b2 & 0x04); set(7, b2 & 0x08);                 // L1, R1, L2, R2
    set(8, b2 & 0x10); set(9, b2 & 0x20); set(10, b2 & 0x40); set(11, b2 & 0x80);               // Create, Options, L3, R3
    set(16, b3 & 0x01); set(17, b3 & 0x02);                                                     // PS, appui sur le pavé
    const axis = (i) => { const v = (data.getUint8(sticks + i) - 127.5) / 127.5; return Math.abs(v) < 0.06 ? 0 : v; };
    return { pressed, axes: [axis(0), axis(1), axis(2), axis(3)], triggers: [data.getUint8(trig) / 255, data.getUint8(trig + 1) / 255] };
  }

  // La manette « standard » que le reste d'Omni lit comme une autre (mêmes numéros de boutons que le navigateur).
  function virtualPad(productId, state, at) {
    const name = DUALSENSE.includes(productId) ? 'DualSense Wireless Controller' : 'DualShock 4 Wireless Controller';
    return {
      id: name + ' (STANDARD GAMEPAD Vendor: 054c Product: ' + productId.toString(16).padStart(4, '0') + ')',
      index: 8, connected: true, mapping: 'standard', timestamp: at, omniHid: true, axes: state.axes,
      buttons: state.pressed.map((p, i) => {
        const value = i === 6 ? state.triggers[0] : i === 7 ? state.triggers[1] : p ? 1 : 0;
        return { pressed: p, touched: p, value };
      })
    };
  }

  // Ajoute les manettes lues ici à celles que voit le navigateur : tout Omni les lit de la même façon.
  function mergeIntoNavigator(nav, pads) {
    if (!nav || typeof nav.getGamepads !== 'function') return false;
    const base = nav.getGamepads.bind(nav);
    const merged = () => { let list = []; try { list = Array.from(base() || []); } catch (e) { list = []; } return list.concat(pads()); };
    try { Object.defineProperty(nav, 'getGamepads', { configurable: true, value: merged }); } catch (e) { return false; }
    return true;
  }

  // 1.3.7 : qui veut suivre la manette lue ici (la page Multimédia la transmet à la page d'une plateforme, qui ne peut pas la lire).
  const watchers = [];
  const watch = (cb) => { if (typeof cb === 'function') watchers.push(cb); };
  const tell = (state, dev) => { for (const w of watchers) { try { w(state, dev); } catch (x) { /* la suite continue */ } } };
  // 1.3.8 : qui veut suivre le doigt sur le pavé (la page d'une plateforme : il y déplace le curseur).
  const fingers = [];
  const watchTouch = (cb) => { if (typeof cb === 'function') fingers.push(cb); };
  const moved = (d) => { for (const w of fingers) { try { w(d); } catch (x) { /* la suite continue */ } } };
  // La même manette au format court : 18 boutons (gâchettes comprises) et 4 axes.
  const relayed = (state) => ({
    b: state.pressed.map((p, i) => (i === 6 ? state.triggers[0] > 0.5 : i === 7 ? state.triggers[1] > 0.5 : !!p)),
    a: state.axes.map(v => Math.round(v * 50) / 50)
  });

  // Ouvre les manettes Sony déjà branchées (et celles branchées ensuite) ; onMove(dx, dy) en unités du pavé (environ 1920 de large).
  function connect(o) {
    const hid = o && o.hid;
    if (!hid || !hid.getDevices) return { refresh: async () => 0, listen: async () => 0, pads: () => [] };
    const opened = new Set();
    const asked = new Set();   // manettes à qui les rapports complets ont été demandés
    let awake = false;         // vrai dès que le mode console s'en est servi (une manette branchée ensuite est alors réveillée aussi)
    const full = new Map();   // manettes en rapports complets (Bluetooth) : leur dernier état
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    async function add(dev) {
      if (!dev || !supported(dev.vendorId, dev.productId)) return;
      if (opened.has(dev)) { if (awake) await wake(dev); return; }
      opened.add(dev);
      try {
        if (!dev.opened) await dev.open();
        const track = createTracker();
        dev.addEventListener('inputreport', (e) => {
          const state = parsePad(dev.productId, e.reportId, e.data);
          if (state) {
            const key = state.pressed.join() + state.axes.map(v => v.toFixed(2)).join();
            const old = full.get(dev);
            full.set(dev, { key, state, at: old && old.key === key ? old.at : now() });
            tell(relayed(state), dev);
          }
          const d = track(parse(dev.productId, e.reportId, e.data));
          if (d) moved(d);
          if (d && o.onMove) o.onMove(d.dx, d.dy);
        });
        if (awake) await wake(dev);
      } catch (e) { opened.delete(dev); }
    }
    // Bluetooth : ce « feature report » fait passer la manette en rapports complets (sans effet en USB).
    async function wake(dev) {
      if (asked.has(dev) || !dev.opened) return;
      asked.add(dev);
      try { await dev.receiveFeatureReport(DUALSENSE.includes(dev.productId) ? 0x05 : 0x02); } catch (e) { /* câble, ou manette qui ne le propose pas */ }
    }
    const scan = async () => { try { for (const d of await hid.getDevices()) await add(d); } catch (e) { /* accès refusé : le curseur reste utilisable au stick */ } return opened.size; };
    const refresh = () => { awake = true; return scan(); };   // mode console : le pavé est demandé
    const listen = () => scan();                              // au démarrage : on écoute seulement (une manette déjà en rapports complets est lue)
    if (hid.addEventListener) {
      hid.addEventListener('connect', (e) => add(e.device));
      hid.addEventListener('disconnect', (e) => { opened.delete(e.device); asked.delete(e.device); if (full.delete(e.device)) tell(null, e.device); });
    }
    const pads = () => [...full.entries()].map(([dev, s]) => virtualPad(dev.productId, s.state, s.at));
    if (o.navigator) mergeIntoNavigator(o.navigator, pads);
    return { refresh, listen, pads };
  }

  return { SONY, supported, parse, parsePad, virtualPad, mergeIntoNavigator, createTracker, connect, watch, watchTouch, relayed };
});
