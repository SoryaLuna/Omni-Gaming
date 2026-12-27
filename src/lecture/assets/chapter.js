// SPDX-License-Identifier: GPL-3.0-or-later
// 1.4.5 (maquette console) : LB / RB dans la Lecture. Trouve le lien « chapitre précédent / suivant » de la page lue, quel que soit le site
// (aucun nom de site ici). Posée telle quelle dans la page : (ce code)(document, location.href, 1 = suivant, -1 = précédent).
(function findChapter(doc, here, dir) {
  const word = dir > 0 ? /(^|[^a-zà-ÿ])(next|suivant|siguiente|próximo|proximo|avanti|weiter)($|[^a-zà-ÿ])/i
    : /(^|[^a-zà-ÿ])(prev|previous|précédent|precedent|anterior|indietro|zurück)($|[^a-zà-ÿ])/i;
  const arrow = dir > 0 ? /^\s*(›|»|→|>|>>)\s*$/ : /^\s*(‹|«|←|<|<<)\s*$/;
  const chapter = /chap|épisode|episode|(^|[^a-z])ch\.?\s*\d/i;
  const slider = /slide|swiper|carousel|carrousel|slick|owl/i;
  const rel = dir > 0 ? ['next'] : ['prev', 'previous'];
  const base = String(here || '').split('#')[0];
  let best = null, score = 0;
  for (const el of doc.querySelectorAll('a[href], link[rel], button, [role="button"]')) {
    const attr = name => String(el.getAttribute(name) || '');
    const text = String(el.textContent || '').trim();
    const label = [text.length <= 40 ? text : '', attr('aria-label'), attr('title')].join(' ').trim();
    const style = (attr('class') + ' ' + attr('id')).replace(/[-_]/g, ' ');
    if (slider.test(style + ' ' + attr('aria-label'))) continue;
    if (el.disabled || attr('aria-disabled') === 'true' || /(^|\s)disabled(\s|$)/.test(style)) continue;
    let points = 0;
    if (attr('rel').toLowerCase().split(/\s+/).some(v => rel.includes(v))) points += 6;
    if (word.test(label)) points += 5;
    else if (arrow.test(text)) points += 5;
    if (word.test(style)) points += 3;
    if (points < 5 && !word.test(style)) continue;
    if (chapter.test(label + ' ' + style)) points += 4;
    const href = typeof el.href === 'string' ? el.href : '';
    if (href && chapter.test(href)) points += 2;
    if (points > score) { score = points; best = el; }
  }
  if (!best || score < 5) return null;
  const href = typeof best.href === 'string' ? best.href : '';
  if (/^https?:/i.test(href) && href.split('#')[0] !== base) return { url: href };
  if (typeof best.click === 'function') { best.click(); return { clicked: true }; }
  return null;
})
