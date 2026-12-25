'use strict';
// Omni Gaming 1.3.5 : le mini lecteur. Il commande ce qui joue sur l'ordinateur (Spotify, une vidéo, un navigateur) avec les moyens du
// système : les « touches multimédia » sous Windows, MPRIS (le bus de session) sous Linux. Il ne lit que le titre et l'artiste,
// pour les montrer à l'écran ; rien n'est enregistré ni écrit dans le journal.

const ACTIONS = ['playpause', 'next', 'prev', 'volup', 'voldown', 'pause'];
const WIN_KEY = { playpause: 179, next: 176, prev: 177, volup: 175, voldown: 174 };
const MPRIS = { playpause: 'PlayPause', next: 'Next', prev: 'Previous', pause: 'Pause' };
const PS = ['-NoProfile', '-NonInteractive', '-Command'];

const WIN_NOW = [
  '$ErrorActionPreference="Stop"; [Console]::OutputEncoding=[Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  "$g=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'})[0]",
  'function W($op,$type){$t=$g.MakeGenericMethod($type).Invoke($null,@($op)); if(-not $t.Wait(3000)){throw "lent"}; $t.Result}',
  '$null=[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]',
  '$m=W ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])',
  '$s=$m.GetCurrentSession()',
  'if($s){$p=W ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]); "$($s.GetPlaybackInfo().PlaybackStatus)`t$($p.Title)`t$($p.Artist)"}'
].join('; ');

const clean = s => String(s || '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 120);
// Texte « GVariant » : les chaînes sont entre apostrophes, ou entre guillemets si elles contiennent une apostrophe.
const STR = "(?:'((?:[^'\\\\]|\\\\.)*)'|\"((?:[^\"\\\\]|\\\\.)*)\")";
const unq = m => (m ? clean((m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"\\])/g, '$1')) : '');
const gTitle = t => unq(new RegExp("'xesam:title': <" + STR + '>').exec(t));
const gArtist = t => unq(new RegExp("'xesam:artist': <\\[\\s*" + STR).exec(t));
const playersIn = t => (String(t).match(/'org\.mpris\.MediaPlayer2\.[A-Za-z0-9_.-]+'/g) || []).map(s => s.slice(1, -1)).filter(n => !/playerctld$/.test(n));

// o : { platform, exec(fichier, args, options) → { code, stdout, stderr }, env, powershell }
function createMediaKeys(o) {
  const run = async (file, args, timeout) => {
    try { return await o.exec(file, args, { timeout: timeout || 6000, env: o.env }); } catch (e) { return { code: -1, stdout: '', stderr: String(e && e.message) }; }
  };
  const ps = script => run(o.powershell || 'powershell.exe', PS.concat(script), 12000);
  const gd = (dest, path, method, ...rest) => run('gdbus', ['call', '--session', '--dest', dest, '--object-path', path, '--method', method].concat(rest));
  const prop = (dest, name) => gd(dest, '/org/mpris/MediaPlayer2', 'org.freedesktop.DBus.Properties.Get', 'org.mpris.MediaPlayer2.Player', name);

  // Deux façons de parler au bus de session : « busctl » (présent partout où il y a systemd, réponses en UTF-8 quelle que soit
  // la langue), sinon « gdbus ». names() rend null quand l'outil ne répond pas.
  const BUS = 'org.freedesktop.DBus', OBJ = '/org/mpris/MediaPlayer2', PLAYER = 'org.mpris.MediaPlayer2.Player';
  const busctl = args => run('busctl', ['--user', '--json=short'].concat(args));
  const data = r => { try { return r.code === 0 ? JSON.parse(r.stdout).data : undefined; } catch (e) { return undefined; } };
  const tools = [
    {
      names: async () => {
        const d = data(await busctl(['call', BUS, '/org/freedesktop/DBus', BUS, 'ListNames']));
        return d && Array.isArray(d[0]) ? playersIn(d[0].map(n => "'" + n + "'").join(' ')) : null;
      },
      status: async name => String(data(await busctl(['get-property', name, OBJ, PLAYER, 'PlaybackStatus'])) || ''),
      meta: async name => {
        const d = data(await busctl(['get-property', name, OBJ, PLAYER, 'Metadata'])) || {};
        const value = key => (d[key] ? d[key].data : '');
        const artist = value('xesam:artist');
        return { title: clean(value('xesam:title')), artist: clean(Array.isArray(artist) ? artist[0] : artist) };
      },
      call: async (name, method) => (await busctl(['call', name, OBJ, PLAYER, method])).code === 0
    },
    {
      names: async () => {
        const r = await gd(BUS, '/org/freedesktop/DBus', BUS + '.ListNames');
        return r.code === 0 ? playersIn(r.stdout) : null;
      },
      status: async name => (/'(Playing|Paused|Stopped)'/.exec((await prop(name, 'PlaybackStatus')).stdout) || [])[1] || '',
      meta: async name => { const t = (await prop(name, 'Metadata')).stdout; return { title: gTitle(t), artist: gArtist(t) }; },
      call: async (name, method) => (await gd(name, OBJ, PLAYER + '.' + method)).code === 0
    }
  ];

  // Linux : le lecteur qui joue ; sinon un lecteur en pause.
  async function player() {
    for (const tool of tools) {
      const names = await tool.names();
      if (!names) continue;
      let paused = null;
      for (const name of names.slice(0, 8)) {
        const st = await tool.status(name);
        if (st === 'Playing') return { name, tool, playing: true };
        if (st === 'Paused' && !paused) paused = { name, tool, playing: false };
      }
      return paused;
    }
    return null;
  }

  async function send(action) {
    if (!ACTIONS.includes(action)) return false;
    if (o.platform === 'win32') {
      if (action === 'pause') { const n = await now(); if (!n || !n.playing) return true; action = 'playpause'; }
      return (await ps('(New-Object -ComObject WScript.Shell).SendKeys([string][char]' + WIN_KEY[action] + ')')).code === 0;
    }
    if (action === 'volup' || action === 'voldown') {
      const up = action === 'volup';
      if ((await run('wpctl', ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', up ? '5%+' : '5%-'])).code === 0) return true;
      return (await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', up ? '+5%' : '-5%'])).code === 0;
    }
    const p = await player();
    if (!p) return false;
    return p.tool.call(p.name, MPRIS[action]);
  }

  async function now() {
    if (o.platform === 'win32') {
      const r = await ps(WIN_NOW);
      const [status, title, artist] = String(r.stdout || '').trim().split('\t');
      return r.code === 0 && title ? { title: clean(title), artist: clean(artist), playing: status === 'Playing' } : null;
    }
    const p = await player();
    if (!p) return null;
    return Object.assign(await p.tool.meta(p.name), { playing: p.playing });
  }

  return { send, now };
}

module.exports = { createMediaKeys, ACTIONS, playersIn, gTitle, gArtist };
