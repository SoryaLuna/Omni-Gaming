'use strict';
// 1.2.16 (Linux, KDE Plasma) : sous Wayland, une fenêtre n'a pas le droit de passer devant toute seule. Après une partie, l'icône d'Omni Gaming
// ne faisait que clignoter dans la barre des tâches. KWin (le gestionnaire de fenêtres de KDE) accepte la demande par son interface de scripts :
// un petit script met la fenêtre d'Omni Gaming devant, et rien d'autre. Ailleurs (GNOME…), rien n'est tenté.
// Tout est injecté (commande, écriture de fichier, variables d'environnement) : testable sans KDE.
const path = require('path').posix;

const PLUGIN = 'omni-gaming-devant';
const PLUGIN_SCREEN = 'omni-gaming-ecran';
const NIX_BIN = '/run/current-system/sw/bin';

const isKde = env => /(^|:)KDE(:|$)/i.test(String((env && env.XDG_CURRENT_DESKTOP) || ''));

// Script exécuté par KWin : la fenêtre d'Omni Gaming (et seulement elle) est rouverte et activée. Plasma 6 et Plasma 5.
const SCRIPT = [
  '// Omni Gaming : met sa propre fenêtre devant après une partie. Ne touche à aucune autre fenêtre.',
  'var six = typeof workspace.windowList === "function";',
  'var list = six ? workspace.windowList() : workspace.clientList();',
  'var mine = null;',
  'for (var i = 0; i < list.length; i++) {',
  '  var w = list[i];',
  '  var id = (String(w.resourceClass || "") + " " + String(w.desktopFileName || "") + " " + String(w.resourceName || "")).toLowerCase();',
  '  if (!w.normalWindow || !/omni[-. ]?gaming/.test(id)) continue;',
  '  if (!mine || String(w.caption || "").indexOf("Omni Gaming") === 0) mine = w;',
  '}',
  'if (mine) {',
  '  mine.minimized = false;',
  '  if (six) workspace.activeWindow = mine; else workspace.activeClient = mine;',
  '}',
  ''
].join('\n');

// 1.3.12 (demandé) : la page « Multimédia » qu'Omni vient d'ouvrir, reconnue à son titre provisoire, va sur l'écran choisi (le n-ième de gauche à
// droite, comme dans la question posée). Aucune autre fenêtre n'est touchée. Plasma 6 (workspace.screens) et Plasma 5.
function screenScript(token, number) {
  if (!/^[A-Za-z0-9-]{6,40}$/.test(String(token)) || !(Number(number) >= 1)) throw new Error('demande refusée');
  return [
    '// Omni Gaming : met la page « Multimédia » qu\'il vient d\'ouvrir sur l\'écran choisi. Ne touche à aucune autre fenêtre.',
    'var token = "' + token + '", wanted = ' + (Math.trunc(Number(number)) - 1) + ';',
    'var six = typeof workspace.windowList === "function";',
    'var list = six ? workspace.windowList() : workspace.clientList();',
    'var outs = [];',
    'if (six) for (var i = 0; i < workspace.screens.length; i++) outs.push({ to: workspace.screens[i], g: workspace.screens[i].geometry });',
    'else for (var j = 0; j < workspace.numScreens; j++) outs.push({ to: j, g: workspace.clientArea(KWin.ScreenArea, j, workspace.currentDesktop) });',
    'outs.sort(function (a, b) { return a.g.x - b.g.x || a.g.y - b.g.y; });',
    'for (var k = 0; k < list.length; k++) if (String(list[k].caption || "").indexOf(token) >= 0 && outs[wanted]) workspace.sendClientToScreen(list[k], outs[wanted].to);',
    ''
  ].join('\n');
}

// Deux outils possibles pour parler à KWin : busctl (systemd) puis dbus-send. args : liste de textes.
function commands(object, method, args) {
  const i = method.lastIndexOf('.');
  const iface = method.slice(0, i);
  const name = method.slice(i + 1);
  return [
    ['busctl', ['--user', 'call', 'org.kde.KWin', object, iface, name].concat(args.length ? ['s'.repeat(args.length)].concat(args) : [])],
    ['dbus-send', ['--session', '--print-reply', '--dest=org.kde.KWin', object, method].concat(args.map(a => 'string:' + a))]
  ];
}

// Réponse de loadScript : « i 3 » (busctl) ou « int32 3 » (dbus-send).
function scriptNumber(out) {
  const m = /(?:^|\s)(?:i|int32)\s+(-?\d+)\b/.exec(String(out || ''));
  return m ? Number(m[1]) : null;
}

// o : { env, exec(file, args, options) => { code, stdout }, writeFile(chemin, texte), dir, log }
function createKdeFront(o) {
  const env = (o && o.env) || {};
  const log = (o && o.log) || (() => {});
  let told = false;

  async function call(object, method, args) {
    for (const [name, list] of commands(object, method, args || [])) {
      for (const file of [name, path.join(NIX_BIN, name)]) {
        let r = null;
        try { r = await o.exec(file, list, { env, timeout: 5000 }); } catch (e) { r = null; }
        if (r && r.code === 0) return { ok: true, out: String(r.stdout || '') };
      }
    }
    return { ok: false, out: '' };
  }

  async function run(name, plugin, script) {
    if (!isKde(env)) return false;
    try {
      const file = path.join(String(o.dir || ''), name);
      await o.writeFile(file, script());
      await call('/Scripting', 'org.kde.kwin.Scripting.unloadScript', [plugin]);   // un reste d'un essai précédent
      const loaded = await call('/Scripting', 'org.kde.kwin.Scripting.loadScript', [file, plugin]);
      const n = loaded.ok ? scriptNumber(loaded.out) : null;
      if (n == null || n < 0) throw new Error('KWin n\'a pas pris le script');
      let r = await call('/Scripting/Script' + n, 'org.kde.kwin.Script.run', []);
      if (!r.ok) r = await call('/' + n, 'org.kde.kwin.Script.run', []);   // Plasma 5
      await call('/Scripting', 'org.kde.kwin.Scripting.unloadScript', [plugin]);
      if (!r.ok) throw new Error('KWin n\'a pas lancé le script');
      return true;
    } catch (e) {
      if (!told) { told = true; log('Fenêtre : demande à KDE impossible (' + (e && e.message ? e.message : e) + ').'); }
      return false;
    }
  }

  const activate = () => run('kwin-devant.js', PLUGIN, () => SCRIPT);
  const toScreen = (token, number) => run('kwin-ecran.js', PLUGIN_SCREEN, () => screenScript(token, number));
  return { activate, toScreen, available: () => isKde(env) };
}

module.exports = { createKdeFront, commands, scriptNumber, screenScript, SCRIPT, PLUGIN };
