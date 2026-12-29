// SPDX-License-Identifier: GPL-3.0-or-later
// Suit la position dans la page lue et tient le marque-page à jour (voir ReaderActivity.java).
'use strict';
const urls = require('./urls');
const library = require('./library');
const network = require('./network');
const { READS } = require('./store');
const { stamp } = require('./merge');

class Session {
  /**
   * page : { url(), run(code) → Promise }, le navigateur de lecture.
   * ui : { title(texte), followed(vrai/faux), toast(message) }.
   */
  constructor({ store, script, page, ui }) {
    this.store = store;
    this.script = script;
    this.page = page;
    this.ui = ui;
    this.resumeId = null;      // suivi en cours de reprise
    this.currentPage = '';     // adresse canonique affichée
    this.userScrolled = false; // la lectrice a fait défiler cette page
    this.clicked = false;      // elle a cliqué dans la page depuis le dernier changement d'adresse
    this.warnedFailure = false;
    this.lastSeen = '';
    this.seen = 0;
    this.lastResult = null;    // dernière position lue dans la page
    this.pending = null;       // lecture de position en cours
    this.interrupted = false;  // connexion coupée : la page affichée est peut-être incomplète
    this.sheet = null;         // dernière fiche de série vue : {url, title, cover}
  }

  /** Prépare une ouverture ; renvoie l'adresse à charger, ou null. */
  open({ readId, url }) {
    if (readId) {
      const read = this.store.byId(READS, readId);
      if (!read) return null;
      this.resumeId = readId;
      return read.url;
    }
    return url || null;
  }

  navigated(url) {
    const now = urls.canonical(url);
    if (now === this.currentPage) return;
    // partie ailleurs d'un clic : la reprise en cours est abandonnée (une redirection, elle, la garde)
    if (this.clicked) this.resumeId = null;
    this.clicked = false;
    this.currentPage = now;
    this.userScrolled = false;
    this.warnedFailure = false;
    this.lastResult = null;
  }

  /** Clic dans la page : la reprise est finie, la lectrice a la main. */
  pressed() {
    this.clicked = true;
    if (this.lastResult && this.lastResult.state !== 'running') this.resumeId = null;
  }

  /** Molette, clavier ou glissement : un vrai défilement. */
  scrolled() {
    if (this.userScrolled) return;
    this.userScrolled = true;
    this.resumeId = null;
    this.page.run('window.__mp && window.__mp.cancel()').catch(() => {});
  }

  reloading() {
    this.userScrolled = false;
    this.clicked = false;
  }

  /** Page précédente ou suivante : la reprise en cours est abandonnée. */
  left() {
    this.resumeId = null;
  }

  /** Lit la position dans la page et, au chargement, demande à la retrouver. */
  tick() {
    if (!this.pending) this.pending = this.look().finally(() => { this.pending = null; });
    return this.pending;
  }

  /** Avant de fermer : une lecture toute fraîche, même si une autre était en cours. */
  async flush() {
    await this.pending;
    await this.tick();
  }

  async look() {
    const url = this.page.url();
    if (!url || !urls.canonical(url)) return;
    let saved = null;
    if (!this.userScrolled) {
      let read = null;
      if (this.resumeId) {
        const r = this.store.byId(READS, this.resumeId);
        if (r && urls.samePath(r.url, url)) read = r;
      }
      if (!read) {
        const r = this.store.findRead(url);
        if (r && urls.canonical(r.url) === urls.canonical(url)) read = r;
      }
      if (read) saved = read.pos || null;
    }
    // « __mp » est absent sur une page de vérification anti-robot, qu'on laisse intacte
    const code = this.script + ';window.__mp && window.__mp.step(' + JSON.stringify(saved) + ','
        + JSON.stringify(url) + ')';
    try {
      this.position(await this.page.run(code));
    } catch (e) {
      // page en train de changer : on réessaiera au prochain passage
    }
  }

  position(result) {
    if (!result || typeof result.url !== 'string' || !result.pos) return;
    const url = result.url;
    const canonical = urls.canonical(url);
    if (!canonical || canonical !== urls.canonical(this.page.url())) return;
    this.lastResult = result;
    this.ui.title(result.title || '');

    // on attend de voir deux fois la même adresse avant d'enregistrer
    this.seen = canonical === this.lastSeen ? this.seen + 1 : 1;
    this.lastSeen = canonical;

    if (result.state === 'failed' && !this.warnedFailure) {
      this.warnedFailure = true;
      this.ui.toast('Position exacte introuvable sur cette page');
    }
    this.noteCover(result, url);
    this.record(result, url, canonical);
    if (result.state === 'done' && this.seen >= 2) this.resumeId = null;
  }

