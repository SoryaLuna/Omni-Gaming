// SPDX-License-Identifier: GPL-3.0-or-later
// Ce que contiennent les QR codes de Marque-Page (voir QrCodes.java : même format).
//   MARQUEPAGE:1:L:{…}  continuer une lecture sur un autre appareil
//   MARQUEPAGE:2:W:{…}  synchroniser sans compte avec l'appareil qui affiche le code, par le réseau local
// Aucun code ne contient d'identifiant ni de mot de passe. Ceux des versions 1.8 et 1.9 qui en
// contenaient (MARQUEPAGE:1:C) ne sont plus lus.
// Le texte reste en ASCII pour que tous les lecteurs de QR codes le comprennent pareil.
'use strict';
(function (out) {
  const MARK = 'MARQUEPAGE:';
  const LIMIT = 4000;   // plus long : ce n'est pas un code à nous
  const BIGGEST = 2000; // au-delà, impossible à viser
  const COMFORT = 700;  // au-delà, difficile à viser : on allège
  const NUMBERS = ['n', 'page', 'frac', 'past', 'gap', 'ratio', 'sel'];
  const WEB = /^https?:\/\/[^\s/?#]+[^\s]*$/i;
  // une adresse du réseau de la maison : jamais un serveur d'internet
  const HOME = /^(10|127|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)(\.\d{1,3}){2,3}$/;
  const atHome = h => typeof h === 'string' && HOME.test(h) && h.split('.').length === 4
      && h.split('.').every(n => Number(n) <= 255);

  const ascii = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g,
      c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const text = (v, max) => (typeof v === 'string' && v.length <= max ? v : '');
  const cut = (v, max) => String(v || '').slice(0, max);
  const web = (v, max) => (WEB.test(text(v, max)) ? v : '');

  /** La position dans la page : seuls les champs connus passent. */
  function position(p) {
    if (!p || typeof p !== 'object') return null;
    const kept = {};
    for (const name of NUMBERS) if (Number.isFinite(p[name])) kept[name] = p[name];
    if (p.start === true) kept.start = true;
    if (typeof p.img === 'string' && p.img.length <= 500) kept.img = p.img;
    return Object.keys(kept).length ? kept : null;
  }

  /** « read » : le marque-page ; « device » : « PC », « tablette »… Renvoie null s'il est trop gros. */
  function place(read, device) {
    const o = { u: read.url, t: cut(read.title, 150), n: cut(read.page, 150), d: read.updated || 0,
      a: cut(device, 40) };
    const pos = position(read.pos);
    if (pos) o.p = pos;
    if (read.series) o.s = read.series;
    if (read.rule) o.r = read.rule;
    const make = () => MARK + '1:L:' + ascii(o);
    // du moins utile au plus utile
    for (const lighten of [() => delete o.n, () => o.p && delete o.p.img, () => delete o.s, () => delete o.r]) {
      if (make().length <= COMFORT) break;
      lighten();
    }
    return make().length <= BIGGEST ? make() : null;
  }

  /** « key » : la clé de chiffrement tirée pour ce code, en base64. */
  function local({ hosts, port, key, device }) {
    return MARK + '2:W:' + ascii({ h: hosts, p: port, k: key, a: cut(device, 40) });
  }

  /**
   * Renvoie { kind: 'place' | 'local', … }, { kind: 'newer' } pour un code d'une version plus récente,
   * { kind: 'old' } pour un ancien code à mots de passe (il n'est pas lu), ou null si ce n'est pas un
   * code Marque-Page valable.
   */
  function parse(code) {
    if (typeof code !== 'string' || code.length > LIMIT || !code.startsWith(MARK)) return null;
    const m = /^(\d{1,3}):([A-Z]):/.exec(code.slice(MARK.length));
    if (!m) return null;
    if (Number(m[1]) > (m[2] === 'W' ? 2 : 1)) return { kind: 'newer' };
    if (m[2] === 'C') return { kind: 'old' };
    let o;
    try {
      o = JSON.parse(code.slice(MARK.length + m[0].length));
    } catch (e) {
      return null;
    }
    if (!o || typeof o !== 'object') return null;
    if (m[2] === 'W') {
      const hosts = Array.isArray(o.h) && o.h.length <= 6 ? o.h.filter(atHome) : [];
      const port = Number.isInteger(o.p) && o.p > 0 && o.p < 65536 ? o.p : 0;
      const key = text(o.k, 44);
      if (!hosts.length || !port || !/^[A-Za-z0-9+/]{43}=$/.test(key)) return null;
      return { kind: 'local', hosts, port, key, device: text(o.a, 40) };
    }
    if (m[2] === 'L') {
      const url = web(o.u, 1500);
      if (!url) return null;
      return { kind: 'place', url, title: cut(text(o.t, 200), 200).trim(), page: text(o.n, 200),
        pos: position(o.p), updated: Number.isFinite(o.d) && o.d > 0 ? o.d : 0, device: text(o.a, 40),
        series: web(o.s, 1500), rule: text(o.r, 600) };
    }
    return null;
  }

  Object.assign(out, { place, local, parse });
})(typeof module === 'object' && module.exports ? module.exports : (globalThis.QrCodes = {}));
