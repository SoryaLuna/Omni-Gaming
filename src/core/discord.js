'use strict';
// Discord : Omni Gaming ne l'affiche pas dans sa fenêtre (la voix, le micro et les notifications n'y fonctionneraient pas, et une page web
// ne se pilote pas à la manette). Il ouvre simplement l'application Discord déjà installée, comme son raccourci le fait ;
// sans application, la version web s'ouvre dans le navigateur. Aucun identifiant, jeton ni message n'est lu ni gardé.
const path = require('path');

const WEB_URL = 'https://discord.com/app';

// Programme de mise à jour de Discord : c'est lui que le raccourci Windows de Discord lance, avec --processStart.
function discordCandidates(env) {
  const e = env || {};
  const out = [];
  if (e.LOCALAPPDATA) out.push(path.win32.join(e.LOCALAPPDATA, 'Discord', 'Update.exe'));
  return out;
}

// Retourne { type: 'exe', exe, args } si Discord est installé, sinon { type: 'web', url }.
async function discordCommand(o) {
  const opt = o || {};
  if ((opt.platform || process.platform) === 'win32') {
    for (const c of discordCandidates(opt.env)) {
      if (await opt.exists(c)) return { type: 'exe', exe: c, args: ['--processStart', 'Discord.exe'] };
    }
  }
  return { type: 'web', url: WEB_URL };
}

module.exports = { WEB_URL, discordCandidates, discordCommand };