  /** La couverture proposée par la page : prise sur la fiche d'une série, jamais sur un chapitre. */
  noteCover(result, url) {
    if (result.first && this.seen >= 2) this.notePage(url, result.first);
    if (!result.cover || this.seen < 2 || result.reader || urls.analyze(url).chapter) return;
    this.sheet = { url, title: result.title || '', cover: result.cover };
    const read = this.store.findRead(url);
    if (read && !read.cover && this.usable(result.cover, read)) {
      read.cover = result.cover;
      this.store.put(READS, read);
    }
  }

  /** Sans affiche de série : la première page du chapitre lu sert de pochette, gardée sur ce PC. */
  notePage(url, image) {
    const read = this.store.findRead(url);
    if (!read || read.cover || !this.usable(image, read)) return;
    const key = 'page:' + read.id;
    const before = this.store.option(key, '');
    if (before === image) return;
    // la même image en tête d'une autre série : page d'annonce du site, pas une couverture
    if (this.store.all(READS).some(r => r.id !== read.id && this.store.option('page:' + r.id, '') === image)) return;
    this.store.setOption(key, image);
    if (before && this.ui.dropPicture) this.ui.dropPicture(before);
  }

  /** Ni un logo, ni l'image que le site met partout. */
  usable(cover, read) {
    if (/logo|favicon|default|placeholder|no[-_]?(image|cover)|banner/i.test(cover)) return false;
    return !this.store.all(READS).some(r => r.cover === cover && r.id !== read.id);
  }

  /** La fiche vue juste avant donne sa couverture à la série qu'on lit. Vrai si « read » a changé. */
  adopt(read, url) {
    const sheet = this.sheet;
    if (read.cover || !sheet || !urls.sameSite(sheet.url, url)) return false;
    const name = library.plain(read.title);
    if (!urls.isSeriesPage(sheet.url, url) && !(name.length >= 4 && library.plain(sheet.title).includes(name))) return false;
    if (!this.usable(sheet.cover, read)) return false;
    read.cover = sheet.cover;
    return true;
  }

  /** Une série « à lire » dont on ouvre un chapitre passe « en cours ». */
  begin(read, result) {
    if (library.statusOf(read) !== 'todo' || !(urls.analyze(result.url).chapter || result.reader)) return;
    read.status = 'reading';
    read.statusAt = stamp(Date.now(), read.statusAt);
  }

  /** Met à jour le marque-page de la série, s'il y a lieu. */
  record(result, url, canonical) {
    let read = this.store.findRead(url);
    let moved = false; // le site a changé de domaine pendant la reprise
    if (!read && this.resumeId) {
      const r = this.store.byId(READS, this.resumeId);
      if (r && urls.samePath(r.url, url)) {
        read = r;
        moved = true;
      }
    }
    const turned = !!result.turned; // page tournée dans un lecteur page par page
    if (turned) this.resumeId = null;
    this.ui.followed(!!read);
    if (!read) {
      this.autoFollow(result, url);
      return;
    }
    if (this.seen < 2) return;

    if (moved) {
      read.url = url; // nouvelle adresse, même position
      this.store.put(READS, read);
      return;
    }
    // « à lire » : parcourir sa fiche n'est pas encore la lire
    if (library.statusOf(read) === 'todo' && !result.reader && !urls.analyze(url).chapter) return;
    if (canonical !== urls.canonical(read.url)) {
      const followed = read.url;
      // le marque-page ne recule jamais sur la fiche de la série
      if (urls.isSeriesPage(url, followed) || canonical === urls.canonical(read.series || '')) return;
      // page rattachée par une règle apprise : elle doit contenir des pages à lire
      if (!urls.analyze(url).chapter && result.pos.page === undefined) return;
      // nouveau chapitre ; mais jamais tant qu'une reprise n'a pas abouti
      if (!this.resumeId) {
        if (urls.isSeriesPage(followed, url)) read.series = followed;
        this.begin(read, result);
        this.adopt(read, url);
        this.write(read, result);
      }
    } else if ((this.userScrolled || turned)
        && JSON.stringify(read.pos) !== JSON.stringify(result.pos)
        // pendant une coupure ou un chargement inachevé, le marque-page ne recule jamais
        && !((this.interrupted || result.busy) && network.behind(result.pos, read.pos))) {
      this.begin(read, result);
      this.adopt(read, url);
      this.write(read, result);
    }
  }

