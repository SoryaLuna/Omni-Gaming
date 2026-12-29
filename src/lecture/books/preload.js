// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 : seul pont entre le lecteur de livres et Omni (PC). Le contenu d'un livre n'y a pas accès (cadre sans script).
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = (name, ...args) => ipcRenderer.invoke('books', name, ...args);
let keys = null, look = null, early = [];
ipcRenderer.on('book-key', (event, key, value) => { if (keys) keys(key, value); else early.push([key, value]); });
ipcRenderer.on('book-look', (event, value) => { if (look) look(value); });
contextBridge.exposeInMainWorld('bookHost', {
  open: () => call('open'),
  read: (offset, length) => call('read', offset, length),
  save: (pos, ratio) => call('save', pos, ratio),
  mark: mark => call('mark', mark),
  unmark: id => call('unmark', id),
  cover: url => call('cover', url),
  light: level => call('light', level),
  ambiance: name => call('ambiance', name),
  close: () => call('close'),
  onKey: fn => { keys = fn; early.splice(0).forEach(([k, v]) => fn(k, v)); },
  onLook: fn => { look = fn; }
});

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
