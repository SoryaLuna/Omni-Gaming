'use strict';
// « Premier démarrage » : ce qui est gardé sur le PC (reprise après un plantage, derniers choix). Listes fermées, voir resume.js et setupfile.js.
// 2.1.1 : le même rangement que sous Windows sert à Linux.
const fs = require('fs');
const path = require('path');
const R = require('./resume');
const setupFile = require('./setupfile');

function createStore({ userData, log }) {
  const note = typeof log === 'function' ? log : () => {};
  const resumeFile = path.join(userData, 'pc-reprise.json');
  const choicesFile = path.join(userData, 'pc-choix.json');
  function write(file, data, problem) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data));
      fs.renameSync(file + '.tmp', file);
      return { ok: true };
    } catch (e) { note(problem); return { ok: false }; }
  }
  const read = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } };
  return {
    resumeSave: (state) => {
      const kept = R.clean(state);
      return kept ? write(resumeFile, kept, 'Premier démarrage : la reprise n\'a pas pu être notée.') : { ok: false };
    },
    resumeLoad: () => ({ ok: true, state: R.clean(read(resumeFile)) }),
    resumeClear: () => { try { fs.unlinkSync(resumeFile); } catch (e) { /* déjà parti */ } return { ok: true }; },
    choicesKeep: (state) => {
      const premier = setupFile.premierChoices(state);
      return premier ? write(choicesFile, premier, 'Premier démarrage : les choix n\'ont pas pu être notés.') : { ok: false };
    },
    choicesLast: () => setupFile.premierChoices(read(choicesFile))
  };
}

module.exports = { createStore };
