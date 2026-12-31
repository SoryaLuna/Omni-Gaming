'use strict';
// 1.3.3 (demandé) : la rareté des cartes du Booster. Mêmes noms et mêmes chances pour le booster, la collection et le programme.
// Poids sur 1000 : Commune 59,9 %, Peu commune 25 %, Rare 10 %, Holo 3,5 %, Full art 1 %, Chromatique 0,5 %, Omni (full art chromatique) 0,1 %.
// La rareté ne change rien au jeu tiré : le tirage de la roue est fait avant.
// 1.3.4 (demandé) : le booster de la collection a au moins une carte « Holo ». Celui de la Roue ne rejoint pas la collection :
// cartes « Commune » ou « Peu commune », et la gagnante « Rare ».
(function (factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else window.OmniRarity = lib;
})(function () {
  const LIST = [
    { id: 'commune', name: 'Commune', weight: 599, mark: '●' },
    { id: 'peucommune', name: 'Peu commune', weight: 250, mark: '◆' },
    { id: 'rare', name: 'Rare', weight: 100, mark: '★' },
    { id: 'holo', name: 'Holo', weight: 35, mark: '★★' },
    { id: 'fullart', name: 'Full art', weight: 10, mark: '★★★' },
    { id: 'chroma', name: 'Chromatique', weight: 5, mark: '✦' },
    { id: 'omni', name: 'Omni', weight: 1, mark: '◎' }
  ];
  const PACK_MIN = 'holo';          // collection : la meilleure carte d'un booster
  const WHEEL_WIN = 'rare';         // Roue : la carte gagnante
  const WHEEL_MAX = 'peucommune';   // Roue : les autres cartes, au plus
  const index = id => LIST.findIndex(r => r.id === id);
  const get = id => LIST[index(id)] || LIST[0];

  // pick(n) : un entier au hasard dans [0, n[. min / max : rareté la plus basse / la plus haute permise.
  function draw(pick, min, max) {
    const pool = LIST.slice(Math.max(0, min ? index(min) : 0), max ? index(max) + 1 : LIST.length);
    const total = pool.reduce((s, r) => s + r.weight, 0);
    let x = pick(total);
    for (const r of pool) { if (x < r.weight) return r.id; x -= r.weight; }
    return pool[pool.length - 1].id;
  }

  // Les images qui couvrent toute la carte.
  const fullArt = id => index(id) >= index('fullart');

  return { LIST, PACK_MIN, WHEEL_WIN, WHEEL_MAX, index, get, draw, fullArt };
});
