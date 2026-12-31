// Roue des choix dans Omni (1.1.2), avant la roue : la passerelle avec Omni et la langue.
// La roue tourne dans un cadre à part (omni-roue://) : elle n'a aucun accès au programme, elle ne peut que DEMANDER à Omni
// (écrire une sauvegarde, ouvrir son dossier, copier un texte ou une image, revenir en arrière).
(function () {
  'use strict';
  const q = new URLSearchParams(location.search);
  // « mobile » (1.4.2) : la roue dans Omni pour Android, avec sa présentation de téléphone.
  const mode = ['console', 'mobile'].includes(q.get('mode')) ? q.get('mode') : 'desktop';
  const lang = q.get('lang') === 'en-US' ? 'en-US' : 'fr';
  const host = window.parent && window.parent !== window ? window.parent : null;
  let seq = 0;
  const waiting = new Map();
  const handlers = [];

  function tell(t, data) { if (host) host.postMessage(Object.assign({ omniRoue: 1, t }, data || {}), '*'); }
  function ask(t, data) {
    return new Promise((resolve) => {
      if (!host) { resolve({ ok: false }); return; }
      const id = ++seq;
      waiting.set(id, resolve);
      tell(t, Object.assign({ id }, data || {}));
      // sur le téléphone, choisir où enregistrer peut prendre du temps
      setTimeout(() => { if (waiting.delete(id)) resolve({ ok: false }); }, t === 'write' && mode === 'mobile' ? 600000 : 30000);
    });
  }
  window.addEventListener('message', (e) => {
    const m = e.data;
    if (!host || e.source !== host || !m || m.omniRoue !== 1) return;
    if (m.t === 'reply') {
      const done = waiting.get(m.id);
      if (done) { waiting.delete(m.id); done(m.result || { ok: false }); }
      return;
    }
    for (const fn of handlers) fn(m);
  });

  // 1.1.8 (demandé) : en mode console, la roue est celle du bureau ; « omni-console » ajoute seulement ce qui sert à la manette.
  document.documentElement.classList.add('omni-embed', mode === 'mobile' ? 'omni-mobile' : 'omni-desktop');
  if (mode === 'console') document.documentElement.classList.add('omni-console');
  if (q.get('booster') === '1') document.documentElement.classList.add('omni-booster-only');   // 1.3.4 : la roue reste cachée

  // Les noms écrits par la personne (roues, dossiers, choix) ne sont jamais traduits.
  let userWords = null, userAt = 0;
  function isUserText(v) {
    const s = String(v || '').trim();
    if (!s || typeof wheelsDatabase === 'undefined') return false;   // « wheelsDatabase » : la base de la roue (script suivant)
    const now = Date.now();
    if (!userWords || now - userAt > 400) {
      userWords = new Set();
      userAt = now;
      try {
        for (const name of Object.keys(wheelsDatabase)) {
          for (const part of name.split(' / ')) userWords.add(part.trim());
          userWords.add(name);
          for (const line of wheelsDatabase[name] || []) userWords.add(String(line).replace(/\s*[[(][^\])]*[\])]\s*$/, '').trim());
        }
      } catch (e) { /* base pas encore lue */ }
      userWords.delete('Ma première roue');   // le nom donné par défaut : affiché dans la langue d'Omni (la roue, elle, garde son nom)
    }
    return userWords.has(s);
  }

  const I18N = window.OmniI18n;
  if (I18N) {
    const page = I18N.attach(document, { keep: isUserText });
    page.setLang(lang);
  }
  window.OmniTr = (s) => (I18N && lang !== 'fr' ? I18N.tr(s) : s);

  // Les fichiers de la roue sont écrits par Omni (Documents › Omni › Roue Des choix) : la roue croit parler à son ancien programme.
  window.__desktopApp = true;
  window.__desktop = {
    write: async (folder, name, content) => {
      const r = await ask('write', { folder, name, content });
      return r && r.ok ? r.name : null;
    },
    open: mode === 'mobile' ? undefined : (folder) => { ask('open', { folder }); },   // pas de dossiers à ouvrir sur le téléphone
    list: () => ask('list'),
    read: (folder, name) => ask('read', { folder, name })
  };
  // Les fenêtres « choisir un fichier » du navigateur sont interdites dans un cadre : la roue passe par ses propres enregistrements.
  try { window.showSaveFilePicker = undefined; window.showDirectoryPicker = undefined; } catch (e) { /* lecture seule : sans gravité */ }

  // Omni ne voit pas la souris ni le clavier dans ce cadre : on lui signale l'activité (écran de veille, synchronisation silencieuse).
  let told = 0;
  const alive = () => { const now = Date.now(); if (now - told < 2000) return; told = now; tell('activity'); };
  for (const ev of ['keydown', 'pointerdown', 'pointermove', 'wheel']) window.addEventListener(ev, alive, { capture: true, passive: true });

  window.OmniRoue = { mode, lang, ask, tell, on: (fn) => handlers.push(fn) };
})();
