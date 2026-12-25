'use strict';
// Langues d'Omni Gaming (1.0) : français (langue d'origine du code) et English (United States).
//
// Comment ça marche, en bref :
//  - Tous les textes du programme sont écrits en FRANÇAIS dans le code. Ce français est la « clé » : le dictionnaire (shared/lang-en.js) dit ce qu'il
//    devient en anglais. Un texte sans entrée reste en français : rien ne casse, le test de couverture (test/v100-langues.test.js) le signale avant la publication.
//  - Une entrée peut avoir des trous « {} » pour les phrases fabriquées avec des morceaux (nombre de jeux, nom d'un launcher…) :
//    « {} jeux de tous tes launchers. » → « {} games from all your launchers. ». « {1} » dans l'anglais reprend le 2e trou (ordre différent).
//  - Dans la page, un « traducteur » (attach) regarde ce qui s'affiche (textes, title, aria-label, placeholder…) et le traduit sans que le code des
//    écrans ait besoin d'y penser. Changer de langue retraduit la page tout de suite, sans la recharger.
//  - Module pur (aucune dépendance au navigateur pour le cœur) : chargé par la page, par le processus principal (menu de la zone de notification…) et testé par Node.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // [identifiant enregistré, nom affiché (dans sa propre langue), langue pour les dates et les nombres]
  const LANGS = [['fr', 'Français', 'fr-FR'], ['en-US', 'English (United States)', 'en-US']];
  const DEFAULT = 'fr';
  const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'aria-description'];   // attributs visibles ou lus à voix haute : traduits comme les textes
  const MEMO_MAX = 6000;

  const tables = {};   // langue → { exact: Map(français → anglais), pats: [ { re, anchor, weight, to, holes } ] }
  let cur = DEFAULT;
  let memo = new Map();

  const clean = (v) => (LANGS.some(l => l[0] === v) ? v : DEFAULT);
  // Langue proposée à une première installation : français si le système est en français, sinon anglais.
  const fromSystem = (sys) => (/^fr([-_]|$)/i.test(String(sys || '')) ? 'fr' : 'en-US');
  const locale = (l) => { const f = LANGS.find(x => x[0] === (l || cur)); return f ? f[2] : 'fr-FR'; };
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Ajoute (ou complète) la table d'une langue. « entries » : { 'texte français': 'English text', 'phrase {} avec trou': 'sentence {}' }.
  // Décale les numéros de trous d'une phrase anglaise (« {} » deviennent « {n} ») quand on ajoute un trou devant.
  function shiftHoles(v, by) {
    let i = 0;
    return v.replace(/\{(\d*)((?::[^|{}]*\|[^{}]*)?)\}/g, (m, n, rest) => '{' + (n === '' ? (i++) + by : (+n) + by) + rest + '}');
  }

  // Un texte du code qui commence ou finit par une espace (« 'Retirer des favoris : ' + titre », « n + ' jeux sauvegardés' ») est en fait un texte avec un trou devant ou derrière :
  // on enregistre aussi « Retirer des favoris : {} » et « {} jeux sauvegardés ».
  function register(lang, entries) {
    const t = tables[lang] || (tables[lang] = { exact: new Map(), pats: [] });
    const all = {};
    for (const k0 of Object.keys(entries || {})) {
      const v0 = entries[k0];
      if (typeof v0 !== 'string') continue;
      const lead = /^\s/.test(k0), trail = /\s$/.test(k0);
      if (!lead && !trail) { all[k0] = v0; continue; }
      const kt = k0.trim(), vt = v0.trim();
      if (!kt) continue;
      if (kt.indexOf('{}') < 0) all[kt] = vt;
      const lk = /^\s*/.exec(k0)[0], tk = /\s*$/.exec(k0)[0];
      const lv = /^\s*/.exec(v0)[0], tv = /\s*$/.exec(v0)[0];
      all[(lead ? '{}' + lk : '') + kt + (trail ? tk + '{}' : '')] = (lead ? '{}' + lv : '') + (lead ? shiftHoles(vt, 1) : vt) + (trail ? tv + '{}' : '');
    }
    for (const k of Object.keys(all)) {
      const v = all[k];
      if (k.indexOf('{}') < 0) { t.exact.set(k, v); continue; }
      const parts = k.split('{}');
      const lits = parts.filter(Boolean);
      t.pats.push({
        key: k,
        re: new RegExp('^' + parts.map(esc).join('([\\s\\S]*?)') + '$'),
        anchor: lits.reduce((a, b) => (b.length > a.length ? b : a), ''),
        weight: parts.join('').length,
        holes: parts.length - 1,
        to: v
      });
    }
    t.pats.sort((a, b) => b.weight - a.weight);
    memo = new Map();
  }

  // Remplace les trous de l'anglais : « {} » = trou suivant, « {n} » = trou numéro n (à partir de 0).
  // « {n:un|plusieurs} » choisit selon le nombre du trou n : « game{0:|s} » → « game » pour 1, « games » sinon (le français met « x » ou « s » : on ne s'en sert pas).
  function fill(tpl, caps) {
    let i = 0;
    return tpl.replace(/\{(\d*)(?::([^|{}]*)\|([^{}]*))?\}/g, (m, n, one, many) => {
      if (one !== undefined) return Number(caps[+n]) === 1 ? one : many;
      const c = n === '' ? caps[i++] : caps[+n];
      return c === undefined ? '' : c;
    });
  }

  // Séparateurs d'une phrase fabriquée avec une liste : « 3 jeux ajoutés, 2 jeux mis à jour ; 1 ignoré ». Chaque morceau est traduit seul.
  const SPLIT = /(\s*[;,]\s+|\s+[—–·|]\s+|\.\s+|\s*\n+\s*)/;

  // 1.3.12 (audit B8) : plusieurs phrases collées à la suite (« … a été mise de côté. La dernière sauvegarde a été restaurée. ») : chacune a son anglais,
  // le texte entier non. On traduit le plus long groupe de phrases connu, puis la suite ; une phrase inconnue reste telle quelle.
  const SENTENCE = /([.!?…»])(\s+)(?=[A-ZÀ-ÖØ-Þ«])/g;
  function bySentence(core, tab, depth) {
    const list = [];   // [phrase, espace qui la suit]
    let from = 0;
    core.replace(SENTENCE, (m, end, gap, at) => { list.push([core.slice(from, at + end.length), gap]); from = at + m.length; return m; });
    if (!list.length || list.length > 7) return undefined;
    list.push([core.slice(from), '']);
    let out = '', any = false;
    for (let i = 0; i < list.length;) {
      let next = i, r;
      for (let j = i === 0 ? list.length - 1 : list.length; j > i && r === undefined; j--) {
        r = lookup(list.slice(i, j).map((x, k, all) => x[0] + (k < all.length - 1 ? x[1] : '')).join(''), tab, depth + 1, true);
        next = j;
      }
      if (r === undefined) { r = lookup(list[i][0], tab, depth + 1); next = i + 1; }
      if (r !== undefined) any = true;
      out += (r === undefined ? list[i][0] : r) + list[next - 1][1];
      i = next;
    }
    return any ? out : undefined;
  }

  function lookup(core, tab, depth, whole) {
    const hit = tab.exact.get(core);
    if (hit !== undefined) return hit;
    for (const p of tab.pats) {
      if (p.anchor && core.indexOf(p.anchor) < 0) continue;
      const m = p.re.exec(core);
      if (!m) continue;
      const caps = [];
      for (let i = 1; i <= p.holes; i++) caps.push(depth < 2 ? tr1(m[i], tab, depth + 1) : m[i]);   // les morceaux (« installé », « 3 jeux »…) sont traduits à leur tour
      return fill(p.to, caps);
    }
    if (whole && depth > 2) return undefined;
    // « 3 jeux ont » : un nombre devant un mot ou une expression qui a sa traduction (« jeux ont » → « games have »).
    const mn = /^(\d[\d\s.,]*)\s+(\S[\s\S]*)$/.exec(core);
    if (mn && depth < 3) {
      const r = lookup(mn[2], tab, depth + 1, true);
      if (r !== undefined) return mn[1].trim() + ' ' + r;
    }
    if (whole || depth > 2) return undefined;
    const joined = depth < 2 ? bySentence(core, tab, depth) : undefined;
    if (joined !== undefined) return joined;
    // Pas de ligne pour le texte entier : on essaie morceau par morceau (ceux qui n'ont pas de traduction restent tels quels).
    const parts = core.split(SPLIT);
    if (parts.length < 3) return undefined;
    let any = false;
    const out = parts.map((seg, i) => {
      if (i % 2 || !seg.trim()) return seg;
      const lead = /^\s*/.exec(seg)[0];
      const c = seg.trim();
      const r = lookup(c, tab, depth + 1, true);
      if (r === undefined) return seg;
      any = true;
      return lead + r + seg.slice(lead.length + c.length);
    });
    return any ? out.join('') : undefined;
  }

  function tr1(text, tab, depth) {
    if (!text) return text;
    const lead = /^\s*/.exec(text)[0];
    const core = text.trim();
    if (!core) return text;
    const out = lookup(core, tab, depth);
    if (out === undefined) return text;
    // Les espaces d'origine sont rendus, sauf contre un guillemet ou une parenthèse (« Thème « » + nom + « » : … » : l'anglais colle les guillemets au mot).
    const tail = text.slice(lead.length + core.length);
    return (/^[”’)\]]|^[,.;:!?]/.test(out) ? '' : lead) + out + (/[“‘(\[]$/.test(out) ? '' : tail);
  }

  // Traduit un texte COMPLET (tel qu'il s'affiche). Français : renvoyé tel quel.
  // Tailles : « 12,5 Go » (français) → « 12.5 GB » (anglais) ; « 1 234 Mo » → « 1,234 MB ». Les noms d'unités ne sont pas des phrases : on les change ici, partout, d'un coup.
  const UNIT_EN = { Ko: 'KB', Mo: 'MB', Go: 'GB', To: 'TB' };
  function enUnits(out) {
    if (!/\d[\u00A0 ](?:Ko|Mo|Go|To)(?![A-Za-zÀ-ÿ])/.test(out)) return out;
    return out.replace(/((?:\d{1,3}(?:\u00A0\d{3})+|\d+)(?:,\d+)?)[\u00A0 ](Ko|Mo|Go|To)(\/s)?(?![A-Za-zÀ-ÿ])/g,
      (m, num, u, ps) => num.replace(/\u00A0/g, '\u0001').replace(',', '.').replace(/\u0001/g, ',') + '\u00A0' + UNIT_EN[u] + (ps || ''));
  }

  function tr(text, lang) {
    const l = lang || cur;
    if (l === 'fr' || typeof text !== 'string' || !text) return text;
    const tab = tables[l];
    if (!tab) return text;
    if (l === cur) {
      const m = memo.get(text);
      if (m !== undefined) return m;
    }
    const out = enUnits(tr1(text, tab, 0));
    if (l === cur) { if (memo.size > MEMO_MAX) memo = new Map(); memo.set(text, out); }
    return out;
  }

  // Texte écrit exprès dans le code avec des variables : t('Il y a {n} jeux', { n: 3 }). « {n} » est remplacé après traduction.
  function t(text, vars) {
    let out = tr(text);
    if (vars && typeof vars === 'object') out = out.replace(/\{([A-Za-z0-9_]+)\}/g, (m, k) => (vars[k] === undefined ? m : String(vars[k])));
    return out;
  }

  // « 3 jeux » / « 1 jeu ». Français : « 0 jeu », « 1 jeu », « 2 jeux » (comme avant). Anglais : « 1 game », sinon « games ».
  function plural(n, one, many) {
    if (cur === 'fr') return n + ' ' + (n > 1 ? many : one);
    return n + ' ' + tr(n === 1 ? one : many);
  }

  function setLang(l) { cur = clean(l); memo = new Map(); return cur; }
  const lang = () => cur;
  const isEn = () => cur !== 'fr';

  // ----- Le traducteur de la page (navigateur seulement) -----
  // Il traduit les textes et les attributs au moment où ils apparaissent ou changent, et retraduit toute la page quand la langue change.
  // Chaque texte garde son français d'origine : revenir en français remet les mots exacts, sans recharger.
  // « opts.keep(texte) » (1.1.2) : textes écrits par la personne (noms de ses roues, de ses choix) qu'on ne traduit jamais.
  function attach(doc, opts) {
    const keep = opts && typeof opts.keep === 'function' ? opts.keep : null;
    const d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d || typeof d.createElement !== 'function') return { setLang: (l) => setLang(l), retranslate() {}, detach() {} };
    let orig = new WeakMap();      // nœud de texte → français d'origine
    let wrote = new WeakMap();     // nœud de texte → ce que nous y avons écrit (pour ne pas nous relire)
    let aOrig = new WeakMap();     // élément → { attribut: français }
    let aWrote = new WeakMap();    // élément → { attribut: ce que nous y avons écrit }
    let obs = null;
    const SKIP = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, NOSCRIPT: 1 };

    const skipEl = (el) => !!(el && (SKIP[el.nodeName] || (el.closest && el.closest('[data-notr]'))));
    // 1.1.2 : le contenu d'une zone de texte est à la personne (jamais traduit), mais son texte d'aide (placeholder, title…) est à Omni.
    const skipAttr = (el) => !!(el && el.nodeName === 'TEXTAREA' ? el.closest && el.closest('[data-notr]') : skipEl(el));

    function text(node) {
      const p = node.parentNode;
      if (p && skipEl(p)) return;
      const v = node.nodeValue;
      if (!v || !/\S/.test(v)) return;
      const w = wrote.get(node);
      if (w !== undefined && v === w) return;            // c'est notre propre écriture
      orig.set(node, v);                                 // nouveau texte écrit par le programme : c'est du français
      const out = cur === 'fr' || (keep && keep(v)) ? v : tr(v);
      if (out !== v) { wrote.set(node, out); node.nodeValue = out; } else wrote.delete(node);
    }

    function attr(el, name) {
      if (!el.hasAttribute || !el.hasAttribute(name) || skipAttr(el)) return;
      const v = el.getAttribute(name);
      const wr = aWrote.get(el) || {};
      if (wr[name] !== undefined && wr[name] === v) return;
      const og = aOrig.get(el) || {};
      og[name] = v; aOrig.set(el, og);
      const out = cur === 'fr' || (keep && keep(v)) ? v : tr(v);
      if (out !== v) { wr[name] = out; aWrote.set(el, wr); el.setAttribute(name, out); } else if (wr[name] !== undefined) { delete wr[name]; }
    }

    // Parcourt un morceau de page : fnText(nœud de texte), fnEl(élément). Un élément « data-notr » (ou script, style…) et tout ce qu'il contient sont ignorés.
    function visit(n, fnText, fnEl) {
      if (!n) return;
      const t = n.nodeType;
      if (t === 3) { fnText(n); return; }
      if (t === 1) {
        if (n.nodeName === 'TEXTAREA' && !n.hasAttribute('data-notr')) { fnEl(n); return; }
        if (SKIP[n.nodeName] || (n.hasAttribute && n.hasAttribute('data-notr'))) return;
        fnEl(n);
      } else if (t !== 9 && t !== 11) return;
      for (let c = n.firstChild; c; c = c.nextSibling) visit(c, fnText, fnEl);
    }
    const attrsOf = (el) => { for (const a of ATTRS) attr(el, a); };
    function walk(n) {
      if (n && n.nodeType === 1 && skipEl(n) && skipAttr(n)) return;
      if (n && n.nodeType === 3 && n.parentNode && skipEl(n.parentNode)) return;
      visit(n, text, attrsOf);
    }

    function onMutations(list) {
      for (const r of list) {
        if (r.type === 'characterData') text(r.target);
        else if (r.type === 'attributes') attr(r.target, r.attributeName);
        else for (const n of r.addedNodes) walk(n);
      }
    }

    // Remet chaque texte et attribut dans la langue courante, à partir du français d'origine.
    function retranslate() {
      visit(d, (n) => {
        if (!/\S/.test(n.nodeValue || '')) return;
        const src = orig.has(n) ? orig.get(n) : n.nodeValue;
        if (!orig.has(n)) orig.set(n, src);
        const out = cur === 'fr' || (keep && keep(src)) ? src : tr(src);
        if (out !== n.nodeValue) n.nodeValue = out;
        if (out !== src) wrote.set(n, out); else wrote.delete(n);
      }, (el) => {
        for (const a of ATTRS) {
          if (!el.hasAttribute(a)) continue;
          const og = aOrig.get(el) || {};
          const wr = aWrote.get(el) || {};
          const src = og[a] !== undefined ? og[a] : el.getAttribute(a);
          og[a] = src; aOrig.set(el, og);
          const out = cur === 'fr' || (keep && keep(src)) ? src : tr(src);
          if (out !== el.getAttribute(a)) el.setAttribute(a, out);
          if (out !== src) wr[a] = out; else delete wr[a];
          aWrote.set(el, wr);
        }
      });
      if (d.documentElement) d.documentElement.lang = cur === 'fr' ? 'fr' : 'en';
      if (typeof d.title === 'string') { const og = d.__omniTitle !== undefined ? d.__omniTitle : d.title; d.__omniTitle = og; d.title = cur === 'fr' ? og : tr(og); }
    }

    function start() {
      if (obs || typeof MutationObserver !== 'function') return;
      obs = new MutationObserver(onMutations);
      obs.observe(d, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    }
    function stop() { if (obs) { obs.takeRecords(); obs.disconnect(); obs = null; } }

    return {
      // Change la langue et retraduit la page. En français, plus rien ne tourne : le programme est exactement celui d'avant.
      setLang(l) {
        const before = cur;
        setLang(l);
        if (cur === 'fr' && before === 'fr') { stop(); return cur; }
        stop();
        retranslate();
        if (cur !== 'fr') start();
        else { orig = new WeakMap(); wrote = new WeakMap(); aOrig = new WeakMap(); aWrote = new WeakMap(); }
        return cur;
      },
      retranslate,
      detach() { stop(); }
    };
  }


  return { LANGS, DEFAULT, ATTRS, clean, fromSystem, locale, register, tr, t, plural, setLang, lang, isEn, attach, fill };
});
