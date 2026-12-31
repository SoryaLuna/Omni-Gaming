'use strict';
// Omni 1.2.10 : mise à jour du Flatpak. Il n'est pas sur Flathub : le fichier « .flatpak » est publié sur la page « Releases » du projet, comme
// l'AppImage. Ce module a la même forme que « electron-updater » (événements, checkForUpdates, downloadUpdate, quitAndInstall), ce qui permet à
// core/exeupdate.js de s'en servir sans rien changer à l'écran des mises à jour.
// Sécurité : adresse de téléchargement du projet uniquement, empreinte SHA-256 donnée par GitHub obligatoire, installation par la commande « flatpak »
// de l'ordinateur (arguments séparés : aucun texte venu d'Internet n'est interprété).
const EventEmitter = require('events');
const crypto = require('crypto');
const nodefs = require('fs');
const path = require('path').posix;
const { spawn } = require('child_process');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { compareVersions, cleanVersion } = require('./exeupdate');

const REPO = 'SoryaLuna/Omni';
const LATEST = 'https://api.github.com/repos/' + REPO + '/releases/latest';
// 2.1 : le dépôt a changé de nom, et GitHub donne alors les adresses sous le nouveau : seul le compte du projet est exigé (l'empreinte reste obligatoire).
const DOWNLOAD = /^https:\/\/github\.com\/SoryaLuna\/[\w.-]+\/releases\/download\//;
const assetName = v => 'Omni-' + v + '-x86_64.flatpak';
const MAX_BYTES = 800 * 1024 * 1024;

// Exécuté sur l'ordinateur, une fois Omni fermé. $1 identifiant, $2 fichier, $3 journal, $4 « 1 » : rouvrir Omni ensuite.
const INSTALL = [
  'id="$1"; file="$2"; log="$3"; again="$4"',
  'n=0; while flatpak ps --columns=application 2>/dev/null | grep -qxF "$id" && [ "$n" -lt 240 ]; do sleep 0.5; n=$((n+1)); done',
  'scope=--system',
  'flatpak info --user "$id" >/dev/null 2>&1 && scope=--user',
  'if flatpak install "$scope" -y --noninteractive --or-update --bundle "$file" >"$log" 2>&1; then rm -f -- "$file" "$log"; else echo "ECHEC" >>"$log"; fi',
  '[ "$again" = 1 ] && exec flatpak run "$id" >/dev/null 2>&1',
  'exit 0'
].join('\n');

class FlatpakUpdater extends EventEmitter {
  // o : { host (core/flathost.js), installed, fetchImpl, quit(), log, dir, spawn, fs }
  constructor(o) {
    super();
    this.host = o.host;
    this.installed = String(o.installed || '');
    this.fetchImpl = o.fetchImpl || ((u, init) => fetch(u, init));
    this.quit = o.quit || (() => {});
    this.log = o.log || (() => {});
    this.spawn = o.spawn || spawn;
    this.fs = o.fs || nodefs.promises;
    this.dir = o.dir || path.join(o.host.home, '.cache', 'omni-gaming-updater');
    this.autoDownload = true;
    this.autoInstallOnAppQuit = true;
    this.latest = null;
    this.file = '';
    this.started = false;
    this._job = null;
  }

  async checkForUpdates() {
    const res = await this.fetchImpl(LATEST, { headers: { 'User-Agent': 'Omni-Gaming', Accept: 'application/vnd.github+json' } });
    if (!res || !res.ok) {
      const code = res ? res.status : 0;
      throw new Error(code === 404 ? '404 : aucune version publiée' : code === 403 || code === 429 ? '403 rate limit' : 'GitHub ne répond pas (code ' + code + ')');
    }
    const release = await res.json();
    const version = cleanVersion(release && release.tag_name);
    const asset = version && (Array.isArray(release.assets) ? release.assets : []).find(a => a && a.name === assetName(version));
    if (!asset || compareVersions(version, this.installed) <= 0 || !DOWNLOAD.test(String(asset.browser_download_url || ''))) {
      this.latest = null;
      this.emit('update-not-available', { version: this.installed });
      return { updateInfo: { version: this.installed } };
    }
    const sum = /^sha256:([0-9a-f]{64})$/i.exec(String(asset.digest || ''));
    this.latest = { version, url: asset.browser_download_url, size: Number(asset.size) || 0, sha256: sum ? sum[1].toLowerCase() : '' };
    const info = { version, releaseNotes: typeof release.body === 'string' ? release.body : '' };
    this.emit('update-available', info);
    if (this.autoDownload) this.downloadUpdate().catch(e => this.emit('error', e));
    return { updateInfo: info };
  }

