// The sea itself: islands, ports, fog of the chart, storms, the whirlpool and the shores.
import { HAZARDS, ISLANDS, WORLD } from './config.js';
import { clamp } from './angles.js';

export function createWorld() {
  const islands = ISLANDS.map((island, index) => ({ ...island, index }));
  const ports = islands.filter((island) => island.port);
  const cells = WORLD.fogCells;
  return {
    islands,
    ports,
    storms: HAZARDS.storms.map((s) => ({ ...s, drift: { ...s.drift } })),
    whirlpools: HAZARDS.whirlpools.map((w) => ({ ...w })),
    fog: new Uint8Array(cells * cells),
    bounty: null,
  };
}

function fogCellAt(x, z) {
  const cells = WORLD.fogCells;
  const half = WORLD.size / 2;
  const cx = Math.floor(((x + half) / WORLD.size) * cells);
  const cz = Math.floor(((z + half) / WORLD.size) * cells);
  if (cx < 0 || cz < 0 || cx >= cells || cz >= cells) return -1;
  return cz * cells + cx;
}

export function updateExplorationFog(world, x, z, radius = WORLD.sightRadius) {
  const cells = WORLD.fogCells;
  const cellSize = WORLD.size / cells;
  const half = WORLD.size / 2;
  const reach = Math.ceil(radius / cellSize);
  const cx = Math.floor((x + half) / cellSize);
  const cz = Math.floor((z + half) / cellSize);
  let charted = 0;
  for (let dz = -reach; dz <= reach; dz += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      const ix = cx + dx;
      const iz = cz + dz;
      if (ix < 0 || iz < 0 || ix >= cells || iz >= cells) continue;
      if (dx * dx + dz * dz > reach * reach) continue;
      const index = iz * cells + ix;
      if (world.fog[index] === 0) {
        world.fog[index] = 1;
        charted += 1;
      }
    }
  }
  return charted;
}

export function isCharted(world, x, z) {
  const index = fogCellAt(x, z);
  return index >= 0 && world.fog[index] === 1;
}

export function chartedPercent(world) {
  let lit = 0;
  for (let i = 0; i < world.fog.length; i += 1) lit += world.fog[i];
  return Math.round((lit / world.fog.length) * 100);
}

export function updateStorms(world, dt) {
  const half = WORLD.size / 2 - 300;
  for (const storm of world.storms) {
    storm.x += storm.drift.x * dt;
    storm.z += storm.drift.z * dt;
    if (Math.abs(storm.x) > half) storm.drift.x *= -1;
    if (Math.abs(storm.z) > half) storm.drift.z *= -1;
  }
}

export function stormIntensityAt(world, x, z) {
  let level = 0;
  for (const storm of world.storms) {
    const d = Math.hypot(x - storm.x, z - storm.z);
    level = Math.max(level, clamp(1.15 - d / storm.r, 0, 1));
  }
  return level;
}

export function whirlpoolPull(world, x, z) {
  const pull = { x: 0, z: 0, danger: 0 };
  for (const pool of world.whirlpools) {
    const dx = x - pool.x;
    const dz = z - pool.z;
    const d = Math.hypot(dx, dz);
    if (d > pool.r * 2.2 || d < 1) continue;
    const strength = pool.pull * (1 - d / (pool.r * 2.2));
    pull.x += (-dz / d) * strength - (dx / d) * strength * 0.45;
    pull.z += (dx / d) * strength - (dz / d) * strength * 0.45;
    pull.danger = Math.max(pull.danger, clamp(1 - d / pool.r, 0, 1));
  }
  return pull;
}

