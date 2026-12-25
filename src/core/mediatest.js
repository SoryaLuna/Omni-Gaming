'use strict';
// Omni Gaming 1.3.5 : la page d'essai de la manette, servie par Omni à cet ordinateur seulement (127.0.0.1).
// Elle n'envoie rien : elle montre les boutons vus par le navigateur et donne de quoi essayer « choisir », « pause », « clavier » et « retour ».
const { NOT_A_PAD } = require('../shared/padfilter');
const T = {
  fr: { title: 'Essai de la manette', intro: 'Appuie sur chaque bouton : il s\'allume ci-dessous. Maintiens Select pour revenir à Omni, Select + Start pour fermer.', none: 'Aucune manette vue. Appuie sur un bouton.', seen: 'Manette vue par le navigateur.', model: 'Manette : ', std: 'disposition reconnue', nonstd: 'disposition inconnue : les boutons peuvent être mélangés', ignored: 'ignorée : ce n\'est pas une manette', relayed: 'Manette transmise à la page par Omni.', steps: 'À essayer', s1: 'La croix pour choisir un bouton, A pour le valider', s2: 'X pour lecture / pause', s3: 'A sur la case de recherche : le clavier à l\'écran s\'ouvre', s4: '« Page suivante », puis B pour revenir', one: 'Bouton 1', two: 'Bouton 2', three: 'Bouton 3', next: 'Page suivante', back: 'Deuxième page. Appuie sur B pour revenir.', clicked: 'Validé : ', play: '▶ Lecture', pause: '⏸ En pause', search: 'Recherche (essai du clavier)' },
  en: { title: 'Gamepad test', intro: 'Press each button: it lights up below. Hold Select to return to Omni, Select + Start to close.', none: 'No gamepad seen. Press a button.', seen: 'Gamepad seen by the browser.', model: 'Gamepad: ', std: 'layout recognized', nonstd: 'unknown layout: buttons may be mixed up', ignored: 'ignored: not a gamepad', relayed: 'Gamepad passed to the page by Omni.', steps: 'To try', s1: 'D-pad to pick a button, A to confirm it', s2: 'X for play / pause', s3: 'A on the search box: the on-screen keyboard opens', s4: '"Next page", then B to go back', one: 'Button 1', two: 'Button 2', three: 'Button 3', next: 'Next page', back: 'Second page. Press B to go back.', clicked: 'Confirmed: ', play: '▶ Playing', pause: '⏸ Paused', search: 'Search (keyboard test)' }
};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', '↑', '↓', '←', '→', 'Guide'];

function testPage(lang) {
  const t = T[lang === 'en' ? 'en' : 'fr'];
  const data = JSON.stringify({ t, NAMES, skip: NOT_A_PAD.source }).replace(/</g, '\\u003c');
  return '<!doctype html><html data-omni-essai lang="' + (lang === 'en' ? 'en' : 'fr') + '"><head><meta charset="utf-8"><title>' + esc(t.title) + '</title><style>'
    + 'body{margin:0;background:#0b0e1a;color:#eef;font:18px/1.5 sans-serif;padding:32px 48px}h1{margin:0 0 6px}'
    + '.pads{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0}.pads span{min-width:52px;text-align:center;padding:10px 12px;border-radius:10px;background:#1c2033;border:2px solid #333a57}'
    + '.pads span.seen{border-color:#6ee7ff}.pads span.on{background:#6ee7ff;color:#07080f}'
    + 'button,a.b{font:700 18px sans-serif;padding:14px 26px;margin:0 14px 14px 0;border-radius:12px;border:2px solid #444c70;background:#1c2033;color:#fff;text-decoration:none;display:inline-block}'
    + 'input{font-size:20px;padding:12px;width:420px;max-width:100%;border-radius:10px;border:2px solid #444c70;background:#111526;color:#fff}'
    + '#msg{min-height:28px;color:#6ee7ff}#who{white-space:pre-line;font-size:14px;color:#aab}ol{margin:6px 0 18px}#p2{display:none}</style></head><body>'
    + '<h1>' + esc(t.title) + '</h1><p>' + esc(t.intro) + '</p><p id="st">' + esc(t.none) + '</p><div class="pads" id="pads"></div><div id="who"></div>'
    + '<div id="p1"><b>' + esc(t.steps) + '</b><ol><li>' + esc(t.s1) + '</li><li>' + esc(t.s2) + '</li><li>' + esc(t.s3) + '</li><li>' + esc(t.s4) + '</li></ol>'
    + '<div><button>' + esc(t.one) + '</button><button>' + esc(t.two) + '</button><button>' + esc(t.three) + '</button><a class="b" href="#p2">' + esc(t.next) + '</a></div>'
    + '<p><input type="search" placeholder="' + esc(t.search) + '"></p><p id="play">' + esc(t.pause) + '</p></div>'
    + '<div id="p2"><p>' + esc(t.back) + '</p></div><p id="msg"></p>'
    + '<script>(function(){var d=' + data + ',t=d.t,pads=document.getElementById("pads"),st=document.getElementById("st"),who=document.getElementById("who"),said="",msg=document.getElementById("msg"),playing=false;'
    + 'var cells=d.NAMES.map(function(n){var s=document.createElement("span");s.textContent=n;pads.appendChild(s);return s;});'
    + 'document.addEventListener("click",function(e){if(e.target.tagName==="BUTTON")msg.textContent=t.clicked+e.target.textContent;});'
    + 'document.addEventListener("keydown",function(e){if(e.key===" "&&e.target.tagName!=="INPUT"){e.preventDefault();playing=!playing;document.getElementById("play").textContent=playing?t.play:t.pause;}});'
    + 'function page(){var two=location.hash==="#p2";document.getElementById("p1").style.display=two?"none":"block";document.getElementById("p2").style.display=two?"block":"none";}'
    + 'addEventListener("hashchange",page);page();'
    + 'var skip=new RegExp(d.skip,"i");function real(p){return !skip.test(p.id)&&p.buttons.length>=4&&(p.mapping==="standard"||p.axes.length>=2);}'
    + 'function loop(){var list=navigator.getGamepads?Array.from(navigator.getGamepads()).filter(Boolean):[];'
    + 'var fed=document.documentElement.getAttribute("data-omni-pad"),sent=fed===null?[]:fed.split(",").filter(Boolean).map(Number);'
    + 'if(list.some(real))st.textContent=t.seen;else if(fed!==null)st.textContent=t.relayed;'
    + 'var info=list.map(function(p){return t.model+p.id+" · "+(!real(p)?t.ignored:p.mapping==="standard"?t.std:t.nonstd)+" · "+p.buttons.length+" / "+p.axes.length;}).concat(fed===null||!list.some(real)?[]:[t.relayed]).join("\\n");if(info!==said){said=info;who.textContent=info;}'
    + 'cells.forEach(function(c,i){var on=sent.indexOf(i)>=0||list.some(function(p){var b=p.buttons[i];return real(p)&&b&&(b.pressed||b.value>0.5);});c.classList.toggle("on",on);if(on)c.classList.add("seen");});requestAnimationFrame(loop);}loop();})();</script></body></html>';
}

module.exports = { testPage };