  downloadUpdate() {
    if (!this._job) this._job = this._download().finally(() => { this._job = null; });
    return this._job;
  }

  async _download() {
    const x = this.latest;
    if (!x) throw new Error('aucune version à télécharger');
    if (!x.sha256) throw new Error('empreinte de vérification absente : mise à jour refusée par sécurité');
    const file = path.join(this.dir, assetName(x.version));
    if (this.file === file) { this.emit('update-downloaded', { version: x.version }); return [file]; }
    await this.fs.mkdir(this.dir, { recursive: true });
    for (const n of await this.fs.readdir(this.dir)) if (/\.flatpak(\.part)?$/.test(n)) await this.fs.rm(path.join(this.dir, n), { force: true });
    const part = file + '.part';
    const res = await this.fetchImpl(x.url, { headers: { 'User-Agent': 'Omni-Gaming' } });
    if (!res || !res.ok || !res.body) throw new Error('téléchargement impossible (code ' + (res ? res.status : 0) + ')');
    const hash = crypto.createHash('sha256');
    const started = Date.now();
    let done = 0, shown = 0;
    const count = new Transform({
      transform: (chunk, enc, next) => {
        done += chunk.length;
        if (done > MAX_BYTES) { next(new Error('fichier beaucoup trop gros')); return; }
        hash.update(chunk);
        if (Date.now() - shown > 250) {
          shown = Date.now();
          this.emit('download-progress', { percent: x.size ? done * 100 / x.size : 0, transferred: done, total: x.size, bytesPerSecond: done * 1000 / Math.max(1, shown - started) });
        }
        next(null, chunk);
      }
    });
    try {
      await pipeline(Readable.from(res.body), count, nodefs.createWriteStream(part));
      if (hash.digest('hex') !== x.sha256) throw new Error('l\'empreinte du fichier ne correspond pas : fichier rejeté');
      await this.fs.rename(part, file);
    } catch (e) {
      await this.fs.rm(part, { force: true }).catch(() => {});
      throw e;
    }
    this.file = file;
    this.emit('update-downloaded', { version: x.version });
    return [file];
  }

  _install(again) {
    if (!this.file || this.started) return false;
    this.started = true;
    // « setsid -f » : « flatpak-spawn » rend la main tout de suite, sinon le script attendrait la fermeture d'un Omni qu'il garde lui-même ouvert.
    const args = ['--host', '--directory=/', 'setsid', '-f', 'sh', '-c', INSTALL, 'omni-maj', this.host.id, this.file, path.join(this.dir, 'maj.log'), again ? '1' : ''];
    const child = this.spawn('flatpak-spawn', args, { detached: true, stdio: 'ignore' });
    child.on('error', e => this.log('Mise à jour Flatpak : ' + e.message));
    child.unref();
    return true;
  }

  // « Redémarrer et installer ».
  quitAndInstall() {
    if (this._install(true)) this.quit();
  }

  // Fermeture ordinaire avec une version déjà téléchargée.
  installOnQuit() {
    if (this.autoInstallOnAppQuit) this._install(false);
  }

  // Au démarrage : si la dernière installation a échoué, on le note dans journal.txt.
  async reportLast() {
    const file = path.join(this.dir, 'maj.log');
    let text = '';
    try { text = String(await this.fs.readFile(file, 'utf8')); } catch (e) { return false; }
    await this.fs.rm(file, { force: true }).catch(() => {});
    if (!/ECHEC\s*$/.test(text)) return false;
    this.log('Mise à jour Flatpak : l\'installation précédente a échoué (' + text.replace(/\s+/g, ' ').replace(/ECHEC\s*$/, '').trim().slice(-200) + ').');
    return true;
  }
}

module.exports = { FlatpakUpdater, INSTALL, assetName, LATEST };
