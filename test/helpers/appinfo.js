'use strict';
// Fabrique de faux fichiers appinfo.vdf (binaire) pour les tests : v28 = clés en texte, v29 = table des chaînes.
function kvWrite(obj, keyOut) {
  const parts = [];
  const cstr = s => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]);
  const i32 = n => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
  const walk = (o) => {
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object') { parts.push(Buffer.from([0]), keyOut(k)); walk(v); parts.push(Buffer.from([8])); }
      else if (typeof v === 'string') parts.push(Buffer.from([1]), keyOut(k), cstr(v));
      else parts.push(Buffer.from([2]), keyOut(k), i32(v));
    }
  };
  return { walk, parts };
}
function buildAppInfo(version, apps) {
  const table = [];
  const keyOut = version >= 0x29 ? (k) => { let i = table.indexOf(k); if (i < 0) { table.push(k); i = table.length - 1; } const b = Buffer.alloc(4); b.writeUInt32LE(i); return b; } : (k) => Buffer.concat([Buffer.from(k, 'utf8'), Buffer.from([0])]);
  const entries = [];
  for (const [appid, tree] of Object.entries(apps)) {
    const w = kvWrite(tree, keyOut);
    w.parts.push(Buffer.from([8]));   // fin de l'arbre racine
    const kv = Buffer.concat([Buffer.from([0]), keyOut('appinfo'), ...(() => { const x = kvWrite({}, keyOut); return x.parts; })(), ...(() => { const y = kvWrite(tree, keyOut); y.walk(tree); return y.parts; })(), Buffer.from([8])]);
    const head = Buffer.alloc(version >= 0x28 ? 4 + 4 + 8 + 20 + 4 + 20 : 4 + 4 + 8 + 20 + 4);
    const body = Buffer.concat([head, kv]);
    const eh = Buffer.alloc(8); eh.writeUInt32LE(Number(appid)); eh.writeUInt32LE(body.length, 4);
    entries.push(eh, body);
  }
  const end = Buffer.alloc(4);
  const hdr = Buffer.alloc(version >= 0x29 ? 16 : 8);
  hdr.writeUInt32LE(0x07564400 + version); hdr.writeUInt32LE(1, 4);
  const mid = Buffer.concat([hdr, ...entries, end]);
  if (version < 0x29) return mid;
  mid.writeBigInt64LE(BigInt(mid.length), 8);
  const cnt = Buffer.alloc(4); cnt.writeUInt32LE(table.length);
  return Buffer.concat([mid, cnt, ...table.map(s => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]))]);
}


module.exports = { buildAppInfo };
