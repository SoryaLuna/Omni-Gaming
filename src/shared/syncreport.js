'use strict';
// Rapport de synchronisation : ce que chaque launcher a donné à la dernière synchronisation, et ce qu'a donné la récupération des descriptions
// et images. Module pur, chargé par la page, par le service et par les tests Node. Rien de personnel n'y est écrit (jamais de jeton, de cookie ni de mot de passe).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniSyncReport = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const STATUS = ['ok', 'skipped', 'error'];
  const MAX_STEPS = 12;
  const MAX_WARN = 6;

  const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
  const num = v => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e7) : 0; };
  const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };

  // Résultat d'une étape de synchronisation (celui de _syncSteam, _syncGog…) → ligne du rapport.
  function stepFrom(name, r, nowIso) {
    const res = r || {};
    const status = res.skipped ? 'skipped' : res.ok ? 'ok' : 'error';
    return {
      name: clip(name, 40),
      at: iso(nowIso) || new Date().toISOString(),
      status,
      message: clip(res.message, 300),
      warnings: (Array.isArray(res.warnings) ? res.warnings : []).map(w => clip(w, 240)).filter(Boolean).slice(0, MAX_WARN),
      added: num(res.added)
    };
  }

  // Résultat de la récupération des descriptions et images.
  function enrichFrom(stats, nowIso) {
    const s = stats || {};
    return {
      at: iso(nowIso) || new Date().toISOString(),
      state: ['done', 'cancelled', 'ratelimited'].includes(s.state) ? s.state : 'done',
      total: num(s.total), done: num(s.done), ok: num(s.ok), missing: num(s.missing), failed: num(s.failed),
      byTitle: num(s.byTitle), noMatch: num(s.noMatch), waits: num(s.waits),
      problems: (Array.isArray(s.problems) ? s.problems : []).map(x => clip(x, 80)).filter(Boolean).slice(0, 15)
    };
  }

  function clean(obj) {
    const out = { at: '', steps: [], enrich: null };
    if (!obj || typeof obj !== 'object') return out;
    out.at = iso(obj.at);
    for (const st of (Array.isArray(obj.steps) ? obj.steps : []).slice(0, MAX_STEPS)) {
      if (!st || typeof st !== 'object') continue;
      const e = stepFrom(st.name, { ok: st.status === 'ok', skipped: st.status === 'skipped', message: st.message, warnings: st.warnings, added: st.added }, st.at);
      if (e.name) out.steps.push(e);
    }
    if (obj.enrich && typeof obj.enrich === 'object') out.enrich = enrichFrom(obj.enrich, obj.enrich.at);
    return out;
  }

  // Ajoute (ou remplace) une étape : un nom n'apparaît qu'une fois, la plus récente gagne.
  function withStep(report, step) {
    const r = clean(report);
    r.steps = r.steps.filter(x => x.name !== step.name).concat([step]).slice(-MAX_STEPS);
    r.at = step.at;
    return r;
  }

  function withEnrich(report, entry) {
    const r = clean(report);
    r.enrich = entry;
    if (!r.at || entry.at > r.at) r.at = entry.at;
    return r;
  }

  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);

  function enrichLine(e) {
    if (!e) return '';
    const parts = [plural(e.ok, 'fiche récupérée', 'fiches récupérées') + ' sur ' + e.total];
    if (e.byTitle) parts.push(plural(e.byTitle, 'jeu d\'un autre launcher relié à sa fiche Steam', 'jeux d\'autres launchers reliés à leur fiche Steam'));
    if (e.missing) parts.push(plural(e.missing, 'jeu sans fiche sur Steam', 'jeux sans fiche sur Steam'));
    if (e.failed) parts.push(plural(e.failed, 'erreur (réessayée la prochaine fois)', 'erreurs (réessayées la prochaine fois)'));
    if (e.waits) parts.push('Steam a demandé de ralentir ' + plural(e.waits, 'fois', 'fois'));
    if (e.state === 'ratelimited') parts.push('arrêté : Steam demande de ralentir, on reprendra');
    if (e.state === 'cancelled') parts.push('arrêté par toi');
    return parts.join(' · ') + '.';
  }

  // Texte à copier (pour le coller dans un message) : aucune donnée personnelle.
  function toText(report, fmt) {
    const r = clean(report);
    const f = typeof fmt === 'function' ? fmt : (x => x);
    const lines = ['Rapport de synchronisation' + (r.at ? ' — ' + f(r.at) : '')];
    for (const st of r.steps) {
      lines.push('');
      const head = (st.status === 'ok' ? '[OK] ' : st.status === 'skipped' ? '[—]  ' : '[!]  ');
      lines.push(head + (st.message ? (st.message.startsWith(st.name) ? st.message : st.name + ' : ' + st.message) : st.name + (st.status === 'skipped' ? ' : rien à synchroniser (pas connecté ou rien trouvé)' : '')));
      for (const w of st.warnings) lines.push('       · ' + w);
    }
    if (r.enrich) {
      lines.push('');
      lines.push('[' + (r.enrich.state === 'done' ? 'OK' : '..') + '] Descriptions et images : ' + enrichLine(r.enrich));
      for (const p of r.enrich.problems) lines.push('       · ' + p);
    }
    if (!r.steps.length && !r.enrich) lines.push('', 'Aucune synchronisation n\'a encore eu lieu.');
    return lines.join('\n');
  }

  return { STATUS, stepFrom, enrichFrom, clean, withStep, withEnrich, enrichLine, toText };
});