  /** Première lecture d'une série : le marque-page est créé sans rien demander. */
  autoFollow(result, url) {
    const page = urls.analyze(url);
    if (this.resumeId || this.store.option('skip:' + page.key, 0) === 1
        || !library.shouldFollow(page.chapter, urls.explicitChapter(url), !!result.reader,
            result.pos.page !== undefined, this.userScrolled || !!result.turned, this.seen)) return;
    const name = urls.seriesName(result.title, url);
    // notée « à lire » sous ce nom : c'est elle, pas une deuxième
    const waiting = this.store.all(READS).find(r => library.statusOf(r) === 'todo'
        && library.plain(r.title) === library.plain(name) && (!r.url || urls.sameSite(r.url, url)));
    const read = waiting || { title: name, added: Date.now() };
    this.begin(read, result);
    this.adopt(read, url);
    this.write(read, result);
    this.ui.followed(true);
    this.ui.toast('Lecture enregistrée : ' + read.title);
  }

  write(read, result) {
    read.url = urls.clean(result.url);
    read.page = result.title || '';
    read.pos = result.pos;
    this.store.moved(read);
    this.store.put(READS, read);
  }

  /** Ce que propose le bouton « + Suivre » / « ✓ Suivi » sur la page affichée. */
  followInfo() {
    const result = this.lastResult;
    if (!result) return null;
    const known = this.store.findRead(result.url);
    const reads = this.store.all(READS);
    const choices = reads.filter(r => !known || r.id !== known.id).map(r => ({ id: r.id, title: r.title }));
    if (!known) {
      // sur la fiche d'une série, on propose « à lire »
      return { known: null, suggestion: urls.seriesName(result.title, result.url), choices,
        later: !result.reader && !urls.analyze(result.url).chapter };
    }
    // rattacher n'a de sens que depuis la page où se trouve ce marque-page
    const movable = urls.canonical(known.url) === urls.canonical(result.url) && reads.length > 1;
    return { known: { id: known.id, title: known.title, status: library.statusOf(known) }, movable, choices };
  }

  follow(name, later) {
    const result = this.lastResult;
    if (!result) return;
    if (this.store.findRead(result.url)) return;
    this.store.setOption('skip:' + urls.analyze(result.url).key, 0);
    const read = { title: (name || '').trim() || urls.host(result.url), added: Date.now() };
    const chapter = urls.analyze(result.url).chapter;
    if (later) {
      read.status = 'todo';
      read.statusAt = read.added;
    }
    if (result.cover && !chapter && !result.reader && this.usable(result.cover, read)) read.cover = result.cover;
    else this.adopt(read, result.url);
    if (later && !chapter) { // une fiche : rien à reprendre, seulement à retrouver
      Object.assign(read, { url: urls.clean(result.url), series: urls.clean(result.url), page: result.title || '',
        updated: 0 });
      this.store.put(READS, read);
    } else this.write(read, result);
    this.ui.followed(true);
    if (later) {
      this.ui.toast('Ajoutée à « À lire » : ' + read.title);
    } else if (!chapter) {
      this.ui.toast('Fiche d\'une série ? Ouvre un chapitre et vérifie « ✓ Suivi »');
    }
  }

  unfollow(id) {
    const read = this.store.byId(READS, id);
    if (!read) return;
    this.store.remove(READS, id);
    // ne pas le recréer tout seul au prochain chapitre
    this.store.setOption('skip:' + urls.analyze(read.url).key, 1);
    this.resumeId = null;
    this.ui.followed(false);
  }

  /** Déplace ici le marque-page d'une série choisie ; « doublon » est alors supprimé. */
  moveHere(id, duplicate) {
    const result = this.lastResult;
    const read = this.store.byId(READS, id);
    if (!result || !read) return;
    // on apprend de ce choix pour les prochains chapitres de ce site
    const rule = urls.learn(read.url, result.url);
    if (rule) read.rule = rule;
    if (duplicate) this.store.remove(READS, duplicate, true);
    this.begin(read, result);
    this.write(read, result);
    this.ui.followed(true);
    this.ui.toast(rule ? 'C\'est noté : les prochains chapitres devraient être reconnus'
        : 'Marque-page déplacé. Au prochain chapitre, vérifie qu\'il a suivi');
  }
}

module.exports = { Session };
