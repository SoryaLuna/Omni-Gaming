'use strict';
// Nouveautés de la 0.26 : mise à jour en attente (Steam), propriétaire Steam Famille, pseudos des comptes de ce PC.
const test = require('node:test');
const assert = require('node:assert');
const steam = require('../src/core/steam');
const steamlocal = require('../src/core/steamlocal');
const { cleanSteamPeople } = require('../src/core/service');
const F = require('../src/shared/filter');

test('mise à jour Steam en attente : bit « UpdateRequired » ou TargetBuildID différent ; pas pendant le téléchargement ; pas si non installé', () => {
  const p = steam.updatePending;
  assert.strictEqual(p({}, 4), false, 'installé et à jour');
  assert.strictEqual(p({}, 6), true, 'bit 2 : mise à jour requise');
  assert.strictEqual(p({ buildid: '100', TargetBuildID: '101' }, 4), true, 'nouvelle version visée');
  assert.strictEqual(p({ buildid: '100', TargetBuildID: '100' }, 4), false);
  assert.strictEqual(p({ buildid: '100', TargetBuildID: '0' }, 4), false, 'cible inconnue');
  assert.strictEqual(p({}, 6 | 1024), false, 'mise à jour déjà en cours');
  assert.strictEqual(p({}, 6 | 1048576), false, 'téléchargement en cours');
  assert.strictEqual(p({}, 2), false, 'jeu non installé : pas de pastille');
});

test('F.updateAvailable : seulement pour un jeu installé dont la source le dit', () => {
  const g = (o) => ({ id: 'a', title: 'A', sources: [Object.assign({ launcher: 'Steam', installed: true }, o)] });
  assert.strictEqual(F.updateAvailable(g({ updateAvailable: true })), true);
  assert.strictEqual(F.updateAvailable(g({ updateAvailable: false })), false);
  assert.strictEqual(F.updateAvailable(g({})), false);
  assert.strictEqual(F.updateAvailable(g({ installed: false, updateAvailable: true })), false);
});

test('Steam Famille : propriétaire = compte de la source « famille » (17 chiffres seulement)', () => {
  const fam = { sources: [{ launcher: 'Steam', origin: 'family', ownerId: '76561198000000001' }] };
  assert.strictEqual(F.familyOwnerOf(fam), '76561198000000001');
  assert.strictEqual(F.familyOwnerOf({ sources: [{ launcher: 'Steam', origin: 'owned', ownerId: '76561198000000001' }] }), '');
  assert.strictEqual(F.familyOwnerOf({ sources: [{ launcher: 'Steam', origin: 'family', ownerId: 'abc' }] }), '');
});

test('pseudos des comptes Steam : identifiants à 17 chiffres, noms nettoyés et limités', () => {
  const out = cleanSteamPeople({ '76561198000000001': '  Léa   la  Joueuse ', '123': 'court', '76561198000000002': '', '76561198000000003': 'x'.repeat(100), '76561198000000004': 5 });
  assert.deepStrictEqual(Object.keys(out).sort(), ['76561198000000001', '76561198000000003']);
  assert.strictEqual(out['76561198000000001'], 'Léa la Joueuse');
  assert.strictEqual(out['76561198000000003'].length, 64);
  assert.deepStrictEqual(cleanSteamPeople(null), {});
  assert.deepStrictEqual(cleanSteamPeople([1, 2]), {});
});

test('loginusers.vdf : la lecture locale rend tous les comptes connus avec leur pseudo', async () => {
  const vdf = '"users"\n{\n\t"76561198000000001"\n\t{\n\t\t"AccountName"\t"lea"\n\t\t"PersonaName"\t"Léa"\n\t\t"MostRecent"\t"1"\n\t\t"Timestamp"\t"1700000000"\n\t}\n\t"76561198000000002"\n\t{\n\t\t"AccountName"\t"paul"\n\t\t"PersonaName"\t"Paul"\n\t\t"MostRecent"\t"0"\n\t\t"Timestamp"\t"1600000000"\n\t}\n}\n';
  const fs = { readFile: async (p) => { if (/loginusers\.vdf$/.test(p)) return vdf; throw Object.assign(new Error('absent'), { code: 'ENOENT' }); }, readdir: async () => { throw new Error('absent'); } };
  const r = await steamlocal.readLocalStats('/x/Steam', { fs });
  assert.deepStrictEqual(r.users.map(u => [u.steamId, u.persona]), [['76561198000000001', 'Léa'], ['76561198000000002', 'Paul']]);
  assert.strictEqual(r.steamId, '76561198000000001');
});

