'use strict';
// Omni Gaming 1.3.12 (demandé) : « choisir sur quel écran afficher le multimédia lors du lancement, quand plusieurs écrans sont détectés ».
// Ce module dit comment poser la page sur l'écran choisi. Chaque système a sa façon (essayé avec les gestionnaires de fenêtres de GNOME et de KDE) :
//  - Windows, et Linux sous X11 : le navigateur s'ouvre aux coordonnées de l'écran, puis Omni vérifie et corrige (core/mediapilot.js, core/mediabidi.js) ;
//  - KDE : sous Wayland, une application n'a pas le droit de choisir sa place. KWin déplace la fenêtre, reconnue à un titre provisoire (core/kdefront.js) ;
//  - GNOME et les autres sous Wayland : le navigateur est ouvert en mode X11, où la place demandée est respectée.
// Avec un seul écran, rien de tout cela ne sert : la page s'ouvre comme avant.
const { targetRect, waylandLikely } = require('./screens');

// La fenêtre b ({ x, y, width, height }) est-elle sur l'écran « area » ? (son milieu)
function onScreen(area, b) {
  if (!area || !b || !(b.width > 0) || !(b.height > 0)) return false;
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  return cx > area.x && cx < area.x + area.width && cy > area.y && cy < area.y + area.height;
}
// Et le remplit-elle ? Quelques points d'écart sont permis (écrans agrandis à 125 %, 150 %…).
const covers = (area, b) => onScreen(area, b) && b.width >= area.width * 0.95 && b.height >= area.height * 0.9;

// screen : { bounds, origin, number, index }. « origin » : le coin de l'écran en vrais points, pour Firefox sous Windows ; ailleurs, le même que
// « bounds ». « index » : son rang dans la liste du système (0, 1…), celui que Firefox attend sous Linux.
// o : { platform, env, kde }. Renvoie ce qu'il faut ajouter au lancement, et « how » : 'window' (coordonnées), 'kwin', ou 'none' (le bureau décide).
function plan(found, screen, o) {
  const gecko = found.engine === 'gecko' || found.id === 'firefox';
  const r = targetRect(screen.bounds);
  const from = gecko && screen.origin ? screen.origin : screen.bounds;
  const out = { how: 'window', number: screen.number, area: { x: from.x, y: from.y, width: screen.bounds.width, height: screen.bounds.height }, rect: r, args: [], flatpak: [], env: {} };
  if (!gecko) out.args.push('--window-position=' + r.x + ',' + r.y, '--window-size=' + r.width + ',' + r.height);
  if (o.platform !== 'linux') return out;
  if (o.kde) { out.how = 'kwin'; return out; }
  if (gecko) out.args.push('--kiosk-monitor', String(screen.index || 0));
  if (!waylandLikely(o.platform, o.env)) return out;
  if (!o.env || !o.env.DISPLAY) { out.how = 'none'; return out; }
  out.x11 = true;   // si le navigateur ne démarre pas ainsi, core/mediaservice.js le rouvre comme avant
  if (gecko) out.env = { MOZ_ENABLE_WAYLAND: '0', GDK_BACKEND: 'x11' };
  else out.args.push('--ozone-platform=x11');
  out.flatpak.push('--socket=x11');
  for (const k of Object.keys(out.env)) out.flatpak.push('--env=' + k + '=' + out.env[k]);
  return out;
}

// Windows : Firefox garde la place de sa fenêtre dans un petit fichier de son profil (celui d'Omni) : il s'ouvre ainsi sur le bon écran.
// (Sous Linux, c'est le bureau qui place la fenêtre : Firefox a une option pour cela, « --kiosk-monitor ».)
const FX_WINDOW = 'chrome://browser/content/browser.xhtml';
function firefoxPlace(text, place) {
  let d = {};
  try { d = JSON.parse(text || '{}') || {}; } catch (e) { d = {}; }
  if (typeof d !== 'object' || Array.isArray(d)) d = {};
  const all = d[FX_WINDOW] && typeof d[FX_WINDOW] === 'object' ? d[FX_WINDOW] : {};
  const was = all['main-window'] && typeof all['main-window'] === 'object' ? all['main-window'] : {};
  const a = place.area;
  const pos = { screenX: String(Math.round(a.x + a.width * 0.1)), screenY: String(Math.round(a.y + a.height * 0.1)), width: String(place.rect.width), height: String(place.rect.height), sizemode: 'normal' };
  return JSON.stringify(Object.assign({}, d, { [FX_WINDOW]: Object.assign({}, all, { 'main-window': Object.assign({}, was, pos) }) }));
}

module.exports = { plan, onScreen, covers, firefoxPlace };
