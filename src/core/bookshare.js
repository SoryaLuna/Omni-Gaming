// SPDX-License-Identifier: GPL-3.0-or-later
// 2.0.1 (demandé) : les livres passent entre le PC et le téléphone par le même QR code que le reste, sur le Wi-Fi de la maison, en petits morceaux.
// Seuls les livres choisis partent (au PC comme au téléphone) ; un livre présent des deux côtés n'est jamais renvoyé : seules la place lue et les
// marque-pages se mettent à jour. Un envoi coupé reprend là où il s'est arrêté.
'use strict';
const fs = require('fs');
const path = require('path');
const B = require('../lecture/books/formats');
const { ID } = require('./books');

const CHUNK = 1024 * 1024;
const MAX_SIZE = 2 * 1024 * 1024 * 1024;
const MAX_BOOKS = 2000;

const goodMeta = m => !!m && ID.test(m.id) && B.FORMATS.includes(m.format) && Number.isInteger(m.size) && m.size > 0 && m.size <= MAX_SIZE;

function createBookShare({ store, onProgress, log }) {
  let plan = null;   // l'échange en cours : ce qui doit partir et arriver
  const partOf = id => path.join(store.dir, id + '.recu');
  const partSize = id => { try { return fs.statSync(partOf(id)).size; } catch (e) { return 0; } };
  const tell = title => {
    if (!plan || !onProgress) return;
    let done = 0;
    for (const v of plan.moved.values()) done += v;
    onProgress({ done: Math.min(done, plan.total), total: plan.total, title: title || '' });
  };

  return {
    CHUNK,
    /** Le téléphone présente ses livres ; on répond avec ce qu'il y a à échanger. */
    start(demand) {
      const list = (demand && Array.isArray(demand.list) ? demand.list : []).filter(e => e && ID.test(e.id)).slice(0, MAX_BOOKS);
      const offer = (demand && Array.isArray(demand.offer) ? demand.offer : []).filter(goodMeta).slice(0, MAX_BOOKS);
      const mine = new Map(store.list().map(b => [b.id, b]));
      const merged = {};
      for (const entry of list) {
        if (!mine.has(entry.id)) continue;
        store.mergeOne(entry.id, entry);
        const m = store.meta(store.get(entry.id));
        merged[entry.id] = { pos: m.pos, posAt: m.posAt, ratio: m.ratio, marks: m.marks, removedMarks: m.removedMarks };
      }
      const onPhone = new Set(list.map(e => e.id));
      const chosen = (store.settings().send || []).filter(id => mine.has(id) && !onPhone.has(id));
      const send = chosen.map(id => store.meta(store.get(id)));
      const wanted = offer.filter((m, i, a) => !mine.has(m.id) && a.findIndex(x => x.id === m.id) === i);
      plan = {
        send: new Map(send.map(m => [m.id, m])), want: new Map(wanted.map(m => [m.id, m])), moved: new Map(),
        total: send.reduce((n, m) => n + m.size, 0) + wanted.reduce((n, m) => n + m.size, 0), got: 0, sent: new Set()
      };
      for (const m of wanted) plan.moved.set(m.id, Math.min(partSize(m.id), m.size));
      return { send, want: wanted.map(m => ({ id: m.id, at: Math.min(partSize(m.id), m.size) })), merged, chunk: CHUNK };
    },

    /** Une demande de morceau (ou la fin). */
    async handle(d) {
      if (!plan || !d || typeof d !== 'object') return { error: 'fini' };
      if (d.done) {
        const result = { ok: true, got: plan.got, sent: plan.sent.size };
        plan = null;
        return result;
      }
      if (typeof d.get === 'string') {
        const meta = plan.send.get(d.get);
        const at = Number(d.at);
        if (!meta || !Number.isInteger(at) || at < 0 || at >= meta.size) return { error: 'refus' };
        const data = await store.read(meta.id, at, CHUNK);
        plan.moved.set(meta.id, at + data.length);
        if (at + data.length >= meta.size) plan.sent.add(meta.id);
        tell(meta.title);
        return { id: meta.id, at, size: meta.size, data: Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64') };
      }
      if (typeof d.put === 'string') {
        const meta = plan.want.get(d.put);
        if (!meta || typeof d.data !== 'string' || d.data.length > CHUNK * 2) return { error: 'refus' };
        const have = partSize(meta.id);
        if (Number(d.at) !== have) return { id: meta.id, next: have };
        const bytes = Buffer.from(d.data, 'base64');
        if (!bytes.length || have + bytes.length > meta.size) return { error: 'refus' };
        fs.mkdirSync(store.dir, { recursive: true });
        await fs.promises.appendFile(partOf(meta.id), bytes);
        const next = have + bytes.length;
        plan.moved.set(meta.id, next);
        tell(meta.title);
        if (next < meta.size) return { id: meta.id, next };
        try {
          await store.adopt(partOf(meta.id), meta);
          plan.got++;
          plan.want.delete(meta.id);
          return { id: meta.id, next, done: true };
        } catch (e) {
          fs.rmSync(partOf(meta.id), { force: true });
          if (log) log('Livres : un livre reçu du téléphone a été refusé (' + (e && e.code ? e.code : 'erreur') + ').');
          return { id: meta.id, error: 'abime' };
        }
      }
      return { error: 'refus' };
    }
  };
}

module.exports = { createBookShare, CHUNK, goodMeta };
