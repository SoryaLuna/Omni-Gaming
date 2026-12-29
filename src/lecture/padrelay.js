// SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const { ipcRenderer } = require('electron');

// 2.0.3 : la manette pendant la lecture. Sous Windows, seule la page qui a la main la reçoit : elle la transmet à Omni.
// (Ce script est à part : la page lue n'y a pas accès.)
let padQuiet = true;
setInterval(() => {
  let pads = [];
  try { pads = Array.from(navigator.getGamepads() || []).filter(p => p && p.connected); } catch (e) { return; }
  if (!pads.length) return;
  const state = pads.slice(0, 4).map(p => ({ index: p.index, id: String(p.id).slice(0, 200), mapping: p.mapping,
    buttons: Array.from(p.buttons, b => (b.pressed || b.value > 0.6 ? 1 : 0)), axes: Array.from(p.axes).slice(0, 4) }));
  const active = state.some(s => s.buttons.includes(1) || s.axes.some(v => Math.abs(v) > 0.2));
  if (!active && padQuiet) return;   // rien à dire : un seul message au relâchement
  padQuiet = !active;
  ipcRenderer.send('omni-pad', state);
}, 25);
