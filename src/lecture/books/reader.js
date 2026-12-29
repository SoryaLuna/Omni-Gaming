// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : le lecteur de livres d'Omni (PDF, EPUB, CBZ, CBR), le même sur PC et sur Android.
// La place est gardée d'une façon qui ne dépend pas de la taille de l'écran : le numéro de page (PDF, CBZ, CBR) ou le chapitre et le
// caractère (EPUB). Un livre est un fichier inconnu : rien de ce qu'il contient n'est exécuté (voir la politique de la page et le bac à sable).
(function () {
  'use strict';
  const B = window.OmniBooks;
  const host = window.bookHost;
  const I18N = window.OmniI18n || null;
  const live = I18N ? I18N.attach(document) : null;
  const T = (text, vars) => (I18N ? I18N.t(text, vars) : text.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m)));
  const $ = id => document.getElementById(id);
  const stage = $('stage');
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter(k => k !== null && k !== undefined)); return n; };

  let info = null, book = null, marking = false, saveTimer = 0, marks = [], covered = false;

  // La forme de l'écran : téléphone (la page prend tout), étroit (les réglages passent sous « Aa »), tactile (pas de flèches).
  const touch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const phone = () => window.innerWidth <= 640 || (touch() && Math.min(window.innerWidth, window.innerHeight) <= 500);
  function shape() {
    const tv = !!(info && info.tv);
    document.body.classList.toggle('phone', !tv && phone());
    document.body.classList.toggle('compact', !tv && (phone() || window.innerWidth < 1000));
    document.body.classList.toggle('touch', touch());
  }

  const source = () => ({ size: info.size, read: (o, n) => (n > 0 ? host.read(o, n) : Promise.resolve(new Uint8Array(0))) });
  async function readAll() {
    const out = new Uint8Array(info.size);
    const step = 4 * 1024 * 1024;
    for (let at = 0; at < info.size; at += step) {
      out.set(await host.read(at, Math.min(step, info.size - at)), at);
      say(T('Ouverture… {p} %', { p: Math.round(Math.min(1, (at + step) / info.size) * 100) }));
    }
    return out;
  }

  function say(text, over) {
    const m = $('message');
    m.hidden = !text;
    m.classList.toggle('over', !!over);
    m.replaceChildren(text ? el('span', null, text) : '');
  }
  function fail(code) {
    const texts = {
      protected: 'Ce livre est protégé (DRM ou mot de passe) : Omni ne peut pas l\'ouvrir.',
      damaged: 'Ce fichier est abîmé ou n\'est pas un livre : impossible de l\'ouvrir.',
      empty: 'Aucune page trouvée dans ce fichier.'
    };
    say(T(texts[code] || texts.damaged));
    $('message').classList.remove('over');
  }

  // ---------- petite image de couverture (faite une fois, à la première ouverture) ----------
  async function shrink(blobOrCanvas) {
    const src = blobOrCanvas instanceof Blob ? await createImageBitmap(blobOrCanvas) : blobOrCanvas;
    const w = 240, h = Math.max(1, Math.round(src.height * (w / src.width)));
    const c = document.createElement('canvas');
    c.width = w; c.height = Math.min(h, 480);
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.78);
  }
  async function sendCover() {
    if (covered || info.hasCover || !book || !book.cover) return;
    covered = true;
    try { const url = await book.cover(); if (url) host.cover(url); } catch (e) { /* le titre suffit */ }
  }

  // ---------- bandes dessinées (CBZ, CBR) ----------
  function imageBook(count, blobOf) {
    let page = 0, zoom = 1, shown = -1;
    const img = el('img', { className: 'page', alt: '', draggable: false });
    const urls = new Map();
    const urlOf = async n => {
      if (!urls.has(n)) urls.set(n, URL.createObjectURL(await blobOf(n)));
      return urls.get(n);
    };
    const trim = () => { for (const [n, u] of urls) if (Math.abs(n - page) > 2) { URL.revokeObjectURL(u); urls.delete(n); } };
    function fit() {
      if (!img.naturalWidth) return;
      const k = Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight) * zoom;
      img.style.width = Math.round(img.naturalWidth * k) + 'px';
      img.style.height = Math.round(img.naturalHeight * k) + 'px';
    }
    img.addEventListener('load', () => { fit(); stage.scrollTop = 0; stage.scrollLeft = Math.max(0, (stage.scrollWidth - stage.clientWidth) / 2); });
    async function show(n) {
      page = Math.max(0, Math.min(count - 1, n));
      const want = page;
      const url = await urlOf(page);
      if (want !== page) return;
      if (shown !== page) { shown = page; img.src = url; img.alt = T('Page {n}', { n: page + 1 }); }
      if (!img.isConnected) stage.replaceChildren(img);
      trim();
      if (page + 1 < count) urlOf(page + 1).catch(() => {});
    }
    return {
      open: async () => {}, resize: fit,
      go: p => show(p && typeof p.page === 'number' ? p.page : 0),
      next: async () => { if (page + 1 >= count) return false; await show(page + 1); return true; },
      prev: async () => { if (page <= 0) return false; await show(page - 1); return true; },
      pos: () => ({ page }),
      ratio: () => B.ratioOf('cbz', { page }, count),
      label: () => (page + 1) + ' / ' + count,
      jump: r => show(Math.round(r * (count - 1))),
      zoom: d => { zoom = Math.max(1, Math.min(4, zoom * (d > 0 ? 1.25 : 0.8))); fit(); },
      zoomed: () => zoom > 1,
      mark: () => ({ page, text: '' }),
      cover: async () => shrink(await blobOf(0)),
      click: null
    };
  }

  async function openZipComic() {
    const src = source();
    const pages = B.comicPages(await B.zipList(src));
    if (!pages.length) throw new B.BookError('empty');
    return imageBook(pages.length, async n => new Blob([await B.zipRead(src, pages[n])], { type: B.mimeOf(pages[n].name) }));
  }

  // CBR : l'archive RAR est ouverte une fois, les images en sont sorties (le navigateur les garde, sur disque au besoin), puis elle est libérée.
  async function openRarComic() {
    let data = await readAll();
    const lib = await window.libarchive({ locateFile: f => 'vendor/' + f });
    const c = (name, ret, args) => lib.cwrap(name, ret, args);
    const readNew = c('archive_read_new', 'number', []);
    const filters = c('archive_read_support_filter_all', 'number', ['number']);
    const formats = c('archive_read_support_format_all', 'number', ['number']);
    const openMem = c('archive_read_open_memory', 'number', ['number', 'number', 'number']);
    const next = c('archive_read_next_entry', 'number', ['number']);
    const pathname = c('archive_entry_pathname_utf8', 'string', ['number']);
    const size = c('archive_entry_size', 'number', ['number']);
    const encrypted = c('archive_entry_is_encrypted', 'number', ['number']);
    const read = c('archive_read_data', 'number', ['number', 'number', 'number']);
    const skip = c('archive_read_data_skip', 'number', ['number']);
    const free = c('archive_read_free', 'number', ['number']);
    const total = data.length;
    const ptr = lib._malloc(total);
    lib.HEAP8.set(data, ptr);
    data = null;
    const archive = readNew();
    const found = [];
    try {
      filters(archive); formats(archive);
      if (openMem(archive, ptr, total) !== 0) throw new B.BookError('damaged');
      let done = 0;
      for (let n = 0; n < 5000; n++) {
        const entry = next(archive);
        if (!entry) break;
        const name = pathname(entry) || '';
        if (encrypted(entry)) throw new B.BookError('protected');
        const len = size(entry);
        if (!B.isImage(name) || B.isHidden(name) || !(len > 0) || len > 100 * 1024 * 1024) { skip(archive); continue; }
        const buf = lib._malloc(len);
        let got = 0;
        while (got < len) { const r = read(archive, buf + got, len - got); if (r <= 0) break; got += r; }
        if (got === len) found.push({ name, blob: new Blob([new Uint8Array(lib.HEAP8.buffer, buf, len).slice()], { type: B.mimeOf(name) }) });
        lib._free(buf);
        done += len;
        say(T('Ouverture… {n} pages', { n: found.length }));
        if (done > 2 * 1024 * 1024 * 1024) break;
        if (n % 10 === 9) await new Promise(resolve => setTimeout(resolve));
      }
    } finally {
      free(archive);
      lib._free(ptr);
    }
    if (!found.length) throw new B.BookError('empty');
    found.sort((a, b) => B.naturalCompare(a.name, b.name));
    return imageBook(found.length, async n => found[n].blob);
  }

  // ---------- PDF ----------
  async function openPdf() {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
    let transport = null;
    class Range extends pdfjs.PDFDataRangeTransport {
      requestDataRange(begin, end) { host.read(begin, end - begin).then(chunk => transport.onDataRange(begin, chunk)).catch(() => {}); }
    }
    transport = new Range(info.size, await host.read(0, Math.min(info.size, 65536)));
    const task = pdfjs.getDocument({
      range: transport, length: info.size, disableAutoFetch: true, disableStream: true, useWorkerFetch: false, isEvalSupported: false,
      cMapUrl: 'vendor/cmaps/', cMapPacked: true, standardFontDataUrl: 'vendor/standard_fonts/', wasmUrl: 'vendor/wasm/', iccUrl: 'vendor/iccs/'
    });
    let locked = false;
    task.onPassword = () => { locked = true; task.destroy(); };
    let doc;
    try { doc = await task.promise; } catch (e) { throw new B.BookError(locked || (e && e.name === 'PasswordException') ? 'protected' : 'damaged'); }
    const canvas = el('canvas', { className: 'page' });
    let page = 0, zoom = 1, current = null, rendering = null, turn = 0;
    async function render() {
      const mine = ++turn;
      const p = await doc.getPage(page + 1);
      if (mine !== turn) return;
      const base = p.getViewport({ scale: 1 });
      const fit = Math.max(0.1, Math.min((stage.clientWidth - 8) / base.width, (stage.clientHeight - 8) / base.height)) * zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const view = p.getViewport({ scale: fit * dpr });
      if (rendering) { rendering.cancel(); rendering = null; }
      const off = document.createElement('canvas');
      off.width = Math.ceil(view.width); off.height = Math.ceil(view.height);
      const task2 = p.render({ canvas: off, viewport: view });
      rendering = task2;
      try { await task2.promise; } catch (e) { if (e && e.name === 'RenderingCancelledException') return; throw e; }
      if (mine !== turn) return;
      rendering = null;
      canvas.width = off.width; canvas.height = off.height;
      canvas.getContext('2d').drawImage(off, 0, 0);
      canvas.style.width = Math.round(view.width / dpr) + 'px';
      canvas.style.height = Math.round(view.height / dpr) + 'px';
      if (!canvas.isConnected) stage.replaceChildren(canvas);
      current = { p, view: p.getViewport({ scale: fit }) };
    }
    async function show(n) { page = Math.max(0, Math.min(doc.numPages - 1, n)); await render(); stage.scrollTop = 0; }
    // Le texte de la page, et pour un point donné la phrase qui s'y trouve.
    async function sentenceOnPage(x, y) {
      const p = await doc.getPage(page + 1);
      const items = (await p.getTextContent()).items.filter(i => typeof i.str === 'string');
      let text = '', best = null;
      for (const i of items) {
        const start = text.length;
        text += i.str + ' ';
        if (!i.str.trim() || x === null) continue;
        const ix = i.transform[4], iy = i.transform[5], h = i.height || Math.abs(i.transform[3]) || 10;
        const dx = x < ix ? ix - x : x > ix + i.width ? x - (ix + i.width) : 0;
        const dy = y < iy - h * 0.3 ? iy - h * 0.3 - y : y > iy + h ? y - (iy + h) : 0;
        const d = dx + dy * 4;
        if (!best || d < best.d) best = { d, at: start + Math.round(i.str.length * Math.max(0, Math.min(1, i.width ? (x - ix) / i.width : 0))) };
      }
      return B.sentenceAt(text, best ? best.at : 0).text;
    }
    return {
      open: async () => {}, resize: () => { render().catch(() => {}); },
      go: p => show(p && typeof p.page === 'number' ? p.page : 0),
      next: async () => { if (page + 1 >= doc.numPages) return false; await show(page + 1); return true; },
      prev: async () => { if (page <= 0) return false; await show(page - 1); return true; },
      pos: () => ({ page }),
      ratio: () => B.ratioOf('pdf', { page }, doc.numPages),
      label: () => (page + 1) + ' / ' + doc.numPages,
      jump: r => show(Math.round(r * (doc.numPages - 1))),
      zoom: d => { zoom = Math.max(1, Math.min(4, zoom * (d > 0 ? 1.25 : 0.8))); render().catch(() => {}); },
      zoomed: () => zoom > 1,
      mark: async (cx, cy) => {
        if (cx === undefined || !current) return { page, text: await sentenceOnPage(null, null) };
        const r = canvas.getBoundingClientRect();
        const [x, y] = current.view.convertToPdfPoint(cx - r.left, cy - r.top);
        return { page, text: await sentenceOnPage(x, y) };
      },
      cover: async () => {
        const p = await doc.getPage(1);
        const base = p.getViewport({ scale: 1 });
        const view = p.getViewport({ scale: 240 / base.width });
        const c = document.createElement('canvas');
        c.width = Math.ceil(view.width); c.height = Math.ceil(view.height);
        await p.render({ canvas: c, viewport: view }).promise;
        return c.toDataURL('image/jpeg', 0.78);
      },
      click: null
    };
  }

  // ---------- EPUB : de vraies pages (2.0.2, maquette validée) ----------
  const BLOCK = /^(p|div|h[1-6]|li|blockquote|section|article|tr|dd|dt|figure|pre|header|footer|aside|nav|table|ul|ol|body)$/i;
  const DROP = 'script,iframe,object,embed,link,meta,base,form,input,button,select,textarea,video,audio,source,style,noscript';
  // Les couleurs de la page (« ambiances »).
  const AMBIANCES = {
    papier: { page: '#f4eee1', ink: '#2b2723', muted: '#6e6457', spine: 'rgba(90,70,40,.28)', cap: '#7556d6', line: '#ddd3bf' },
    sepia: { page: '#ebdcc0', ink: '#43331f', muted: '#6a573d', spine: 'rgba(110,80,35,.30)', cap: '#7556d6', line: '#d6c4a2' },
    nuit: { page: '#17161b', ink: '#cfc6b8', muted: '#8d867c', spine: 'rgba(0,0,0,.65)', cap: '#a78bfa', line: '#2c2a33' }
  };
  let ambiance = 'papier', textSize = 0;   // textSize : 0 = la taille d'origine (17, ou 21 en mode console)
  function setAmbiance(name, keep) {
    ambiance = AMBIANCES[name] ? name : 'papier';
    const c = AMBIANCES[ambiance], root = document.documentElement.style;
    for (const [k, v] of [['--pg', c.page], ['--pg-ink', c.ink], ['--pg-muted', c.muted], ['--pg-spine', c.spine], ['--pg-line', c.line]]) root.setProperty(k, v);
    for (const b of document.querySelectorAll('#amb button')) b.setAttribute('aria-pressed', String(b.dataset.amb === ambiance));
    if (keep && host.ambiance) host.ambiance(ambiance);
    if (book && book.restyle) book.restyle();
  }
  const turnAmbiance = d => { const names = Object.keys(AMBIANCES); setAmbiance(names[(names.indexOf(ambiance) + d + names.length) % names.length], true); };

  // La police des livres (Literata, licence SIL OFL : voir fonts/LICENSE-Literata-OFL.txt).
  const LATIN = 'U+20-7E,U+A0-FF,U+131,U+152-153,U+2BB-2BC,U+2C6,U+2DA,U+2DC,U+300-304,U+308-30A,U+323,U+327,U+2009,U+200B,U+2013-2014,U+2018-201A,U+201C-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2212';
  const LATIN_EXT = 'U+100-130,U+132-151,U+154-17E,U+18F,U+192,U+1A0-1A1,U+1AF-1B0,U+1C4-1DC,U+1E6-1E7,U+1EA-1EB,U+1FA-21B,U+22A-22D,U+230-233,U+237,U+251,U+259,U+261,U+1E00-1E9F,U+1EF2-1EF9,U+2020,U+2113';
  const FACES = [['400', 'normal'], ['400', 'italic'], ['600', 'normal'], ['700', 'normal'], ['700', 'italic']].map(([w, st]) => [['latin', LATIN], ['latin-ext', LATIN_EXT]]
    .map(([set, range]) => "@font-face{font-family:Literata;font-weight:" + w + ';font-style:' + st + ";src:url(fonts/literata-" + set + '-' + w + '-' + st + ".woff2) format('woff2');unicode-range:" + range + '}').join('')).join('');
  document.head.appendChild(el('style', { textContent: FACES }));
  const ORNAMENT = c => "url(\"data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="72" height="10"><path d="M0 5h27M45 5h27" stroke="' + c + '" stroke-width="1.5"/><path d="M36 1l4 4-4 4-4-4z" fill="' + c + '"/></svg>') + "\")";
  const SVG = 'http://www.w3.org/2000/svg';

  async function openEpub() {
    const epub = await B.epubOpen(source());
    const blobs = new Map();
    const blobUrl = async path => {
      if (!blobs.has(path)) blobs.set(path, URL.createObjectURL(new Blob([await epub.read(path)], { type: B.mimeOf(path) })));
      return blobs.get(path);
    };
    // Longueur approximative de chaque chapitre (pour la barre de progression).
    const lengths = [];
    for (let i = 0; i < epub.spine.length; i++) {
      const raw = await epub.text(epub.spine[i].path);
      lengths.push(Math.max(1, raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').length));
      if (i % 20 === 19) say(T('Ouverture…'));
    }
    // Le titre du chapitre : celui de la table des matières (un chapitre coupé en plusieurs fichiers garde le sien).
    const titleOf = n => { for (let i = n; i >= 0; i--) { const t = epub.toc[epub.spine[i].path]; if (t) return t; } return ''; };
    const lang = /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(epub.lang || '') ? epub.lang : 'fr';

    const frame = el('iframe', { title: epub.title || info.title });
    frame.setAttribute('sandbox', 'allow-same-origin');
    const sheet = side => el('div', { className: 'sheet ' + side }, el('div', { className: 'running' }), el('div', { className: 'folio' }));
    const left = sheet('left'), right = sheet('right');
    for (const x of [left, right]) { x.setAttribute('aria-hidden', 'true'); for (const t of x.children) t.setAttribute('data-notr', ''); }
    const ribbon = document.createElementNS(SVG, 'svg');
    ribbon.setAttribute('class', 'ribbon'); ribbon.setAttribute('viewBox', '0 0 30 96'); ribbon.setAttribute('preserveAspectRatio', 'none'); ribbon.setAttribute('aria-hidden', 'true');
    const tail = document.createElementNS(SVG, 'path'); tail.setAttribute('d', 'M0 0h30v96L15 80 0 96z'); ribbon.appendChild(tail);
    ribbon.style.display = 'none';
    const bookEl = el('div', { className: 'book' }, left, right, frame);
    bookEl.appendChild(ribbon);
    const arrow = (dir, label, text) => { const b = el('button', { type: 'button', className: 'turn', textContent: text }); b.setAttribute('aria-label', label); b.onclick = () => step(dir); return b; };
    stage.replaceChildren(arrow(-1, 'Page précédente', '‹'), bookEl, arrow(1, 'Page suivante', '›'));

    let ch = 0, nodes = [], inked = [], full = '', loaded = -1, g = null, spread = 0, spreads = 1, columns = 1;
    let anchor = null;   // le caractère à garder à l'écran (après un changement de taille), jusqu'à la page suivante

    // ----- la mise en page : deux pages côte à côte sur un grand écran, une seule sur un petit -----
    function geometry() {
      const W = stage.clientWidth, H = stage.clientHeight, tv = !!info.tv;
      const bleed = !tv && phone();
      let w, h, n = 1, k = 1;
      if (bleed) { w = W; h = H; n = W >= 700 && W > H * 1.5 ? 2 : 1; }   // téléphone couché : deux pages
      else {
        const availW = W - (tv || touch() ? 32 : 224), availH = H - (tv ? 16 : 24);
        const baseW = tv ? 1300 : 1160, baseH = tv ? 764 : 756;
        n = availW >= 720 && availW > availH ? 2 : 1;
        if (n === 2) {
          k = Math.max(1, Math.min(tv ? 1.7 : 1.4, availW / baseW, availH / baseH));
          w = Math.min(Math.round(baseW * k), availW); h = Math.min(Math.round(baseH * k), availH);
        } else { w = Math.min(640, availW); h = availH; }
      }
      const page = Math.floor(w / n);
      const margin = bleed ? 30 : Math.min(Math.round((tv ? 74 : 66) * k), Math.floor(page * 0.13));
      const top = bleed ? 10 : Math.round((tv ? 44 : 90) * k), bottom = bleed ? 10 : Math.round((tv ? 28 : 56) * k);
      const size = textSize || (tv ? 21 : 17);
      return { w: page * n, h, n, page, margin, top, textH: Math.max(80, h - top - bottom), font: Math.round(size * k * 10) / 10, k, bleed };
    }
    const css = () => {
      const c = AMBIANCES[ambiance], accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#a78bfa';
      return FACES + 'html,body{margin:0;padding:0;height:100%;overflow:hidden;background:transparent}'
        + 'body{color:' + c.ink + ';font-family:Literata,Georgia,"Noto Serif",serif;font-size:' + g.font + 'px;line-height:1.62;overflow-wrap:break-word;hyphens:auto}'
        + '#omni-flow{box-sizing:border-box;width:' + g.w + 'px;height:100%;padding:0 ' + g.margin + 'px;column-count:' + g.n + ';column-gap:' + (2 * g.margin) + 'px;column-fill:auto;orphans:2;widows:2}'
        + 'p{margin:0;text-indent:1.4em;text-align:justify}'
        + 'h1,h2,h3,h4,h5,h6{text-align:center;font-weight:600;line-height:1.22;margin:.9em 0 .5em;hyphens:manual;break-after:avoid}h1{font-size:2em}h2{font-size:1.6em}h3{font-size:1.25em}'
        + '.omni-head{margin-top:.6em!important;text-indent:0;text-align:center}p.omni-head{font-size:1.5em;font-weight:600;line-height:1.25}'
        + '.omni-head.omni-kicker{font-size:.9em;font-weight:400;font-style:italic;color:' + c.muted + ';margin-bottom:0!important}.omni-kicker+.omni-head{margin-top:.2em!important}'
        + '.omni-head-end{margin-bottom:1.7em!important}.omni-head-end::after{content:"";display:block;width:72px;height:10px;margin:14px auto 0;background:' + ORNAMENT('#8b6fe8') + ' center no-repeat}'
        + 'h1+p,h2+p,h3+p,h4+p,hr+p,.omni-head-end+p,.omni-first{text-indent:0}'
        + '.omni-first::first-letter{float:left;font-size:3.4em;line-height:.9;padding:5px 8px 0 0;color:' + c.cap + '}'
        + 'blockquote{margin:.8em 1.4em;font-style:italic}ul,ol{margin:.6em 0;padding-left:1.6em}figure{margin:.8em 0;text-align:center}'
        + 'hr{border:0;width:72px;height:10px;margin:1.2em auto;background:' + ORNAMENT('#8b6fe8') + ' center no-repeat}'
        + 'img,svg,image{max-width:100%;max-height:' + g.textH + 'px;break-inside:avoid}img{display:block;height:auto;margin:.4em auto;text-indent:0}'
        + 'table{max-width:100%;margin:0 auto}pre{white-space:pre-wrap}a{color:' + c.cap + ';cursor:pointer;text-decoration:underline}'
        + '::highlight(mark){background-color:color-mix(in srgb,' + accent + ' 42%,transparent)}';
    };
    function arrange() {
      bookEl.style.width = g.w + 'px';
      bookEl.style.height = g.h + 'px';
      bookEl.style.setProperty('--k', String(g.k));
      bookEl.classList.toggle('single', g.n === 1);
      bookEl.classList.toggle('bleed', g.bleed);
      Object.assign(frame.style, { top: g.top + 'px', width: g.w + 'px', height: g.textH + 'px' });
      const d = frame.contentDocument;
      const style = d && d.getElementById('omni-style');
      if (style) style.textContent = css();
    }

    // ----- le chapitre -----
    // Le début d'un chapitre (ses titres) est mis en valeur, et le premier paragraphe reçoit une lettrine.
    function dressOpening(body) {
      const head = x => /^h[1-6]$/i.test(x.localName) || (x.localName === 'p' && /(title|titre|heading|chapter-?(num|title))/i.test(x.getAttribute('class') || '') && x.textContent.trim().length < 100);
      const heads = [];
      let first = null;
      for (const x of body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,img,image,blockquote,ul,ol,table,pre')) {
        const text = x.textContent.trim();
        if (!text && !/^(img|image)$/i.test(x.localName)) continue;
        if (head(x)) { heads.push(x); continue; }
        first = x;
        break;
      }
      if (!heads.length) return;
      for (const x of heads) x.classList.add('omni-head');
      // « Chapitre 3 » devant son titre : en petit, au-dessus du titre (maquette).
      for (const x of heads.slice(0, -1)) if (/^((chapitre|chapter|partie|part|livre|book|tome)\b.{0,20}|[ivxlc]+|\d{1,3})$/i.test(x.textContent.trim())) x.classList.add('omni-kicker');
      heads[heads.length - 1].classList.add('omni-head-end');
      const text = first && first.localName === 'p' ? first.textContent.trim() : '';
      if (text.length >= 80 && /^\p{L}/u.test(text)) first.classList.add('omni-first');
    }
    async function chapterHtml(n) {
      const path = epub.spine[n].path;
      const raw = await epub.text(path);
      let doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
      if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(raw, 'text/html');
      for (const x of Array.from(doc.querySelectorAll(DROP))) x.remove();
      for (const x of Array.from(doc.querySelectorAll('*'))) {
        for (const a of Array.from(x.attributes)) if (/^on/i.test(a.name) || a.name === 'style' || /^\s*javascript:/i.test(a.value)) x.removeAttributeNode(a);
        const tag = x.localName.toLowerCase();
        if (tag === 'img' || tag === 'image') {
          const attr = tag === 'img' ? 'src' : (x.hasAttribute('href') ? 'href' : 'xlink:href');
          const ref = x.getAttribute(attr) || x.getAttributeNS('http://www.w3.org/1999/xlink', 'href') || '';
          const target = ref && !/^[a-z]+:/i.test(ref) ? B.resolvePath(path, ref) : '';
          x.removeAttribute('src'); x.removeAttribute('srcset'); x.removeAttribute('href'); x.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
          if (target && epub.has(target)) {
            const url = await blobUrl(target);
            if (tag === 'img') x.setAttribute('src', url); else x.setAttribute('href', url);
          }
        }
        if (tag === 'a') {
          const ref = x.getAttribute('href') || '';
          x.removeAttribute('href');
          if (ref && !/^[a-z]+:/i.test(ref)) x.setAttribute('data-go', ref);
        }
      }
      const body = doc.querySelector('body');
      if (!body) return '';
      dressOpening(body);
      return body.innerHTML;
    }
    const wait = (p, ms) => Promise.race([p, new Promise(resolve => setTimeout(resolve, ms))]);
    async function load(n) {
      ch = Math.max(0, Math.min(epub.spine.length - 1, n));
      const html = await chapterHtml(ch);
      g = geometry();
      arrange();
      await new Promise(resolve => {
        frame.onload = () => resolve();
        frame.srcdoc = '<!doctype html><html lang="' + lang + '"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src blob: data:; font-src \'self\'; style-src \'unsafe-inline\'"><style id="omni-style">' + css() + '</style></head><body><div id="omni-flow">' + html + '</div></body></html>';
      });
      const d = frame.contentDocument;
      // Compter les pages une fois la police et les images en place.
      await wait(Promise.all(['400 16px Literata', 'italic 400 16px Literata', '600 16px Literata', '700 16px Literata'].map(f => d.fonts.load(f).catch(() => null))), 3000);
      await wait(Promise.all(Array.from(d.images).map(i => i.decode().catch(() => null))), 4000);
      loaded = ch;
      index();
      wire();
      measure();
      show(0);
      paintMarked();
    }
    // La suite des textes du chapitre : position d'un caractère = sa place dans « full » (les paragraphes sont séparés par un retour à la ligne).
    function index() {
      const d = frame.contentDocument;
      const walker = d.createTreeWalker(d.body, NodeFilter.SHOW_TEXT);
      nodes = []; full = '';
      let block = null, node;
      while ((node = walker.nextNode())) {
        if (!node.data) continue;
        let b = node.parentElement;
        while (b && !BLOCK.test(b.localName)) b = b.parentElement;
        if (block && b !== block && full && !full.endsWith('\n')) full += '\n';
        block = b;
        nodes.push({ node, start: full.length });
        full += node.data;
      }
      inked = nodes.filter(x => /\S/.test(x.node.data));
    }

    // ----- les pages -----
    const flow = () => frame.contentDocument.getElementById('omni-flow');
    function measure() {
      const d = frame.contentDocument, box = flow(), from = box.getBoundingClientRect().left;
      const r = d.createRange();
      r.selectNodeContents(box);
      let end = from;
      for (const x of r.getClientRects()) if (x.width && x.right > end) end = x.right;
      columns = Math.max(1, Math.floor((end - from - 1) / g.page) + 1);
      spreads = Math.ceil(columns / g.n);
    }
    function locate(off) {
      if (!nodes.length) return null;
      let lo = 0, hi = nodes.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid].start <= off) lo = mid; else hi = mid - 1; }
      return { index: lo, node: nodes[lo].node, at: Math.max(0, Math.min(nodes[lo].node.length, off - nodes[lo].start)) };
    }
    // La colonne (la page) du premier caractère dessiné à partir de « at » ; null s'il n'y en a plus dans ce texte.
    function columnOf(node, at, from) {
      const r = frame.contentDocument.createRange();
      for (let i = at; i < node.length; i++) {
        r.setStart(node, i); r.setEnd(node, i + 1);
        const x = r.getClientRects()[0];
        if (x && (x.width || x.height)) return Math.floor((x.left - from + 1) / g.page);
      }
      return null;
    }
    // La place du premier caractère de la page « target ».
    function offsetOfColumn(target) {
      if (target <= 0 || !inked.length) return 0;
      const from = flow().getBoundingClientRect().left;
      const lastColumn = node => {
        const r = frame.contentDocument.createRange();
        r.selectNodeContents(node);
        const all = r.getClientRects();
        return all.length ? Math.floor((all[all.length - 1].left - from + 1) / g.page) : -1;
      };
      let lo = 0, hi = inked.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (lastColumn(inked[mid].node) >= target) hi = mid; else lo = mid + 1; }
      const { node, start } = inked[lo];
      let a = 0, b = node.length;
      while (a < b) { const m = (a + b) >> 1, c = columnOf(node, m, from); if (c === null || c >= target) b = m; else a = m + 1; }
      return start + a;
    }
    const topOffset = () => offsetOfColumn(spread * g.n);
    const keptOffset = () => (anchor !== null ? anchor : topOffset());
    function show(n) {
      anchor = null;
      spread = Math.max(0, Math.min(spreads - 1, n));
      flow().style.transform = 'translateX(' + (-spread * g.w) + 'px)';
      dressSheets();
    }
    function showOffset(off) {
      if (!off || off <= 0 || !nodes.length) { show(0); return; }
      const at = locate(off), from = flow().getBoundingClientRect().left;
      let col = columnOf(at.node, at.at, from);
      for (let i = at.index + 1; col === null && i < nodes.length; i++) col = columnOf(nodes[i].node, 0, from);
      show(col === null ? spreads - 1 : Math.floor(col / g.n));
      anchor = off;
    }
    function dressSheets() {
      const chapter = titleOf(ch), first = spread * g.n + 1;
      left.firstChild.textContent = g.n === 2 ? info.title : chapter || info.title;
      right.firstChild.textContent = chapter;
      left.lastChild.textContent = String(first);
      right.lastChild.textContent = first + 1 <= columns ? String(first + 1) : '';
      // Le ruban : un marque-page sur ce qui est à l'écran.
      let on = false;
      const here = marks.filter(m => m.ch === ch);
      if (here.length && full.length) {
        const from = topOffset(), to = spread + 1 < spreads ? offsetOfColumn((spread + 1) * g.n) : Infinity;
        on = here.some(m => (m.off || 0) < to && B.sentenceAt(full, m.off || 0).end > from);
      }
      ribbon.style.display = on ? '' : 'none';
    }
    // 2.0.3 (demandé) : les phrases en marque-page restent surlignées, pour retrouver la ligne exacte.
    function paintMarked() {
      const w = frame.contentWindow, d = frame.contentDocument;
      if (!w || !d || !w.CSS || !w.CSS.highlights || !w.Highlight) return;
      const ranges = [];
      for (const m of marks) {
        if (m.ch !== ch || !full.length) continue;
        const s = B.sentenceAt(full, m.off || 0);
        const a = locate(s.start), b = locate(Math.max(s.start, s.end));
        if (!a || !b) continue;
        const r = d.createRange();
        r.setStart(a.node, a.at); r.setEnd(b.node, b.at);
        ranges.push(r);
      }
      if (ranges.length) w.CSS.highlights.set('mark', new w.Highlight(...ranges));
      else w.CSS.highlights.delete('mark');
    }
    function offsetAt(x, y) {
      const d = frame.contentDocument;
      const pos = d.caretRangeFromPoint ? d.caretRangeFromPoint(x, y) : null;
      if (!pos) return topOffset();
      const found = nodes.find(n => n.node === pos.startContainer);
      return found ? found.start + pos.startOffset : topOffset();
    }
    let wheelAt = 0;
    function wheel(e) {
      if (e.ctrlKey || Math.abs(e.deltaY) < 8 || Date.now() - wheelAt < 300) return;
      wheelAt = Date.now();
      step(e.deltaY > 0 ? 1 : -1);
    }
    function wire() {
      const d = frame.contentDocument;
      d.addEventListener('keydown', onKeyDown);
      d.addEventListener('wheel', wheel, { passive: true });
      swipes(d);
      d.addEventListener('click', e => {
        closeTools();
        const link = e.target.closest ? e.target.closest('a[data-go]') : null;
        if (link && !marking) {
          e.preventDefault();
          const ref = link.getAttribute('data-go');
          const path = ref.startsWith('#') ? epub.spine[ch].path : B.resolvePath(epub.spine[ch].path, ref);
          const n = epub.spine.findIndex(x => x.path === path);
          const hash = ref.split('#')[1];
          if (n < 0) return;
          (n === loaded ? Promise.resolve() : load(n)).then(() => {
            const t = hash && frame.contentDocument.getElementById(hash);
            if (t) show(Math.floor(Math.floor((t.getBoundingClientRect().left - flow().getBoundingClientRect().left + 1) / g.page) / g.n));
            else show(0);
            changed();
          });
          return;
        }
        const r = frame.getBoundingClientRect();
        onTap(e.clientX + r.left, e.clientY + r.top);
      });
    }
    function relayout() {
      if (loaded < 0) return;
      const next = geometry();
      if (JSON.stringify(next) === JSON.stringify(g)) return;
      const off = keptOffset();
      g = next;
      arrange();
      measure();
      showOffset(off);
    }
    stage.addEventListener('wheel', wheel, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(() => { if (loaded >= 0) { relayout(); paint(); } }).observe(stage);

    const whole = () => lengths.reduce((a, b) => a + b, 0);
    const api = {
      open: async () => {},
      resize: relayout,
      restyle: () => { if (loaded >= 0) arrange(); },
      refresh: () => { if (loaded >= 0) { dressSheets(); paintMarked(); } },
      go: async p => {
        const n = p && typeof p.ch === 'number' ? p.ch : 0;
        if (n !== loaded) await load(n);
        showOffset(p && p.off ? p.off : 0);
      },
      next: async () => {
        if (spread + 1 < spreads) { show(spread + 1); return true; }
        if (ch + 1 >= epub.spine.length) return false;
        await load(ch + 1);
        return true;
      },
      prev: async () => {
        if (spread > 0) { show(spread - 1); return true; }
        if (ch <= 0) return false;
        await load(ch - 1);
        show(spreads - 1);
        return true;
      },
      pos: () => ({ ch, off: loaded >= 0 ? keptOffset() : 0 }),
      ratio: () => {
        const before = lengths.slice(0, ch).reduce((a, b) => a + b, 0);
        const inside = full.length ? (spread === spreads - 1 && ch === epub.spine.length - 1 ? 1 : Math.min(1, topOffset() / full.length)) : 0;
        return Math.max(0, Math.min(1, (before + lengths[ch] * inside) / whole()));
      },
      label: () => titleOf(ch) || T('Chapitre {n} / {t}', { n: ch + 1, t: epub.spine.length }),
      titleOf: n => titleOf(Math.max(0, Math.min(epub.spine.length - 1, n))),
      pageLabel: () => T('p. {n}', { n: g ? spread * g.n + 1 : 1 }),
      jump: async r => {
        let want = r * whole(), n = 0;
        while (n < lengths.length - 1 && want > lengths[n]) { want -= lengths[n]; n++; }
        await load(n);
        showOffset(Math.round(full.length * Math.min(1, want / lengths[n])));
      },
      zoom: d => {
        const tv = !!info.tv;
        textSize = Math.max(13, Math.min(35, (textSize || (tv ? 21 : 17)) + (d > 0 ? 2 : -2)));
        relayout();
      },
      mark: async (x, y) => {
        let off;
        if (x === undefined) {
          // La page entière : la première phrase qui commence sur cette page.
          off = topOffset();
          const s = B.sentenceAt(full, off);
          const end = spread + 1 < spreads ? offsetOfColumn((spread + 1) * g.n) : full.length;
          if (s.start < off && s.end + 1 < end) off = s.end + 1;
          // Sur la page d'ouverture : pas le titre du chapitre, mais la première phrase du texte.
          const inHead = x => !!(x.node.parentElement && x.node.parentElement.closest('h1,h2,h3,h4,h5,h6,.omni-head'));
          const at = inked.findIndex(x => off < x.start + x.node.data.length);
          if (at >= 0 && inHead(inked[at])) { const body = inked.slice(at).find(x => !inHead(x)); if (body && body.start < end) off = body.start; }
        } else { const r = frame.getBoundingClientRect(); off = offsetAt(x - r.left, y - r.top); }
        const s = B.sentenceAt(full, off);
        return { ch, off: s.start, text: s.text };
      },
      cover: async () => (epub.cover ? shrink(new Blob([await epub.read(epub.cover)], { type: B.mimeOf(epub.cover) })) : null),
      click: 'inside'
    };
    return api;
  }

  // ---------- l'écran ----------
  function paint() {
    if (!book) return;
    const r = book.ratio();
    $('where').textContent = book.label() + ' · ' + Math.round(r * 100) + ' %';
    if (book.pageLabel) {   // EPUB : le chapitre (ou la page, sur un petit écran) et le pourcentage sous la page
      $('chap').textContent = document.body.classList.contains('phone') ? book.pageLabel() : book.label();
      $('pct').textContent = Math.round(r * 100) + ' %';
    }
    $('progress').firstElementChild.style.width = (r * 100) + '%';
    $('progress').setAttribute('aria-valuenow', String(Math.round(r * 100)));
  }
  function changed() {
    paint();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 700);
  }
  function save() {
    clearTimeout(saveTimer);
    if (book) host.save(book.pos(), book.ratio());
  }
  let busy = false;
  async function step(dir) {
    if (!book || busy) return;
    busy = true;
    try { await (dir > 0 ? book.next() : book.prev()); changed(); } catch (e) { fail(e && e.code); }
    busy = false;
  }

  function setMarking(on) {
    marking = on;
    $('mark-banner').hidden = !on;
    $('mark').classList.toggle('on', on);
  }
  async function addMark(x, y) {
    setMarking(false);
    const m = await book.mark(x, y);
    const saved = await host.mark(Object.assign({ ratio: book.ratio() }, m));
    if (saved) marks.push(saved);
    if (book.refresh) book.refresh();
    say(m.text ? T('Marque-page ajouté : {text}', { text: '« ' + m.text.slice(0, 80) + (m.text.length > 80 ? '…' : '') + ' »' }) : T('Marque-page ajouté.'), true);
    setTimeout(() => say(''), 2200);
    paintMarks();
  }
  // Glisser le doigt de côté tourne la page (écrans tactiles).
  function swipes(target) {
    let start = null;
    target.addEventListener('touchstart', e => { start = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
    target.addEventListener('touchend', e => {
      const at = start;
      start = null;
      if (!at || marking || (book && book.zoomed && book.zoomed())) return;
      const dx = e.changedTouches[0].clientX - at.x, dy = e.changedTouches[0].clientY - at.y;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy) && Date.now() - at.t < 700) step(dx < 0 ? 1 : -1);
    }, { passive: true });
  }
  // Un toucher sur la page : en mode « marque-page », la phrase touchée ; sinon les bords tournent la page, le milieu cache les barres.
  function onTap(x, y) {
    if (!book) return;
    if (marking) { addMark(x, y); return; }
    const r = stage.getBoundingClientRect();
    const part = (x - r.left) / r.width;
    if (part < 0.28) step(-1);
    else if (part > 0.72) step(1);
    else if (!info.tv) document.body.classList.toggle('plain');
  }

  function paintMarks() {
    const list = $('list');
    const sorted = marks.slice().sort((a, b) => (a.ratio || 0) - (b.ratio || 0));
    if (!sorted.length) { list.replaceChildren(el('p', { className: 'empty' }, T('Aucun marque-page. Appuie sur « Marquer », puis touche une phrase.'))); return; }
    list.replaceChildren(...sorted.map(m => {
      const where = m.page !== undefined ? T('Page {n}', { n: m.page + 1 }) : (book && book.titleOf && book.titleOf(m.ch || 0)) || T('Chapitre {n}', { n: (m.ch || 0) + 1 });
      const label = el('button', { type: 'button', className: 'go' });
      const text = el('span', null, m.text || where);
      text.setAttribute('data-notr', '');
      label.append(text, el('small', null, where + ' · ' + Math.round((m.ratio || 0) * 100) + ' %'));
      label.onclick = async () => { togglePanel(false); await book.go(m); changed(); };
      const del = el('button', { type: 'button', title: T('Retirer ce marque-page') }, '✕');
      del.onclick = async () => { await host.unmark(m.id); marks = marks.filter(x => x.id !== m.id); paintMarks(); if (book && book.refresh) book.refresh(); };
      return el('div', { className: 'mark-row' }, label, del);
    }));
  }
  function togglePanel(show) {
    const open = show === undefined ? $('panel').hidden : show;
    $('panel').hidden = !open;
    if (open) { closeTools(); setMarking(false); paintMarks(); select($('list').querySelector('button') || $('panel-close')); }
    else stage.focus();
  }
  // À la manette, la page du livre n'a pas la main (voir host.js) : le bouton choisi est encadré par nous-mêmes.
  let chosen = null;
  function select(button) {
    if (chosen) chosen.classList.remove('padsel');
    chosen = button;
    if (info && info.tv) button.classList.add('padsel');
    button.focus();
  }
  // Sur un petit écran : « Aa » ouvre les réglages de lecture.
  function closeTools() {
    $('tools').classList.remove('open');
    $('aa').setAttribute('aria-expanded', 'false');
  }

  function close() {
    save();
    host.close();
  }
  window.omniBookSave = save;   // Omni le demande avant de fermer la page (la dernière place est alors gardée)

  function onKeyDown(e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.target && e.target.matches && e.target.matches('input')) return;
    const k = { ArrowRight: 'right', PageDown: 'right', ' ': 'right', ArrowLeft: 'left', PageUp: 'left', ArrowUp: 'up', ArrowDown: 'down', Escape: 'back', '+': 'zoomin', '-': 'zoomout', m: 'x', M: 'x', l: 'y', L: 'y' }[e.key];
    if (!k) return;
    e.preventDefault();
    key(k);
  }
  // Touches du clavier et de la manette (mode console).
  function key(k, value) {
    if (!$('panel').hidden) {
      if (k === 'back' || k === 'y') { togglePanel(false); return; }
      const items = Array.from($('panel').querySelectorAll('button'));
      let i = items.indexOf(chosen && items.includes(chosen) ? chosen : document.activeElement);
      if (k === 'up' || k === 'left') i = Math.max(0, i - 1);
      else if (k === 'down' || k === 'right') i = Math.min(items.length - 1, i + 1);
      else if (k === 'ok' && items[i]) { items[i].click(); return; }
      if (items[i]) select(items[i]);
      return;
    }
    if (k === 'back') { if ($('tools').classList.contains('open')) closeTools(); else if (marking) setMarking(false); else close(); return; }
    if (!book) return;
    if (k === 'left' || k === 'lb') step(-1);
    else if (k === 'right' || k === 'rb') step(1);
    else if (info.format === 'epub' && (k === 'up' || k === 'down')) turnAmbiance(k === 'up' ? -1 : 1);
    else if (k === 'up' || k === 'down') scrollBy(k === 'up' ? -160 : 160);
    else if (k === 'scroll') { if (info.format !== 'epub') scrollBy(value || 0); }
    else if (k === 'x') addMark();
    else if (k === 'ok') { if (marking) addMark(); else step(1); }
    else if (k === 'y') togglePanel(true);
    else if (k === 'lt' || k === 'zoomout') { book.zoom(-1); changed(); }
    else if (k === 'rt' || k === 'zoomin') { book.zoom(1); changed(); }
  }
  function scrollBy(dy) {
    stage.scrollTop += dy;
    changed();
  }

  function applyLook(look) {
    for (const [k, v] of Object.entries(look.vars || {})) if (/^--[a-z0-9-]+$/.test(k) && v) document.documentElement.style.setProperty(k, v);
    if (look.font) document.body.style.fontFamily = look.font;
    if (live && look.lang) live.setLang(look.lang);
    document.body.classList.toggle('tv', !!look.tv);
    if (info) info.tv = !!look.tv;
    shape();
    const keys = $('keys');
    keys.hidden = !look.tv;
    if (look.tv) {
      const g = Object.assign({ lb: 'LB', rb: 'RB', x: 'X', y: 'Y', back: 'B', lt: 'LT', rt: 'RT', ud: '▲ ▼' }, look.keys || {});
      if (look.keys && look.keys.scroll && look.keys.scroll !== 'Stick') Object.assign(g, { x: 'M', lt: '−', rt: '+', ud: '↑ ↓' });   // au clavier
      const hint = (ks, label) => el('span', null, ...[].concat(ks).map(k => el('b', null, k)), T(label));
      const epub = info && info.format === 'epub';
      keys.replaceChildren(hint('◀ ▶', 'Tourner la page'), ...(epub ? [hint(g.ud, 'Papier, Sépia, Nuit')] : []), hint([g.lt, g.rt], epub ? 'Taille du texte' : 'Zoom'),
        hint(g.x, 'Marque-page'), hint(g.y, 'Mes marque-pages'), hint(g.back, 'Fermer'));
    }
    if (book && book.restyle) { book.restyle(); book.resize(); paint(); }
  }

  $('close').onclick = close;
  $('prev').onclick = () => step(-1);
  $('next').onclick = () => step(1);
  $('zoom-in').onclick = () => { if (book) { book.zoom(1); changed(); } };
  $('zoom-out').onclick = () => { if (book) { book.zoom(-1); changed(); } };
  $('mark').onclick = () => {
    if (!book) return;
    if (book.click === null && info.format !== 'pdf') { addMark(); return; }   // bande dessinée : la page entière
    setMarking(!marking);
  };
  $('mark-page').onclick = () => addMark();
  $('mark-cancel').onclick = () => setMarking(false);
  $('marks').onclick = () => togglePanel();
  $('panel-close').onclick = () => togglePanel(false);
  for (const b of document.querySelectorAll('#amb button')) b.onclick = () => setAmbiance(b.dataset.amb, true);
  $('aa').onclick = () => { const open = !$('tools').classList.contains('open'); $('tools').classList.toggle('open', open); $('aa').setAttribute('aria-expanded', String(open)); };
  $('light').oninput = e => { const n = Number(e.target.value); stage.style.filter = n < 100 ? 'brightness(' + n + '%)' : ''; host.light(n); };
  $('progress').onclick = async e => {
    if (!book) return;
    const r = $('progress').getBoundingClientRect();
    await book.jump(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
    changed();
  };
  stage.addEventListener('click', e => { closeTools(); if (e.target === frameOf() || (e.target.closest && e.target.closest('button'))) return; onTap(e.clientX, e.clientY); });
  const frameOf = () => stage.querySelector('iframe');
  stage.addEventListener('scroll', () => { if (book && book.pos().page !== undefined) paint(); }, { passive: true });
  document.addEventListener('keydown', onKeyDown);
  swipes(stage);
  window.addEventListener('resize', () => { shape(); if (book) book.resize(); });
  window.addEventListener('pagehide', save);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });

  async function start() {
    say(T('Ouverture…'));
    info = await host.open();
    if (!info) { fail('damaged'); return; }
    if (info.format === 'epub') {
      document.body.classList.add('epub');
      for (const id of ['amb', 'aa', 'chap', 'pct']) $(id).hidden = false;
      setAmbiance(info.ambiance || (info.tv ? 'nuit' : 'papier'), false);
    }
    applyLook(info);
    if (host.onLook) host.onLook(applyLook);
    host.onKey(key);
    $('title').textContent = info.title;
    document.title = info.title;
    marks = Array.isArray(info.marks) ? info.marks.slice() : [];
    const light = Math.max(20, Math.min(100, Number(info.light) || 100));
    $('light').value = String(light);
    if (light < 100) stage.style.filter = 'brightness(' + light + '%)';
    try {
      book = info.format === 'pdf' ? await openPdf() : info.format === 'epub' ? await openEpub() : info.format === 'cbr' ? await openRarComic() : await openZipComic();
      await book.open();
      if (info.format === 'cbz' || info.format === 'cbr') $('zoom-in').title = $('zoom-out').title = '';
      say(T('Ouverture…'));
      await book.go(info.pos || null);
      say('');
      paint();
      stage.focus();
      sendCover();
    } catch (e) {
      book = null;
      fail(e && e.code);
      if (!e || !e.code) console.error(e);
    }
  }
  start();
})();
