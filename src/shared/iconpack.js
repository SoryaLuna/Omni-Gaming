(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OmniIconPack = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Icônes du mode console (1.0) : trois styles au choix dans Options › Mode console.
  //  - « ps5 »     : sculpté et lumineux (formes pleines, fond discret, bouts arrondis) ;
  //  - « xbox »    : tactile et géométrique (formes pleines, bouts carrés) ;
  //  - « classic » : les icônes en traits fins d'avant la 1.0 (dessinées dans app.js).
  // Les icônes « ps5 » et « xbox » viennent d'un prototype de l'auteur, grille 24 × 24 ; quelques-unes (boutique, redémarrer, quitter, synchroniser, chercher, réglages,
  // disque, flèche vers le bas) ont été dessinées dans le même esprit. Chaque icône est du dessin SVG « intérieur » (formes seulement : path, rect, circle, ellipse, line,
  // polyline, polygon), peint avec la couleur du texte (currentColor) ; seul le petit point de la cloche est bleu clair. Aucun script, aucun lien. Une icône sans équivalent
  // garde son dessin en traits fins.
  const STYLES = ['ps5', 'xbox', 'classic'];
  const DEFAULT_STYLE = 'ps5';
  const ALIASES = {
  home: 'home',
  grid: 'library',
  layers: 'collections',
  star: 'favorites',
  dice: 'random',
  users: 'social',
  cog: 'settings',
  bell: 'notifications',
  gift: 'gift',
  pad: 'controller',
  volume: 'audio',
  mute: 'muted',
  monitor: 'desktop',
  power: 'power',
  link: 'connection',
  plug: 'connection',
  gauge: 'system',
  cpu: 'system',
  drop: 'appearance',
  eye: 'accessibility',
  user: 'account',
  wrench: 'tools',
  db: 'data',
  help: 'help',
  info: 'info',
  back: 'back',
  shop: 'shop',
  restart: 'restart',
  exit: 'exit',
  sync: 'sync',
  search: 'search',
  sliders: 'sliders',
  disk: 'disk',
  down: 'download',   // 1.1.3 (demandé) : une flèche qui tombe dans un bac, pour dire « télécharger »
  chev: 'down'
};
  const PACKS = {
  ps5: {
    home: "<path d='M12 3.2L3.5 10.2C2.9 10.7 3.2 11.7 4 11.7H5.5V19.2C5.5 20.2 6.3 21 7.3 21H16.7C17.7 21 18.5 20.2 18.5 19.2V11.7H20C20.8 11.7 21.1 10.7 20.5 10.2L12 3.2Z' fill='currentColor' fill-opacity='0.28'/><path d='M12 3.2L3.5 10.2C2.9 10.7 3.2 11.7 4 11.7H5.5V19.2C5.5 20.2 6.3 21 7.3 21H9.8V15.4C9.8 14.5 10.5 13.8 11.4 13.8H12.6C13.5 13.8 14.2 14.5 14.2 15.4V21H16.7C17.7 21 18.5 20.2 18.5 19.2V11.7H20C20.8 11.7 21.1 10.7 20.5 10.2L12 3.2Z' fill='currentColor'/>",
    library: "<rect x='3.5' y='3.5' width='7.4' height='7.4' rx='2.4' fill='currentColor'/><rect x='13.1' y='3.5' width='7.4' height='7.4' rx='2.4' fill='currentColor' fill-opacity='0.45'/><rect x='3.5' y='13.1' width='7.4' height='7.4' rx='2.4' fill='currentColor' fill-opacity='0.45'/><rect x='13.1' y='13.1' width='7.4' height='7.4' rx='2.4' fill='currentColor'/>",
    collections: "<rect x='6' y='3.5' width='12' height='11' rx='2.6' fill='currentColor' fill-opacity='0.32'/><rect x='4.5' y='6.2' width='15' height='11' rx='2.8' fill='currentColor' fill-opacity='0.58'/><rect x='3' y='9' width='18' height='11.5' rx='3' fill='currentColor'/>",
    favorites: "<path d='M12 2.8L14.85 8.55L21.2 9.48L16.6 13.96L17.68 20.28L12 17.3L6.32 20.28L7.4 13.96L2.8 9.48L9.15 8.55L12 2.8Z' fill='currentColor'/><path d='M12 2.8L14.85 8.55L21.2 9.48L16.6 13.96L17.68 20.28L12 17.3V2.8Z' fill='#ffffff' fill-opacity='0.22'/>",
    random: "<rect x='3.5' y='3.5' width='17' height='17' rx='4.5' fill='currentColor' fill-opacity='0.3'/><path fill-rule='evenodd' clip-rule='evenodd' d='M8 3.5H16C18.4853 3.5 20.5 5.51472 20.5 8V16C20.5 18.4853 18.4853 20.5 16 20.5H8C5.51472 20.5 3.5 18.4853 3.5 16V8C3.5 5.51472 5.51472 3.5 8 3.5ZM8.5 9.8C9.21797 9.8 9.8 9.21797 9.8 8.5C9.8 7.78203 9.21797 7.2 8.5 7.2C7.78203 7.2 7.2 7.78203 7.2 8.5C7.2 9.21797 7.78203 9.8 8.5 9.8ZM15.5 9.8C16.218 9.8 16.8 9.21797 16.8 8.5C16.8 7.78203 16.218 7.2 15.5 7.2C14.782 7.2 14.2 7.78203 14.2 8.5C14.2 9.21797 14.782 9.8 15.5 9.8ZM12 13.3C12.718 13.3 13.3 12.718 13.3 12C13.3 11.282 12.718 10.7 12 10.7C11.282 10.7 10.7 11.282 10.7 12C10.7 12.718 11.282 13.3 12 13.3ZM8.5 16.8C9.21797 16.8 9.8 16.218 9.8 15.5C9.8 14.782 9.21797 14.2 8.5 14.2C7.78203 14.2 7.2 14.782 7.2 15.5C7.2 16.218 7.78203 16.8 8.5 16.8ZM15.5 16.8C16.218 16.8 16.8 16.218 16.8 15.5C16.8 14.782 16.218 14.2 15.5 14.2C14.782 14.2 14.2 14.782 14.2 15.5C14.2 16.218 14.782 16.8 15.5 16.8Z' fill='currentColor'/>",
    social: "<circle cx='16.5' cy='8.8' r='2.8' fill='currentColor' fill-opacity='0.45'/><path d='M14.2 18.8C14.5 16.1 16.3 14.4 18.8 14.4C20.5 14.4 21.8 15.2 22.3 16.7C22.6 17.6 21.9 18.8 20.9 18.8H14.2Z' fill='currentColor' fill-opacity='0.45'/><circle cx='9.2' cy='8.2' r='3.6' fill='currentColor'/><path d='M2.5 18.2C3 14.8 5.7 13 9.2 13C12.7 13 15.4 14.8 15.9 18.2C16.1 19.3 15.2 20.2 14.1 20.2H4.3C3.2 20.2 2.3 19.3 2.5 18.2Z' fill='currentColor'/>",
    settings: "<circle cx='12' cy='12' r='7.5' fill='currentColor' fill-opacity='0.28'/><path fill-rule='evenodd' clip-rule='evenodd' d='M10.4 2.8H13.6L14.2 5.2C14.8 5.4 15.4 5.8 15.9 6.2L18.3 5.5L19.9 8.3L18.1 10.1C18.2 10.7 18.3 11.3 18.3 12C18.3 12.7 18.2 13.3 18.1 13.9L19.9 15.7L18.3 18.5L15.9 17.8C15.4 18.2 14.8 18.6 14.2 18.8L13.6 21.2H10.4L9.8 18.8C9.2 18.6 8.6 18.2 8.1 17.8L5.7 18.5L4.1 15.7L5.9 13.9C5.8 13.3 5.7 12.7 5.7 12C5.7 11.3 5.8 10.7 5.9 10.1L4.1 8.3L5.7 5.5L8.1 6.2C8.6 5.8 9.2 5.4 9.8 5.2L10.4 2.8ZM12 15.2C13.7673 15.2 15.2 13.7673 15.2 12C15.2 10.2327 13.7673 8.8 12 8.8C10.2327 8.8 8.8 10.2327 8.8 12C8.8 13.7673 10.2327 15.2 12 15.2Z' fill='currentColor'/>",
    notifications: "<path d='M9.2 18.2H14.8C14.5 19.8 13.4 20.8 12 20.8C10.6 20.8 9.5 19.8 9.2 18.2Z' fill='currentColor' fill-opacity='0.55'/><path d='M12 3.2C8.4 3.2 5.8 6 5.8 9.6V13.4L4.2 15.6C3.7 16.3 4.2 17.2 5.1 17.2H18.9C19.8 17.2 20.3 16.3 19.8 15.6L18.2 13.4V9.6C18.2 6 15.6 3.2 12 3.2Z' fill='currentColor'/><circle cx='17.8' cy='5.8' r='2.6' fill='#7dd3fc'/>",
    controller: "<path d='M6.8 6.5H17.2C19.5 6.5 21.1 8.4 21.5 10.8L22.2 15.6C22.5 17.5 21.1 19 19.3 19C18.1 19 17.1 18.4 16.5 17.4L15.3 15.4H8.7L7.5 17.4C6.9 18.4 5.9 19 4.7 19C2.9 19 1.5 17.5 1.8 15.6L2.5 10.8C2.9 8.4 4.5 6.5 6.8 6.5Z' fill='currentColor' fill-opacity='0.32'/><path fill-rule='evenodd' clip-rule='evenodd' d='M7.2 7H16.8C18.8 7 20.3 8.6 20.7 10.7L21.3 15.1C21.6 16.8 20.3 18.2 18.7 18.2C17.7 18.2 16.8 17.7 16.3 16.8L15.1 14.8H8.9L7.7 16.8C7.2 17.7 6.3 18.2 5.3 18.2C3.7 18.2 2.4 16.8 2.7 15.1L3.3 10.7C3.7 8.6 5.2 7 7.2 7ZM7.5 9.2C7 9.2 6.6 9.6 6.6 10.1V10.8H5.9C5.4 10.8 5 11.2 5 11.7C5 12.2 5.4 12.6 5.9 12.6H6.6V13.3C6.6 13.8 7 14.2 7.5 14.2C8 14.2 8.4 13.8 8.4 13.3V12.6H9.1C9.6 12.6 10 12.2 10 11.7C10 11.2 9.6 10.8 9.1 10.8H8.4V10.1C8.4 9.6 8 9.2 7.5 9.2ZM16.8 11.1C17.4627 11.1 18 10.5627 18 9.9C18 9.23726 17.4627 8.7 16.8 8.7C16.1373 8.7 15.6 9.23726 15.6 9.9C15.6 10.5627 16.1373 11.1 16.8 11.1ZM15.1 13.3C15.7627 13.3 16.3 12.7627 16.3 12.1C16.3 11.4373 15.7627 10.9 15.1 10.9C14.4373 10.9 13.9 11.4373 13.9 12.1C13.9 12.7627 14.4373 13.3 15.1 13.3Z' fill='currentColor'/>",
    audio: "<path d='M11 4.8L6.6 8.5H4C3.1 8.5 2.4 9.2 2.4 10.1V13.9C2.4 14.8 3.1 15.5 4 15.5H6.6L11 19.2C11.8 19.9 13 19.3 13 18.2V5.8C13 4.7 11.8 4.1 11 4.8Z' fill='currentColor'/><path d='M16.2 8.6C17.6 9.8 18.4 11.3 18.4 12C18.4 12.7 17.6 14.2 16.2 15.4' stroke='currentColor' stroke-width='2.2' stroke-linecap='round'/><path d='M18.9 5.8C20.9 7.6 22 9.8 22 12C22 14.2 20.9 16.4 18.9 18.2' stroke='currentColor' stroke-opacity='0.48' stroke-width='2.2' stroke-linecap='round'/>",
    muted: "<path d='M11 4.8L6.6 8.5H4C3.1 8.5 2.4 9.2 2.4 10.1V13.9C2.4 14.8 3.1 15.5 4 15.5H6.6L11 19.2C11.8 19.9 13 19.3 13 18.2V5.8C13 4.7 11.8 4.1 11 4.8Z' fill='currentColor'/><path d='M16.4 9.6L21.4 14.4M21.4 9.6L16.4 14.4' stroke='currentColor' stroke-width='2.2' stroke-linecap='round'/>",
    desktop: "<rect x='2.8' y='4.2' width='18.4' height='12.6' rx='3.2' fill='currentColor' fill-opacity='0.3'/><rect x='4.3' y='5.7' width='15.4' height='9.6' rx='2' fill='currentColor'/><path d='M8.5 19.6H15.5' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/><path d='M12 16.8V19.6' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/>",
    power: "<circle cx='12' cy='12' r='9.2' fill='currentColor' fill-opacity='0.22'/><path d='M12 3.8V11.2' stroke='currentColor' stroke-width='2.6' stroke-linecap='round'/><path d='M7.1 6.7C5.4 8 4.4 10 4.4 12.3C4.4 16.5 7.8 19.9 12 19.9C16.2 19.9 19.6 16.5 19.6 12.3C19.6 10 18.6 8 16.9 6.7' stroke='currentColor' stroke-width='2.5' stroke-linecap='round'/>",
    connection: "<path d='M9 3V7.5M15 3V7.5' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/><path d='M6.5 7.5H17.5V12C17.5 14.8 15.4 17 12.7 17.3V21H11.3V17.3C8.6 17 6.5 14.8 6.5 12V7.5Z' fill='currentColor'/><rect x='6.5' y='7.5' width='11' height='3.2' fill='#ffffff' fill-opacity='0.22'/>",
    system: "<path d='M9 2.5V5M15 2.5V5M9 19V21.5M15 19V21.5M2.5 9H5M2.5 15H5M19 9H21.5M19 15H21.5' stroke='currentColor' stroke-width='2.2' stroke-linecap='round'/><rect x='5.2' y='5.2' width='13.6' height='13.6' rx='3.4' fill='currentColor' fill-opacity='0.34'/><rect x='8.2' y='8.2' width='7.6' height='7.6' rx='1.8' fill='currentColor'/>",
    appearance: "<path d='M12 2.8C12 2.8 5.2 10.1 5.2 14.8C5.2 18.6 8.2 21.4 12 21.4C15.8 21.4 18.8 18.6 18.8 14.8C18.8 10.1 12 2.8 12 2.8Z' fill='currentColor'/><path d='M9.4 15.2C9.4 13.6 10.5 11.7 12 9.8C13.5 11.7 14.6 13.6 14.6 15.2C14.6 16.7 13.4 17.8 12 17.8C10.6 17.8 9.4 16.7 9.4 15.2Z' fill='#ffffff' fill-opacity='0.28'/>",
    accessibility: "<path d='M2.4 12C4.5 7.8 8 5.6 12 5.6C16 5.6 19.5 7.8 21.6 12C19.5 16.2 16 18.4 12 18.4C8 18.4 4.5 16.2 2.4 12Z' fill='currentColor' fill-opacity='0.32'/><circle cx='12' cy='12' r='4.2' fill='currentColor'/><circle cx='13.2' cy='10.8' r='1.3' fill='#ffffff' fill-opacity='0.5'/>",
    account: "<circle cx='12' cy='12' r='9.4' fill='currentColor' fill-opacity='0.24'/><circle cx='12' cy='9.2' r='3.6' fill='currentColor'/><path d='M5.8 18.6C6.6 15.7 9 14.2 12 14.2C15 14.2 17.4 15.7 18.2 18.6C16.6 20.1 14.4 21 12 21C9.6 21 7.4 20.1 5.8 18.6Z' fill='currentColor'/>",
    tools: "<path fill-rule='evenodd' clip-rule='evenodd' d='M21 7.8C21 10.6 18.8 12.8 16 12.8C15.3 12.8 14.7 12.7 14.1 12.4L7.1 19.4C6.1 20.4 4.5 20.4 3.6 19.4C2.6 18.5 2.6 16.9 3.6 15.9L10.6 8.9C10.3 8.3 10.2 7.7 10.2 7C10.2 4.2 12.4 2 15.2 2C16.2 2 17.1 2.3 17.9 2.8L14.7 6L17 8.3L20.2 5.1C20.7 5.9 21 6.8 21 7.8ZM5.4 17.1C4.9 17.1 4.5 17.5 4.5 18C4.5 18.5 4.9 18.9 5.4 18.9C5.9 18.9 6.3 18.5 6.3 18C6.3 17.5 5.9 17.1 5.4 17.1Z' fill='currentColor'/><path d='M15.2 2C12.4 2 10.2 4.2 10.2 7C10.2 7.7 10.3 8.3 10.6 8.9L14.7 6L17.9 2.8C17.1 2.3 16.2 2 15.2 2Z' fill='#ffffff' fill-opacity='0.22'/>",
    data: "<ellipse cx='12' cy='6.2' rx='7.8' ry='3.2' fill='currentColor'/><path d='M4.2 9.4V12.8C4.2 14.6 7.7 16 12 16C16.3 16 19.8 14.6 19.8 12.8V9.4C18.1 10.7 15.2 11.4 12 11.4C8.8 11.4 5.9 10.7 4.2 9.4Z' fill='currentColor' fill-opacity='0.72'/><path d='M4.2 15.2V18.4C4.2 20.2 7.7 21.6 12 21.6C16.3 21.6 19.8 20.2 19.8 18.4V15.2C18.1 16.5 15.2 17.2 12 17.2C8.8 17.2 5.9 16.5 4.2 15.2Z' fill='currentColor' fill-opacity='0.45'/>",
    help: "<circle cx='12' cy='12' r='9.4' fill='currentColor' fill-opacity='0.28'/><path fill-rule='evenodd' clip-rule='evenodd' d='M12 2.6C6.80852 2.6 2.6 6.80852 2.6 12C2.6 17.1915 6.80852 21.4 12 21.4C17.1915 21.4 21.4 17.1915 21.4 12C21.4 6.80852 17.1915 2.6 12 2.6ZM12.1 7.2C10.1 7.2 8.7 8.4 8.7 10.1C8.7 10.7 9.1 11.1 9.7 11.1C10.2 11.1 10.6 10.7 10.7 10.2C10.8 9.5 11.3 9.1 12.1 9.1C12.9 9.1 13.5 9.6 13.5 10.3C13.5 10.9 13.1 11.3 12.3 11.8C11.4 12.3 11 12.9 11 13.8V14.2C11 14.8 11.4 15.2 12 15.2C12.6 15.2 13 14.8 13 14.2V14C13 13.5 13.3 13.2 14 12.8C15 12.2 15.6 11.3 15.6 10.2C15.6 8.4 14.1 7.2 12.1 7.2ZM12 18.2C12.718 18.2 13.3 17.618 13.3 16.9C13.3 16.182 12.718 15.6 12 15.6C11.282 15.6 10.7 16.182 10.7 16.9C10.7 17.618 11.282 18.2 12 18.2Z' fill='currentColor'/>",
    info: "<circle cx='12' cy='12' r='9.4' fill='currentColor' fill-opacity='0.28'/><path fill-rule='evenodd' clip-rule='evenodd' d='M12 2.6C6.80852 2.6 2.6 6.80852 2.6 12C2.6 17.1915 6.80852 21.4 12 21.4C17.1915 21.4 21.4 17.1915 21.4 12C21.4 6.80852 17.1915 2.6 12 2.6ZM12 9.4C12.7732 9.4 13.4 8.7732 13.4 8C13.4 7.2268 12.7732 6.6 12 6.6C11.2268 6.6 10.6 7.2268 10.6 8C10.6 8.7732 11.2268 9.4 12 9.4ZM12 11C11.3925 11 10.9 11.4925 10.9 12.1V16.4C10.9 17.0075 11.3925 17.5 12 17.5C12.6075 17.5 13.1 17.0075 13.1 16.4V12.1C13.1 11.4925 12.6075 11 12 11Z' fill='currentColor'/>",
    back: "<circle cx='12' cy='12' r='9.4' fill='currentColor' fill-opacity='0.22'/><path d='M14.2 7.5L9.5 12L14.2 16.5' stroke='currentColor' stroke-width='2.7' stroke-linecap='round' stroke-linejoin='round'/>",
    gift: "<rect x='4' y='10.5' width='16' height='10.3' rx='2.2' fill='currentColor' fill-opacity='0.35'/><rect x='2.8' y='6.8' width='18.4' height='4.2' rx='1.6' fill='currentColor'/><path d='M12 7V20.8' stroke='currentColor' stroke-width='2.4'/><path d='M12 6.8C10.8 3.4 6.6 2.9 6.6 5C6.6 6.6 9.4 6.8 12 6.8C14.6 6.8 17.4 6.6 17.4 5C17.4 2.9 13.2 3.4 12 6.8Z' stroke='currentColor' stroke-width='1.8' stroke-linejoin='round'/>",
    shop: "<path d='M5.2 8.2H18.8L19.9 19.2C20 20.1 19.3 20.8 18.4 20.8H5.6C4.7 20.8 4 20.1 4.1 19.2L5.2 8.2Z' fill='currentColor' fill-opacity='0.9'/><path d='M8.6 10.6V7.7C8.6 5.7 10.1 4.1 12 4.1C13.9 4.1 15.4 5.7 15.4 7.7V10.6' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/>",
    restart: "<circle cx='12' cy='12' r='9.2' fill='currentColor' fill-opacity='0.22'/><path d='M18.3 8.4A7 7 0 1 0 19 12.4' stroke='currentColor' stroke-width='2.5' stroke-linecap='round'/><path d='M18.9 4.6V8.9H14.6' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/>",
    exit: "<rect x='3.8' y='3.5' width='8.4' height='17' rx='2.2' fill='currentColor' fill-opacity='0.22'/><path d='M10 4H6.4C5.6 4 5 4.6 5 5.4V18.6C5 19.4 5.6 20 6.4 20H10' stroke='currentColor' stroke-width='2.5' stroke-linecap='round'/><path d='M14.6 8L18.6 12L14.6 16M18.4 12H9.8' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/>",
    sync: "<circle cx='12' cy='12' r='9.2' fill='currentColor' fill-opacity='0.22'/><path d='M18.6 11.2A6.8 6.8 0 0 0 6.6 7.6' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/><path d='M6.2 4.8V8.2H9.6' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/><path d='M5.4 12.8A6.8 6.8 0 0 0 17.4 16.4' stroke='currentColor' stroke-width='2.4' stroke-linecap='round'/><path d='M17.8 19.2V15.8H14.4' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/>",
    search: "<circle cx='10.6' cy='10.6' r='6.4' fill='currentColor' fill-opacity='0.22'/><circle cx='10.6' cy='10.6' r='6.4' stroke='currentColor' stroke-width='2.5' stroke-linecap='round'/><path d='M15.4 15.4L20.2 20.2' stroke='currentColor' stroke-width='3' stroke-linecap='round'/>",
    sliders: "<path d='M4 7H20M4 17H20' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-opacity='0.48'/><circle cx='9' cy='7' r='3' fill='currentColor'/><circle cx='15.4' cy='17' r='3' fill='currentColor'/>",
    disk: "<path fill-rule='evenodd' clip-rule='evenodd' d='M3.6 13.4L6.2 6C6.5 5.2 7.2 4.7 8 4.7H16C16.8 4.7 17.5 5.2 17.8 6L20.4 13.4V18.2C20.4 19 19.7 19.7 18.9 19.7H5.1C4.3 19.7 3.6 19 3.6 18.2V13.4ZM8.9 16.5C8.9 15.8 8.3 15.2 7.6 15.2C6.9 15.2 6.3 15.8 6.3 16.5C6.3 17.2 6.9 17.8 7.6 17.8C8.3 17.8 8.9 17.2 8.9 16.5Z' fill='currentColor'/><path d='M4 13.2H20' stroke='currentColor' stroke-width='1.6' stroke-linecap='round' stroke-opacity='0.4'/>",
    download: "<path d='M4.2 13.6V17.6C4.2 19 5.3 20.2 6.8 20.2H17.2C18.7 20.2 19.8 19 19.8 17.6V13.6' stroke='currentColor' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'/><path d='M12 3.4V14M7.6 10L12 14.4L16.4 10' stroke='currentColor' stroke-width='2.7' stroke-linecap='round' stroke-linejoin='round'/>",
    down: "<path d='M7 9.6L12 14.8L17 9.6' stroke='currentColor' stroke-width='2.7' stroke-linecap='round' stroke-linejoin='round'/>"
  },
  xbox: {
    home: "<path fill-rule='evenodd' clip-rule='evenodd' d='M12 3L3 10.5V12H5.5V20.5H18.5V12H21V10.5L12 3ZM10 14.5H14V20.5H10V14.5Z' fill='currentColor'/>",
    library: "<rect x='3.5' y='3.5' width='7.5' height='7.5' rx='1.6' fill='currentColor'/><rect x='13' y='3.5' width='7.5' height='7.5' rx='1.6' fill='currentColor'/><rect x='3.5' y='13' width='7.5' height='7.5' rx='1.6' fill='currentColor'/><rect x='13' y='13' width='7.5' height='7.5' rx='1.6' fill='currentColor'/>",
    collections: "<path d='M5 4H19V6.5H5V4Z' fill='currentColor'/><path d='M4 7.8H20V10.3H4V7.8Z' fill='currentColor'/><rect x='3' y='11.5' width='18' height='9' rx='1.8' fill='currentColor'/>",
    favorites: "<path d='M12 2.6L14.95 8.58L21.55 9.54L16.77 14.2L17.9 20.77L12 17.67L6.1 20.77L7.23 14.2L2.45 9.54L9.05 8.58L12 2.6Z' fill='currentColor'/>",
    random: "<path fill-rule='evenodd' clip-rule='evenodd' d='M6.2 3.5H17.8C19.2912 3.5 20.5 4.70883 20.5 6.2V17.8C20.5 19.2912 19.2912 20.5 17.8 20.5H6.2C4.70883 20.5 3.5 19.2912 3.5 17.8V6.2C3.5 4.70883 4.70883 3.5 6.2 3.5ZM8.3 9.7C9.0732 9.7 9.7 9.0732 9.7 8.3C9.7 7.5268 9.0732 6.9 8.3 6.9C7.5268 6.9 6.9 7.5268 6.9 8.3C6.9 9.0732 7.5268 9.7 8.3 9.7ZM15.7 9.7C16.4732 9.7 17.1 9.0732 17.1 8.3C17.1 7.5268 16.4732 6.9 15.7 6.9C14.9268 6.9 14.3 7.5268 14.3 8.3C14.3 9.0732 14.9268 9.7 15.7 9.7ZM12 13.4C12.7732 13.4 13.4 12.7732 13.4 12C13.4 11.2268 12.7732 10.6 12 10.6C11.2268 10.6 10.6 11.2268 10.6 12C10.6 12.7732 11.2268 13.4 12 13.4ZM8.3 17.1C9.0732 17.1 9.7 16.4732 9.7 15.7C9.7 14.9268 9.0732 14.3 8.3 14.3C7.5268 14.3 6.9 14.9268 6.9 15.7C6.9 16.4732 7.5268 17.1 8.3 17.1ZM15.7 17.1C16.4732 17.1 17.1 16.4732 17.1 15.7C17.1 14.9268 16.4732 14.3 15.7 14.3C14.9268 14.3 14.3 14.9268 14.3 15.7C14.3 16.4732 14.9268 17.1 15.7 17.1Z' fill='currentColor'/>",
    social: "<circle cx='9' cy='8' r='3.6' fill='currentColor'/><path d='M2.5 19.5C2.5 15.8 5.3 13.5 9 13.5C12.7 13.5 15.5 15.8 15.5 19.5H2.5Z' fill='currentColor'/><circle cx='16.8' cy='9' r='2.7' fill='currentColor'/><path d='M15.2 14.2C18.6 14.2 21.5 16.1 21.5 19.5H16.8C16.8 17.3 16.2 15.5 15.2 14.2Z' fill='currentColor'/>",
    settings: "<path fill-rule='evenodd' clip-rule='evenodd' d='M10.2 2.5H13.8L14.3 5C15 5.2 15.6 5.6 16.2 6.1L18.7 5.3L20.5 8.4L18.6 10.2C18.7 10.8 18.8 11.4 18.8 12C18.8 12.6 18.7 13.2 18.6 13.8L20.5 15.6L18.7 18.7L16.2 17.9C15.6 18.4 15 18.8 14.3 19L13.8 21.5H10.2L9.7 19C9 18.8 8.4 18.4 7.8 17.9L5.3 18.7L3.5 15.6L5.4 13.8C5.3 13.2 5.2 12.6 5.2 12C5.2 11.4 5.3 10.8 5.4 10.2L3.5 8.4L5.3 5.3L7.8 6.1C8.4 5.6 9 5.2 9.7 5L10.2 2.5ZM12 15.3C13.8225 15.3 15.3 13.8225 15.3 12C15.3 10.1775 13.8225 8.7 12 8.7C10.1775 8.7 8.7 10.1775 8.7 12C8.7 13.8225 10.1775 15.3 12 15.3Z' fill='currentColor'/>",
    notifications: "<path d='M12 3C8.2 3 5.5 5.9 5.5 9.6V14L3.8 16.2V17.4H20.2V16.2L18.5 14V9.6C18.5 5.9 15.8 3 12 3Z' fill='currentColor'/><path d='M9.3 18.5H14.7C14.4 20 13.3 21 12 21C10.7 21 9.6 20 9.3 18.5Z' fill='currentColor'/>",
    controller: "<path fill-rule='evenodd' clip-rule='evenodd' d='M6.8 6.5H17.2C19.3 6.5 20.9 8.1 21.3 10.3L22 15.3C22.3 17.2 20.9 18.8 19 18.8C17.9 18.8 16.9 18.2 16.3 17.2L15 15H9L7.7 17.2C7.1 18.2 6.1 18.8 5 18.8C3.1 18.8 1.7 17.2 2 15.3L2.7 10.3C3.1 8.1 4.7 6.5 6.8 6.5ZM7.2 9V10.8H5.4V12.6H7.2V14.4H9V12.6H10.8V10.8H9V9H7.2ZM16.8 11C17.5 11 18 10.5 18 9.8C18 9.1 17.5 8.6 16.8 8.6C16.1 8.6 15.6 9.1 15.6 9.8C15.6 10.5 16.1 11 16.8 11ZM14.8 13.3C15.5 13.3 16 12.8 16 12.1C16 11.4 15.5 10.9 14.8 10.9C14.1 10.9 13.6 11.4 13.6 12.1C13.6 12.8 14.1 13.3 14.8 13.3Z' fill='currentColor'/>",
    audio: "<path d='M12.5 4.2L7 8.5H3V15.5H7L12.5 19.8V4.2Z' fill='currentColor'/><path d='M15.8 8.3C17.2 9.3 18 10.6 18 12C18 13.4 17.2 14.7 15.8 15.7' stroke='currentColor' stroke-width='2.4' stroke-linecap='square'/><path d='M18.5 5.4C20.6 7.1 21.8 9.5 21.8 12C21.8 14.5 20.6 16.9 18.5 18.6' stroke='currentColor' stroke-width='2.4' stroke-linecap='square'/>",
    muted: "<path d='M12.5 4.2L7 8.5H3V15.5H7L12.5 19.8V4.2Z' fill='currentColor'/><path d='M16.2 9.2L21.6 14.8M21.6 9.2L16.2 14.8' stroke='currentColor' stroke-width='2.4' stroke-linecap='square'/>",
    desktop: "<path fill-rule='evenodd' clip-rule='evenodd' d='M3 4.2H21V16.8H13.3V18.8H16.5V20.8H7.5V18.8H10.7V16.8H3V4.2ZM5.2 6.4V14.6H18.8V6.4H5.2Z' fill='currentColor'/>",
    power: "<path d='M12 3.2V11.5' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M6.8 6.4C5.1 7.8 4 9.9 4 12.3C4 16.7 7.6 20.3 12 20.3C16.4 20.3 20 16.7 20 12.3C20 9.9 18.9 7.8 17.2 6.4' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/>",
    connection: "<path d='M8.5 3H10.7V7H13.3V3H15.5V7H18V12.5C18 15.4 15.9 17.8 13.1 18.2V21.2H10.9V18.2C8.1 17.8 6 15.4 6 12.5V7H8.5V3Z' fill='currentColor'/>",
    system: "<path d='M8.5 2.5H10.7V5H13.3V2.5H15.5V5H19V8.5H21.5V10.7H19V13.3H21.5V15.5H19V19H15.5V21.5H13.3V19H10.7V21.5H8.5V19H5V15.5H2.5V13.3H5V10.7H2.5V8.5H5V5H8.5V2.5ZM8.5 8.5V15.5H15.5V8.5H8.5Z' fill='currentColor'/>",
    appearance: "<path d='M12 2.6L5.5 11.2C4.8 12.2 4.5 13.4 4.5 14.6C4.5 18.5 7.8 21.4 12 21.4C16.2 21.4 19.5 18.5 19.5 14.6C19.5 13.4 19.2 12.2 18.5 11.2L12 2.6Z' fill='currentColor'/>",
    accessibility: "<path fill-rule='evenodd' clip-rule='evenodd' d='M2 12C4.2 7.6 7.8 5.4 12 5.4C16.2 5.4 19.8 7.6 22 12C19.8 16.4 16.2 18.6 12 18.6C7.8 18.6 4.2 16.4 2 12ZM12 15.8C14.0987 15.8 15.8 14.0987 15.8 12C15.8 9.90132 14.0987 8.2 12 8.2C9.90132 8.2 8.2 9.90132 8.2 12C8.2 14.0987 9.90132 15.8 12 15.8ZM12 13.8C12.9941 13.8 13.8 12.9941 13.8 12C13.8 11.0059 12.9941 10.2 12 10.2C11.0059 10.2 10.2 11.0059 10.2 12C10.2 12.9941 11.0059 13.8 12 13.8Z' fill='currentColor'/>",
    account: "<circle cx='12' cy='8.2' r='4' fill='currentColor'/><path d='M4.2 20.5C4.2 16.3 7.5 13.8 12 13.8C16.5 13.8 19.8 16.3 19.8 20.5H4.2Z' fill='currentColor'/>",
    tools: "<path d='M21 7.8C21 10.6 18.8 12.8 16 12.8C15.3 12.8 14.7 12.7 14.1 12.4L7.1 19.4C6.1 20.4 4.5 20.4 3.6 19.4C2.6 18.5 2.6 16.9 3.6 15.9L10.6 8.9C10.3 8.3 10.2 7.7 10.2 7C10.2 4.2 12.4 2 15.2 2C16.2 2 17.1 2.3 17.9 2.8L14.7 6L17 8.3L20.2 5.1C20.7 5.9 21 6.8 21 7.8Z' fill='currentColor'/>",
    data: "<ellipse cx='12' cy='6' rx='8' ry='3' fill='currentColor'/><path d='M4 8.8V13C4 14.7 7.6 16 12 16C16.4 16 20 14.7 20 13V8.8C18.2 10 15.3 10.8 12 10.8C8.7 10.8 5.8 10 4 8.8Z' fill='currentColor'/><path d='M4 14.8V18.8C4 20.5 7.6 21.8 12 21.8C16.4 21.8 20 20.5 20 18.8V14.8C18.2 16 15.3 16.8 12 16.8C8.7 16.8 5.8 16 4 14.8Z' fill='currentColor'/>",
    help: "<path fill-rule='evenodd' clip-rule='evenodd' d='M12 2.5C6.75 2.5 2.5 6.75 2.5 12C2.5 17.25 6.75 21.5 12 21.5C17.25 21.5 21.5 17.25 21.5 12C21.5 6.75 17.25 2.5 12 2.5ZM12 7C9.9 7 8.5 8.3 8.5 10.3H10.7C10.7 9.4 11.2 8.9 12 8.9C12.8 8.9 13.4 9.4 13.4 10.2C13.4 10.8 13 11.2 12.1 11.8C11.2 12.4 10.9 13 10.9 14.2V14.6H13.1V14.2C13.1 13.6 13.3 13.2 14.1 12.7C15.1 12.1 15.7 11.2 15.7 10.1C15.7 8.2 14.2 7 12 7ZM10.8 16H13.2V18.3H10.8V16Z' fill='currentColor'/>",
    info: "<path fill-rule='evenodd' clip-rule='evenodd' d='M12 2.5C6.75 2.5 2.5 6.75 2.5 12C2.5 17.25 6.75 21.5 12 21.5C17.25 21.5 21.5 17.25 21.5 12C21.5 6.75 17.25 2.5 12 2.5ZM10.8 6.8H13.2V9.1H10.8V6.8ZM10.8 10.8H13.2V17.4H10.8V10.8Z' fill='currentColor'/>",
    back: "<path d='M14.8 6.8L9.2 12L14.8 17.2' stroke='currentColor' stroke-width='3' stroke-linecap='square'/>",
    gift: "<path d='M4 10.5H20V21H4Z' fill='currentColor' fill-opacity='0.45'/><path d='M2.8 6.5H21.2V11H2.8Z' fill='currentColor'/><path d='M12 6.5V21' stroke='currentColor' stroke-width='2.6'/><path d='M12 6.5L7 3V6.5H12L17 3V6.5Z' stroke='currentColor' stroke-width='2' stroke-linejoin='miter'/>",
    shop: "<path d='M4.4 8H19.6L20.6 20.6H3.4L4.4 8Z' fill='currentColor'/><path d='M8.4 10.4V7.6C8.4 5.6 10 4 12 4C14 4 15.6 5.6 15.6 7.6V10.4' stroke='currentColor' stroke-width='2.6' stroke-linecap='square'/>",
    restart: "<path d='M18.4 8.6A7.2 7.2 0 1 0 19.4 12.6' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M20.4 3.6V10.4H13.6L20.4 3.6Z' fill='currentColor'/>",
    exit: "<path d='M10.4 3.6H4.4V20.4H10.4' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M18.4 12H9.6' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M14.4 6.6L20.2 12L14.4 17.4V6.6Z' fill='currentColor'/>",
    sync: "<path d='M18.8 11.2A6.9 6.9 0 0 0 6.4 7.4' stroke='currentColor' stroke-width='2.7' stroke-linecap='square'/><path d='M3.8 3.8H9.8V9.8L3.8 3.8Z' fill='currentColor'/><path d='M5.2 12.8A6.9 6.9 0 0 0 17.6 16.6' stroke='currentColor' stroke-width='2.7' stroke-linecap='square'/><path d='M20.2 20.2H14.2V14.2L20.2 20.2Z' fill='currentColor'/>",
    search: "<circle cx='10.4' cy='10.4' r='6.2' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M15.2 15.2L20.6 20.6' stroke='currentColor' stroke-width='3.2' stroke-linecap='square'/>",
    sliders: "<path d='M3.5 7H20.5M3.5 17H20.5' stroke='currentColor' stroke-width='2.6' stroke-linecap='square'/><rect x='6.4' y='4' width='5.6' height='6' fill='currentColor'/><rect x='12' y='14' width='5.6' height='6' fill='currentColor'/>",
    disk: "<path fill-rule='evenodd' clip-rule='evenodd' d='M3.2 13.2L5.8 5.2H18.2L20.8 13.2V19.6H3.2V13.2ZM8.8 16.4C8.8 15.7 8.2 15.2 7.5 15.2C6.8 15.2 6.2 15.7 6.2 16.4C6.2 17.1 6.8 17.6 7.5 17.6C8.2 17.6 8.8 17.1 8.8 16.4Z' fill='currentColor'/>",
    download: "<path d='M4 13.5V20H20V13.5' stroke='currentColor' stroke-width='2.8' stroke-linecap='square'/><path d='M12 3.5V14M7.4 9.6L12 14.2L16.6 9.6' stroke='currentColor' stroke-width='2.9' stroke-linecap='square'/>",
    down: "<path d='M6.8 9.4L12 15L17.2 9.4' stroke='currentColor' stroke-width='3' stroke-linecap='square'/>"
  }
  };

  function normalizeStyle(v) { return STYLES.includes(v) ? v : DEFAULT_STYLE; }
  // Le dessin intérieur de l'icône « name » dans ce style, ou null (style « classic », ou icône sans équivalent).
  function inner(style, name) {
    const pack = PACKS[style];
    const id = ALIASES[name];
    return pack && id && pack[id] ? pack[id] : null;
  }
  return { STYLES, DEFAULT_STYLE, ALIASES, PACKS, normalizeStyle, inner };
});
