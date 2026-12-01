// Every tunable number and every original name: ships, islands, goods, shot, palette.

export const WORLD = {
  size: 3600,
  fogCells: 72,
  sightRadius: 330,
  victoryBank: 2500,
  startGold: 320,
};

export const PHYSICS = {
  step: 1 / 60,
  gravity: 34,
  muzzleSpeed: 76,
  knotsPerUnit: 0.72,
};

export const PALETTE = {
  seaDeep: 0x0b2238,
  seaMid: 0x15496a,
  seaShallow: 0x2f9c97,
  foam: 0xe8f4fb,
  skyTop: 0x173556,
  skyMid: 0x4f7fa8,
  horizonGlow: 0xffb256,
  sun: 0xffcc8e,
  stormSky: 0x101a26,
  chartInk: 0x9fd8e6,
  teal: '#4CE0D2',
  amber: '#F5B951',
  coral: '#F26B5B',
  text: '#F2F7FC',
  textDim: '#9BB3C9',
};

export const SAIL_LEVELS = [
  { key: 'anchored', label: 'Anchored', drive: 0.0, helm: 0.55, height: 0.18 },
  { key: 'battle', label: 'Battle Sail', drive: 0.68, helm: 1.25, height: 0.62 },
  { key: 'full', label: 'Full Sail', drive: 1.0, helm: 0.9, height: 1.0 },
];

export const POINTS_OF_SAIL = [
  { key: 'irons', label: 'In Irons', from: 0, to: 38, drive: 0.08, heel: 0.15 },
  { key: 'close', label: 'Close-Hauled', from: 38, to: 72, drive: 0.62, heel: 1.0 },
  { key: 'beam', label: 'Beam Reach', from: 72, to: 128, drive: 1.0, heel: 0.8 },
  { key: 'running', label: 'Running', from: 128, to: 181, drive: 0.84, heel: 0.12 },
];

export const GOODS = {
  rum: { label: 'Rum', tons: 1.0, price: 22 },
  spice: { label: 'Spice', tons: 0.8, price: 46 },
  silk: { label: 'Silk', tons: 0.6, price: 70 },
  powder: { label: 'Powder', tons: 0.5, price: 9 },
};
export const GOOD_KEYS = Object.keys(GOODS);

export const AMMO = {
  round: { key: 'round', label: 'Round Shot', hotkey: '1', hull: 9, sails: 2, crew: 0.15, slow: 0, range: 1.0, spread: 0.02, color: 0xffb648, trail: 0xff9a2e },
  chain: { key: 'chain', label: 'Chain Shot', hotkey: '2', hull: 2, sails: 13, crew: 0.1, slow: 0.35, range: 0.82, spread: 0.03, color: 0x7ff3ff, trail: 0x4ce0d2 },
  grape: { key: 'grape', label: 'Grape Shot', hotkey: '3', hull: 1.2, sails: 1.5, crew: 1.1, slow: 0, range: 0.45, spread: 0.16, color: 0xff6a3d, trail: 0xff4a2a },
};
export const AMMO_KEYS = Object.keys(AMMO);

export const CREW_STATIONS = ['sails', 'guns', 'repair'];
export const CREW = {
  gunnersPerGun: 1.4,
  baseReload: 4.6,
  minReload: 1.9,
  sailHandsForFull: 14,
  repairPerHand: 0.07,
};

