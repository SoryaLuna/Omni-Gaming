// SPDX-License-Identifier: GPL-3.0-or-later
// Seul pont entre la page « Lecture » et Omni. Les sites lus n'y ont pas accès.
'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const CALLS = ['library', 'setView', 'setSort', 'setStatus', 'addSeries', 'coverImage', 'saveSite', 'rename',
  'remove', 'open', 'home', 'back', 'forward', 'reload', 'toggleColumn', 'toggleAds', 'followInfo', 'follow',
  'unfollow', 'moveHere', 'renameOpen', 'leave', 'wheel', 'cover', 'setLight', 'focusPage', 'choosePlace', 'syncInfo',
  'syncSetup', 'syncNow', 'syncDisable', 'backups', 'restore', 'copyFolder', 'qrPlace', 'goMedia', 'phoneQr', 'keyboard'];

const api = { on: handler => ipcRenderer.on('ui', (event, message) => handler(message)) };
for (const name of CALLS) api[name] = (...args) => ipcRenderer.invoke('lecture', name, ...args);
contextBridge.exposeInMainWorld('mp', api);
