'use strict';
// Omni pour Android, ajouté dans la page de la roue : enregistrer passe par le choix de fichier d'Android
// (une page dans une application ne peut pas « télécharger » toute seule), et les listes à choisir s'ouvrent
// dans un panneau d'Omni au lieu de la fenêtre grise d'Android.
(function () {
  const R = window.OmniRoue;
  if (!R || R.mode !== 'mobile') return;
  const say = toast;
  toast = function (message, ...rest) { return say(String(message).replace(/^Enregistré dans « Sauvegarde » : /, 'Enregistré : '), ...rest); };
  const keep = wsWrite;
  wsWrite = async function (folder, name, content) {
    if (folder === 'BackUp') return keep.apply(this, arguments);
    const r = await R.ask('write', { folder, name, content });
    if (r.cancel) { const e = new Error('annulé'); e.name = 'AbortError'; throw e; }
    return r.ok ? r.name : null;
  };
  saveBlob = function (name, content) {
    R.ask('write', { folder: 'Sauvegarde', name, content }).then(r => say(r.ok ? 'Fichier enregistré' : 'Enregistrement annulé', r.ok ? 'check' : 'download'));
  };
  downloadFile = async function () { saveBlob('mes_roues.html', buildHtml()); };
  const copyImage = $('shareCopyImg');   // le téléphone ne sait pas copier une image d'ici : « Enregistrer » reste
  if (copyImage) copyImage.style.display = 'none';
  const share = renderShare;
  renderShare = async function () { await share.apply(this, arguments); $('shareNote').textContent = 'Android te demande où ranger l\'image.'; };
  const where = 'Android te demande où ranger le fichier.';
  const info = () => { $('wsInfo').textContent = where; };
  wsInfo = (function (original) { return function () { original.apply(this, arguments); info(); }; })(wsInfo);
  info();
  const dialog = openSaveDlg;
  openSaveDlg = function () { dialog.apply(this, arguments); $('saveNote').textContent = where; };

  // ---------- 0.0.5 (demandé) : les fenêtres du bas, aux couleurs d'Omni ----------
  const style = document.createElement('style');
  style.textContent = `
select { pointer-events: none; }
dialog.om-sheet { position: fixed; top: auto; bottom: 0; left: 0; right: 0; margin: 0 auto; width: 100%; max-width: 560px; max-height: 88vh; padding: 0; border: 1px solid var(--line2); border-bottom: 0; border-radius: 24px 24px 0 0; background: var(--panel); color: var(--text); overflow-y: auto; overscroll-behavior: contain; font-family: Inter, system-ui, sans-serif; box-shadow: 0 -14px 44px #000b; }
dialog.om-sheet[open] { animation: om-up .24s cubic-bezier(.2,.8,.2,1); }
dialog.om-sheet::backdrop { background: rgba(4,4,10,.66); }
.om-in { display: flex; flex-direction: column; gap: 10px; padding: 8px 14px calc(var(--sab) + 16px); outline: 0; }
.om-grab { display: block; flex: none; width: 42px; height: 4px; border-radius: 2px; background: #4b4b66; align-self: center; }
.om-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.om-head h3 { margin: 0; font: 700 21px/28px Outfit, Inter, sans-serif; color: var(--text); }
.om-x { flex: none; width: 44px; height: 44px; border-radius: 22px; border: 0; background: var(--panel2); color: var(--text); display: flex; align-items: center; justify-content: center; padding: 0; cursor: pointer; }
.om-x .ic { width: 20px; height: 20px; }
.om-line { display: block; flex: none; height: 2px; border-radius: 1px; background: linear-gradient(90deg, #00f0ff, #a78bfa 55%, rgba(255,61,154,0)); }
.om-opts { display: flex; flex-direction: column; gap: 4px; }
.om-opt { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 48px; padding: 0 14px; border-radius: 14px; border: 1px solid transparent; background: transparent; color: var(--text); text-align: left; font: 16px Inter, system-ui, sans-serif; cursor: pointer; }
.om-opt > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.om-opt em { flex: none; font-style: normal; font-size: 13px; color: var(--muted); }
.om-opt.on { background: rgba(167,139,250,.16); border-color: rgba(167,139,250,.55); font-weight: 700; }
.om-opt svg { flex: none; }
.om-group { padding: 10px 14px 2px; font-size: 11px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
@keyframes om-up { from { transform: translateY(70px); opacity: .2; } }
@media (prefers-reduced-motion: reduce) { dialog.om-sheet[open] { animation: none; } }
`;
  document.head.append(style);

  const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let box = null;
  // Un panneau du bas : titre, croix, filet, puis le contenu. « Retour » le ferme, comme les autres fenêtres de la roue.
  window.omniSheet = function (title, content) {
    if (!box) {
      box = node('dialog', 'om-sheet');
      box.id = 'omSheet';
      box.addEventListener('click', e => { if (e.target === box) box.close(); });
      document.body.append(box);
    }
    if (box.open) box.close();
    const inner = node('div', 'om-in'), head = node('div', 'om-head'), x = node('button', 'om-x');
    inner.tabIndex = -1;
    inner.setAttribute('autofocus', '');
    x.type = 'button';
    x.setAttribute('aria-label', 'Fermer');
    x.innerHTML = ic('x');
    x.addEventListener('click', () => box.close());
    head.append(node('h3', '', title), x);
    inner.append(node('i', 'om-grab'), head, node('i', 'om-line'), ...content);
    box.replaceChildren(inner);
    box.setAttribute('aria-label', title);
    box.showModal();
    return box;
  };
  // Toucher dans ce panneau ne ferme pas la fenêtre « Style » ou « Règles » qui est dessous.
  window.addEventListener('pointerdown', e => { if (box && box.open && box.contains(e.target)) e.stopImmediatePropagation(); }, true);

  const ring = on => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">' + (on
    ? '<circle cx="12" cy="12" r="8.5" stroke="url(#omni-g)" stroke-width="2.6"/><circle cx="12" cy="12" r="3.2" fill="url(#omni-g)"/><circle cx="18" cy="6" r="2.4" fill="#fff"/>'
    : '<circle cx="12" cy="12" r="8.5" stroke="#77759a" stroke-width="2"/>') + '</svg>';

  function labelOf(select) {
    const field = select.closest('label, .field');
    if (!field) return select.getAttribute('aria-label') || 'Choisir';
    const text = [...field.childNodes].filter(n => n !== select && !(n.nodeType === 1 && n.querySelector && n.querySelector('select')))
      .map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    return text || select.getAttribute('aria-label') || 'Choisir';
  }
  window.omniPick = function (select, title) {
    const rows = [];
    const row = option => {
      const on = option.value === select.value;
      const b = node('button', on ? 'om-opt on' : 'om-opt');
      b.type = 'button';
      b.disabled = option.disabled;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(on));
      b.innerHTML = ring(on);
      b.append(node('span', '', option.textContent));
      b.addEventListener('click', () => {
        box.close();
        if (option.value === select.value) return;
        select.value = option.value;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      });
      return b;
    };
    for (const child of select.children) {
      if (child.tagName === 'OPTGROUP') { rows.push(node('div', 'om-group', child.label)); for (const o of child.children) rows.push(row(o)); }
      else if (!child.hidden) rows.push(row(child));
    }
    const list = node('div', 'om-opts');
    list.setAttribute('role', 'radiogroup');
    list.append(...rows);
    window.omniSheet(title || labelOf(select), [list]);
    const on = list.querySelector('.om-opt.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
  };

  // Les listes ne réagissent plus au doigt (pas de fenêtre grise) : on ouvre notre panneau à leur place.
  const under = (el, e) => { const r = el.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; };
  document.addEventListener('click', e => {
    const t = e.target;
    if (!(t instanceof Element) || t.closest('button, input, textarea, a')) return;
    let select = t.closest('select');
    if (!select) {
      const label = t.closest('label');
      select = label ? label.querySelector('select') : [...t.querySelectorAll('select')].find(s => under(s, e));
    }
    if (!select || select.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    window.omniPick(select);
  }, true);

  // 2.0.1 (demandé) : le son est activé. Sur certains appareils il se retrouvait coupé sans qu'on l'ait voulu : il est remis une seule fois,
  // puis ton choix (le bouton « Sons ») est gardé.
  document.addEventListener('DOMContentLoaded', () => {
    try {
      if (localStorage.getItem('omni_son_201')) return;
      localStorage.setItem('omni_son_201', '1');
      const sound = $('optSound');
      if (sound && !sound.checked) { sound.checked = true; onSettingsChange(); }
    } catch (e) { /* sans mémoire : le réglage reste tel quel */ }
  });
  // Certains appareils laissent le son « en pause » (au premier affichage, ou au retour dans l'application) : un toucher le réveille.
  window.addEventListener('pointerdown', () => { if ($('optSound').checked) initAudio(); }, true);
})();
