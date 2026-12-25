/* Palette libre : conversions de couleurs, règle de lisibilité automatique et thème « Personnalisé ». Utilisé par l'interface (et testé côté Node).
   L'utilisateur choisit quatre couleurs (fond, surfaces, accent, texte) ; tout le reste (bordures, survols, textes secondaires, couleur du
   texte sur les boutons…) en est déduit. Règle de lisibilité : le texte garde un contraste d'au moins 7:1 avec le fond et les surfaces, les
   textes secondaires 4,5:1, le texte coloré par l'accent 4,5:1 et le contour de sélection (accent) 3:1 avec le fond. Une couleur trop proche
   est corrigée automatiquement (la teinte est gardée, seule la clarté change) et la correction est signalée. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LudoPalette = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

  // « #abc », « abc », « #AABBCC » → « #AABBCC » ; sinon la valeur de secours.
  function normHex(v, fallback) {
    let s = String(v == null ? '' : v).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(s)) s = s.split('').map(c => c + c).join('');
    return /^[0-9a-f]{6}$/i.test(s) ? '#' + s.toUpperCase() : (fallback === undefined ? '' : fallback);
  }

  function hexToRgb(h) {
    const x = normHex(h, '#000000');
    return [parseInt(x.slice(1, 3), 16), parseInt(x.slice(3, 5), 16), parseInt(x.slice(5, 7), 16)];
  }
  function rgbToHex(r, g, b) {
    return '#' + [r, g, b].map(n => clamp(Math.round(Number(n) || 0), 0, 255).toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, s = 0;
    if (d) {
      s = d / (1 - Math.abs(2 * l - 1));
      if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
      h *= 60; if (h < 0) h += 360;
    }
    return [Math.round(h) % 360, Math.round(s * 100), Math.round(l * 100)];
  }
  function hslToRgb(h, s, l) {
    h = ((Number(h) % 360) + 360) % 360; s = clamp(Number(s), 0, 100) / 100; l = clamp(Number(l), 0, 100) / 100;
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }
  const hslToHex = (h, s, l) => rgbToHex(...hslToRgb(h, s, l));
  const hexToHsl = hex => rgbToHsl(...hexToRgb(hex));

  // Luminance relative et contraste (WCAG 2)
  function luminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  const round1 = n => Math.round(n * 10) / 10;

  function mix(a, b, t) {
    const x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
  }
  function shiftL(hex, dl) {
    const [h, s, l] = hexToHsl(hex);
    return hslToHex(h, s, clamp(l + dl, 0, 100));
  }
  const isDark = hex => contrast(hex, '#FFFFFF') > contrast(hex, '#000000');

  // Rend `fg` lisible sur `bg` (contraste >= min) en ne changeant que sa clarté ; blanc ou noir en dernier recours.
  function ensureContrast(fg, bg, min) {
    const f = normHex(fg, '#808080');
    if (contrast(f, bg) >= min) return f;
    const [h, s, l] = hexToHsl(f);
    const up = isDark(bg);
    for (let step = 1; step <= 100; step++) {
      const nl = up ? l + step : l - step;
      if (nl < 0 || nl > 100) break;
      const c = hslToHex(h, s, nl);
      if (contrast(c, bg) >= min) return c;
    }
    return contrast('#FFFFFF', bg) >= contrast('#000000', bg) ? '#FFFFFF' : '#000000';
  }

  // Un fond « mi-teinte » (gris moyen…) ne permet de lire ni en blanc ni en noir : on le rapproche du côté choisi (sombre ou clair)
  // jusqu'à ce que blanc (ou noir) y soit lisible avec de la marge (contraste >= 7,5). La teinte est gardée.
  function fitPlane(hex, dark) {
    const ref = dark ? '#FFFFFF' : '#000000';
    if (contrast(hex, ref) >= 7.5) return hex;
    const [h, s, l] = hexToHsl(hex);
    for (let step = 1; step <= 100; step++) {
      const c = hslToHex(h, s, dark ? l - step : l + step);
      if (contrast(c, ref) >= 7.5) return c;
    }
    return dark ? '#000000' : '#FFFFFF';
  }

  // 0.40.2 : Noir OLED, Océan, Forêt, Braise et Rose reprennent les couleurs exactes du prototype de la console (Sombre PS5 et Clair PS5 aussi, plus bas).
  const PRESETS = [
    { id: 'violet', label: 'Violet (Sombre)', bg: '#0B0B14', surface: '#14141F', accent: '#A78BFA', text: '#F1F0FA' },
    { id: 'noir', label: 'Noir OLED', bg: '#030407', surface: '#0A0C14', accent: '#38BDF8', text: '#F8FAFC' },
    { id: 'clair', label: 'Clair', bg: '#F4F2FA', surface: '#FFFFFF', accent: '#6D4FD4', text: '#17151F' },
    { id: 'ocean', label: 'Océan', bg: '#04121B', surface: '#081C2A', accent: '#22D3EE', text: '#ECFEFF' },
    { id: 'foret', label: 'Forêt', bg: '#04130E', surface: '#091E16', accent: '#34D399', text: '#ECFDF5' },
    { id: 'braise', label: 'Braise', bg: '#140804', surface: '#220F09', accent: '#FB923C', text: '#FFF7ED' },
    { id: 'rose', label: 'Rose', bg: '#14060E', surface: '#220B18', accent: '#F472B6', text: '#FDF2F8' }
  ];
  // Couleurs des pastilles de plateforme (0.38) : chacune s'inspire de la couleur principale du lanceur, avec des teintes assez écartées pour ne jamais se confondre
  // (Steam bleu acier, Battle.net cyan vif, Ubisoft indigo, GOG pourpre…). Epic et « Manuel » suivent le thème (voir app.js). Le test v038 mesure l'écart entre chaque paire.
  const LAUNCHER_COLORS = {
    Steam: '#3F7AB5', GOG: '#C05AD6', EA: '#FF6E45', Ubisoft: '#6C70FF', 'Battle.net': '#25C3FF', Xbox: '#3DBE5C',
    Amazon: '#FF9418', Rockstar: '#F2D12E', Riot: '#D9314A', XIVLauncher: '#1FB8A5', 'itch.io': '#F058A8'
  };
  // Thèmes prédéfinis proposés en vignette à côté de Noir OLED, Sombre et Clair (les trois premiers préréglages leur ressemblent : on ne les double pas).
  // Ce sont de vrais thèmes à part (identifiants « ocean », « foret »…) : en choisir un ne touche jamais au thème « Personnalisé ».
  const THEME_PRESETS = PRESETS.filter(p => !['violet', 'noir', 'clair'].includes(p.id));
  // 0.40.2 : thèmes RÉSERVÉS AU MODE CONSOLE, aux couleurs des deux grandes consoles : « Sombre PS5 », « Clair PS5 », « Sombre Xbox Series », « Clair Xbox Series ».
  // Ils ne sont proposés que dans la console (Options > Apparence et pastilles du haut), ne touchent jamais au thème du bureau (réglage « consoleTheme »)
  // et suivent la même règle de lisibilité que les autres : les quatre couleurs passent « derive » sans aucune correction (voir test/v0402.test.js).
  const CONSOLE_THEMES = [
    { id: 'ps5-sombre', label: 'Sombre PS5', sub: 'Bleu nuit profond inspiré PlayStation 5', bg: '#070D1F', surface: '#0F1730', accent: '#60A5FA', text: '#F8FAFC' },
    // Clair PS5 : accent du prototype (#2563EB) à peine assombri pour tenir 4,5 contre 1 sur le fond, comme les autres thèmes.
    { id: 'ps5-clair', label: 'Clair PS5', sub: 'Interface lumineuse façon écran d\'accueil clair', bg: '#E8EDF5', surface: '#FFFFFF', accent: '#2360E6', text: '#0F172A' },
    { id: 'xbox-sombre', label: 'Sombre Xbox Series', sub: 'Noir profond · vert Xbox', bg: '#080D08', surface: '#122012', accent: '#52B043', text: '#F2F8F0' },
    { id: 'xbox-clair', label: 'Clair Xbox Series', sub: 'Blanc doux · vert Xbox', bg: '#EAF0E8', surface: '#FFFFFF', accent: '#107C10', text: '#0A160A' }
  ];
  const DEFAULT_CUSTOM = { bg: PRESETS[0].bg, surface: PRESETS[0].surface, accent: PRESETS[0].accent, text: PRESETS[0].text };

  // Nettoie un thème personnalisé venu des réglages : quatre couleurs « #RRGGBB » (valeurs par défaut sinon).
  function normalizeCustom(c) {
    const o = c && typeof c === 'object' ? c : {};
    return { bg: normHex(o.bg, DEFAULT_CUSTOM.bg), surface: normHex(o.surface, DEFAULT_CUSTOM.surface), accent: normHex(o.accent, DEFAULT_CUSTOM.accent), text: normHex(o.text, DEFAULT_CUSTOM.text) };
  }

  // Toutes les variables de couleur de l'interface, déduites des quatre couleurs choisies, avec la règle de lisibilité.
  // Renvoie { base: 't-sombre' | 't-clair', dark, vars: { '--bg': '#…', … }, fixes: ['text', 'accent'…], ratios: { text, accentText, onAccent, focus } }.
  function derive(custom) {
    const c = normalizeCustom(custom);
    const dark = isDark(c.bg);
    const d = dark ? 1 : -1;
    const fixes = [];
    const bg = fitPlane(c.bg, dark), surface = fitPlane(c.surface, dark);
    if (bg !== c.bg) fixes.push('bg');
    if (surface !== c.surface) fixes.push('surface');
    const side = dark ? shiftL(bg, 1.5) : mix(bg, '#FFFFFF', 0.6);
    const surface2 = fitPlane(shiftL(surface, 3 * d), dark), sel = fitPlane(shiftL(surface, 5 * d), dark);
    const border = shiftL(surface, (dark ? 9 : 10) * d), dash = shiftL(surface, (dark ? 18 : 22) * d);
    const planes = [bg, surface, surface2, sel];
    const onAll = (fg, min) => { let x = fg; for (const p of planes) x = ensureContrast(x, p, min); return x; };

    const text = onAll(c.text, 7);
    if (text !== c.text) fixes.push('text');
    const text2 = onAll(mix(text, bg, 0.22), 5.5);
    const muted = onAll(mix(text, bg, 0.38), 4.5);
    const ph = onAll(mix(text, bg, 0.5), 4.5);

    const accent = ensureContrast(c.accent, bg, 3);
    if (accent !== c.accent) fixes.push('accent');
    const accentText = ensureContrast(ensureContrast(accent, surface, 4.5), bg, 4.5);
    const onAccent = [dark ? '#0B0B14' : '#14161B', '#FFFFFF', '#000000'].find(x => contrast(x, accent) >= 4.5) || (contrast('#FFFFFF', accent) >= contrast('#000000', accent) ? '#FFFFFF' : '#000000');
    const accentSoft = mix(bg, accent, 0.16);
    const epic = ensureContrast(dark ? '#D5D9E3' : '#5B6372', surface, 4.5);
    const danger = ensureContrast(dark ? '#E5776B' : '#B3382B', surface, 4.5);
    const ok = ensureContrast(dark ? '#6FD08C' : '#1B5A31', surface, 4.5);
    const [r, g, b] = hexToRgb(bg);

    return {
      base: dark ? 't-sombre' : 't-clair', dark, fixes,
      vars: {
        '--bg': bg, '--side': side, '--surface': surface, '--surface2': surface2, '--border': border, '--sel': sel, '--dash': dash,
        '--text': text, '--text2': text2, '--muted': muted, '--ph': ph,
        '--accent': accent, '--on-accent': onAccent, '--accent-text': accentText, '--accent-soft': accentSoft,
        '--epic': epic, '--danger': danger, '--ok': ok, '--shade': r + ',' + g + ',' + b
      },
      ratios: { text: round1(contrast(text, bg)), accentText: round1(contrast(accentText, surface)), onAccent: round1(contrast(onAccent, accent)), focus: round1(contrast(accent, bg)) }
    };
  }

  return { PRESETS, THEME_PRESETS, CONSOLE_THEMES, LAUNCHER_COLORS, DEFAULT_CUSTOM, normHex, hexToRgb, rgbToHex, rgbToHsl, hslToRgb, hslToHex, hexToHsl, luminance, contrast, mix, shiftL, isDark, ensureContrast, normalizeCustom, derive };
});