export const SHIP_CLASSES = {
  brigantine: {
    label: 'Brigantine', faction: 'player', length: 30, beam: 8.2, topSpeed: 17, turn: 1.05,
    hull: 150, sails: 100, crew: 26, guns: 3, hold: 40, masts: 2, rig: 'brigantine',
    paint: { hull: 0x2d4a7c, trim: 0xe0b24e, sail: 0xf4f6f5, deck: 0x8a6440, emblem: 0x1f6f8a },
  },
  sloop: {
    label: 'Sloop', faction: 'corsair', length: 22, beam: 6, topSpeed: 18.5, turn: 1.35,
    hull: 70, sails: 60, crew: 16, guns: 3, hold: 20, masts: 1, rig: 'sloop',
    paint: { hull: 0x1a1414, trim: 0x8a1f1f, sail: 0x7c1f24, deck: 0x3a2a20, emblem: 0x150c0c },
  },
  galleon: {
    label: 'Galleon', faction: 'merchant', length: 34, beam: 11.5, topSpeed: 12.5, turn: 0.65,
    hull: 150, sails: 110, crew: 22, guns: 3, hold: 80, masts: 2, rig: 'galleon',
    paint: { hull: 0x6a4126, trim: 0xb8642c, sail: 0xf2e6cf, deck: 0x7b5a3a, emblem: 0xa8432a },
  },
  frigate: {
    label: 'Frigate', faction: 'navy', length: 42, beam: 10.5, topSpeed: 15.5, turn: 0.78,
    hull: 220, sails: 150, crew: 48, guns: 6, hold: 30, masts: 3, rig: 'frigate',
    paint: { hull: 0x0e0f12, trim: 0xe3b22d, sail: 0xe9eef2, deck: 0x4a3b2c, emblem: 0x9fd6f0 },
  },
};

export const FACTIONS = {
  player: { label: 'Galeborne', color: '#4CE0D2' },
  corsair: { label: 'Corsair', color: '#F26B5B' },
  merchant: { label: 'Merchant', color: '#F5B951' },
  navy: { label: 'Royal Navy', color: '#8FC8FF' },
};

export const SHIP_NAMES = {
  corsair: ['Red Kelpie', 'Ash Fang', 'Gutter Wren', 'Salt Hag', 'Ember Jackdaw'],
  merchant: ['Amber Loom', 'Salt Spindle', 'Copper Lark', 'Quiet Ledger', 'Tallow Moon'],
  navy: ['HMS Borealis', 'HMS Coldwater', 'HMS Steadfast Gale', 'HMS Larkspur'],
};

export const ISLANDS = [
  { name: 'Saltspire Haven', kind: 'lighthouse', x: 0, z: 420, r: 120, port: { cheap: ['rum'], dear: ['silk'], hireCost: 18, motto: 'Free port · cheap rum · cheap hands' } },
  { name: 'Vesper Quay', kind: 'lighthouse', x: 1260, z: -880, r: 110, port: { cheap: ['spice'], dear: ['rum', 'silk'], hireCost: 30, motto: 'Spice exchange · pays well for silk' } },
  { name: 'Cinderwatch Bastion', kind: 'volcano', x: -1240, z: -1020, r: 150, port: { cheap: ['powder', 'silk'], dear: ['spice'], hireCost: 26, motto: 'Iron and powder · pays well for spice' } },
  { name: 'Northreach Stack', kind: 'stacks', x: 260, z: -1460, r: 95 },
  { name: 'Ironwake Shoals', kind: 'stacks', x: -760, z: 300, r: 85 },
  { name: 'Glasshollow Atoll', kind: 'atoll', x: 1180, z: 760, r: 130 },
  { name: "Siren's Anvil", kind: 'volcano', x: -380, z: -560, r: 105 },
  { name: 'Driftbell Wreck', kind: 'wreck', x: 640, z: -120, r: 70 },
  { name: 'Lantern Teeth', kind: 'stacks', x: -1380, z: 980, r: 90 },
  { name: 'Hollowtide Key', kind: 'atoll', x: 1500, z: -160, r: 100 },
];

export const HAZARDS = {
  storms: [
    { x: -600, z: -1300, r: 420, drift: { x: 6, z: 4 } },
    { x: 1400, z: 1300, r: 360, drift: { x: -5, z: -3 } },
  ],
  whirlpools: [{ x: -900, z: -200, r: 120, pull: 9 }],
};

export const UPGRADES = {
  guns: { label: 'Broadside guns', steps: [3, 5, 7], cost: [0, 650, 1300] },
  hold: { label: 'Hold keel', steps: [40, 60, 80], cost: [0, 420, 900] },
  sails: { label: 'Weatherly sails', steps: [0, 1], cost: [0, 560] },
};

export const NOTORIETY = {
  perSinking: { merchant: 0.8, corsair: 0.25, navy: 1.0 },
  decayPerSecond: 0.004,
  navyAt: [1, 2, 3],
};