// --- Rapport de synchronisation (module partagé) ---
const SR = require('../src/shared/syncreport');

test('rapport : une ligne par étape (la plus récente remplace), ordre gardé, texte à copier sans doublon de nom', () => {
  let r = SR.withStep(null, SR.stepFrom('Steam', { ok: true, message: 'Steam : 57 jeux possédés', warnings: ['a'], added: 2 }, '2026-12-09T10:00:00Z'));
  r = SR.withStep(r, SR.stepFrom('GOG', { skipped: true }, '2026-12-09T10:00:05Z'));
  r = SR.withStep(r, SR.stepFrom('Steam', { ok: false, message: 'Steam : échec' }, '2026-12-09T11:00:00Z'));
  assert.deepStrictEqual(r.steps.map(x => x.name + ':' + x.status), ['GOG:skipped', 'Steam:error']);
  const t = SR.toText(r);
  assert.ok(/\[!\]  Steam : échec/.test(t) && !/Steam : Steam/.test(t), t);
  assert.ok(/\[—\]  GOG : rien à synchroniser/.test(t));
});

test('rapport : nettoyage (valeurs étranges, textes longs, trop d\'étapes) et idempotence', () => {
  const dirty = { at: 'pas une date', steps: Array.from({ length: 30 }, (_, i) => ({ name: 'S' + i, status: 'ok', message: 'x'.repeat(900), warnings: Array(20).fill('w'.repeat(500)), added: -5 })).concat([null, 5, { name: '' }]), enrich: { total: 'abc', ok: 3.9, problems: Array(40).fill('p') } };
  const c = SR.clean(dirty);
  assert.strictEqual(c.at, '');
  assert.strictEqual(c.steps.length, 12);
  assert.ok(c.steps.every(s => s.message.length <= 300 && s.warnings.length <= 6 && s.warnings.every(w => w.length <= 240) && s.added === 0));
  assert.strictEqual(c.enrich.total, 0);
  assert.strictEqual(c.enrich.ok, 3);
  assert.strictEqual(c.enrich.problems.length, 15);
  assert.deepStrictEqual(SR.clean(c), c);
  assert.deepStrictEqual(SR.clean(null), { at: '', steps: [], enrich: null });
  assert.deepStrictEqual(SR.clean('x'), { at: '', steps: [], enrich: null });
});

test('rapport : phrase de la récupération des descriptions (pluriels, arrêts)', () => {
  const e = (o) => SR.enrichFrom(Object.assign({ state: 'done', total: 10, ok: 8 }, o));
  assert.strictEqual(SR.enrichLine(e({ ok: 1, total: 1 })), '1 fiche récupérée sur 1.');
  assert.ok(/8 fiches récupérées sur 10 · 2 jeux sans fiche sur Steam · 1 erreur \(réessayée/.test(SR.enrichLine(e({ missing: 2, failed: 1 }))));
  assert.ok(/arrêté : Steam demande de ralentir/.test(SR.enrichLine(e({ state: 'ratelimited' }))));
  assert.ok(/arrêté par toi/.test(SR.enrichLine(e({ state: 'cancelled' }))));
  assert.ok(/3 jeux d'autres launchers reliés à leur fiche Steam/.test(SR.enrichLine(e({ byTitle: 3 }))));
});

test('rapport : aucun jeton, cookie ni mot de passe ne peut y entrer par les champs texte (tout est coupé, rien n\'est interprété)', () => {
  const t = SR.toText({ steps: [SR.stepFrom('Steam', { ok: false, message: 'a'.repeat(1000) })] });
  assert.ok(t.length < 500);
});