export function resolveShoreCollision(world, ship) {
  let scrape = 0;
  for (const island of world.islands) {
    const dx = ship.x - island.x;
    const dz = ship.z - island.z;
    const d = Math.hypot(dx, dz);
    const shore = island.r * 0.78 + ship.cls.beam;
    if (d < shore && d > 0.001) {
      ship.x = island.x + (dx / d) * shore;
      ship.z = island.z + (dz / d) * shore;
      scrape = Math.max(scrape, ship.speed * 0.5);
      ship.speed *= 0.5;
    }
  }
  for (const island of world.ports) {
    if (island.kind !== 'lighthouse') continue;
    for (const part of harbourLayout(island)) scrape = Math.max(scrape, pushOutOfBox(ship, island.x + part.x, island.z + part.z, part.hx, part.hz));
  }
  const half = WORLD.size / 2 - 40;
  ship.x = clamp(ship.x, -half, half);
  ship.z = clamp(ship.z, -half, half);
  return scrape;
}

// The stone mole and timber pier of a port, as boxes in the island's own frame (x east, z south).
export function harbourLayout(port) {
  const r = port.r;
  return [
    { kind: 'mole', x: r * 0.25, z: r * 0.95, hx: r * 0.45, hz: 5 },
    { kind: 'pier', x: r * 0.05, z: r * 1.12, hx: 4.5, hz: r * 0.3 },
  ];
}

// How far a circle at (px, pz) of `reach` must move to leave the box: { x, z }, or null when clear.
function boxPushout(px, pz, reach, cx, cz, hx, hz) {
  const nx = clamp(px, cx - hx, cx + hx);
  const nz = clamp(pz, cz - hz, cz + hz);
  const dx = px - nx;
  const dz = pz - nz;
  const d = Math.hypot(dx, dz);
  if (d >= reach) return null;
  if (d > 0.001) return { x: (dx / d) * (reach - d), z: (dz / d) * (reach - d) };
  const ex = hx - Math.abs(px - cx);
  const ez = hz - Math.abs(pz - cz);
  return ex < ez ? { x: (Math.sign(px - cx) || 1) * (ex + reach), z: 0 } : { x: 0, z: (Math.sign(pz - cz) || 1) * (ez + reach) };
}

// Bow, waist and stern circles along the keel, each pushed out of the box: a hull-shaped capsule,
// so bow and stern never pierce the stone and the sides can lie right alongside. Returns speed scraped off.
function pushOutOfBox(ship, cx, cz, hx, hz) {
  const reach = ship.cls.beam * 0.58;
  const fx = Math.sin(ship.heading);
  const fz = Math.cos(ship.heading);
  let hit = false;
  for (const along of [-0.34, 0, 0.34]) {
    const k = along * ship.cls.length;
    const push = boxPushout(ship.x + fx * k, ship.z + fz * k, reach, cx, cz, hx, hz);
    if (!push) continue;
    ship.x += push.x;
    ship.z += push.z;
    hit = true;
  }
  if (!hit) return 0;
  const scraped = ship.speed * 0.4;
  ship.speed *= 0.6;
  return scraped;
}

// Hulls that touch are pushed apart along the line between them, each losing a little way.
export function resolveShipCollisions(ships) {
  for (let i = 0; i < ships.length; i += 1) {
    const a = ships[i];
    if (!a.alive) continue;
    for (let j = i + 1; j < ships.length; j += 1) {
      const b = ships[j];
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz) || 0.001;
      const touch = (a.cls.length + b.cls.length) * 0.24;
      if (d >= touch) continue;
      const push = (touch - d) / 2;
      a.x -= (dx / d) * push;
      a.z -= (dz / d) * push;
      b.x += (dx / d) * push;
      b.z += (dz / d) * push;
      a.speed *= 0.97;
      b.speed *= 0.97;
    }
  }
}

export function nearestIsland(world, x, z) {
  let best = null;
  let bestDistance = Infinity;
  for (const island of world.islands) {
    const d = Math.hypot(x - island.x, z - island.z) - island.r;
    if (d < bestDistance) {
      bestDistance = d;
      best = island;
    }
  }
  return { island: best, distance: bestDistance };
}

export function portAt(world, x, z) {
  for (const port of world.ports) {
    const mooring = portMooring(port);
    if (Math.hypot(x - mooring.x, z - mooring.z) < 70) return port;
  }
  return null;
}

export function portMooring(port) {
  return { x: port.x + port.r * 0.25, z: port.z + port.r * 1.25 };
}
