// Enemy captains: merchants run the trade lanes, corsairs and the Royal Navy hunt the player.
import { NOTORIETY, SHIP_NAMES, WORLD } from './config.js';
import { DEG, angleBetween, clamp, headingToward, headingVector, starboardVector, wrapAngle } from './angles.js';
import { batteryBearingTo, batteryMaxRange, batteryReady, fireRollingBroadside, withinTraverse } from './combat.js';
import { createShip } from './ship.js';
import { windFromHeading } from './wind.js';
import { portMooring } from './world.js';
import { randomPick, randomRange } from './random.js';

const CLOSEST_TO_WIND = 50 * DEG;
const LOOKAHEAD = 160;
const AIM_ERROR = { merchant: 0.25, corsair: 0.18, navy: 0.12 };
const ENEMY_RELOAD_FACTOR = 1.45;

export function createEnemyCaptain(state, role, classKey, x, z, heading) {
  const ship = createShip(classKey, x, z, heading, {
    name: randomPick(state.random, SHIP_NAMES[role]),
    faction: role,
    speed: 6,
    gold: role === 'merchant' ? 260 + Math.round(state.random() * 240) : 120 + Math.round(state.random() * 120),
    cargo: role === 'merchant'
      ? { rum: 6 + Math.round(state.random() * 6), spice: 4 + Math.round(state.random() * 6), silk: 2 + Math.round(state.random() * 5), powder: 30 }
      : { rum: 2, spice: 1, silk: 0, powder: 60 },
    ai: { role, routeIndex: Math.floor(state.random() * state.world.ports.length), home: { x, z }, tackSign: 1, aggression: role === 'merchant' ? 0 : 1 },
  });
  state.ships.push(ship);
  return ship;
}

function steerableHeading(state, ship, desired) {
  const from = windFromHeading(state.wind);
  const off = angleBetween(from, desired);
  let heading = desired;
  if (Math.abs(off) < CLOSEST_TO_WIND) heading = wrapAngle(from + Math.sign(off || ship.ai.tackSign) * CLOSEST_TO_WIND);
  const ahead = headingVector(heading);
  const px = ship.x + ahead.x * LOOKAHEAD;
  const pz = ship.z + ahead.z * LOOKAHEAD;
  for (const island of state.world.islands) {
    const d = Math.hypot(px - island.x, pz - island.z);
    if (d < island.r + 60) {
      const away = headingToward(island.x, island.z, ship.x, ship.z);
      heading = wrapAngle(heading + clamp(angleBetween(heading, away), -1, 1) * 0.9);
    }
  }
  return heading;
}

function helmToward(ship, heading) {
  return -clamp(angleBetween(ship.heading, heading) * 2.2, -1, 1);
}

function facingBattery(ship, target) {
  const sb = starboardVector(ship.heading);
  return (target.x - ship.x) * sb.x + (target.z - ship.z) * sb.z >= 0 ? 'starboard' : 'port';
}

function fireWhenBearing(state, ship, target) {
  const side = facingBattery(ship, target);
  if (!batteryReady(ship, side)) return;
  const lead = headingVector(target.heading);
  const flight = Math.hypot(target.x - ship.x, target.z - ship.z) / 70;
  const aim = batteryBearingTo(ship, side, target.x + lead.x * target.speed * flight, target.z + lead.z * target.speed * flight);
  if (!withinTraverse(aim.traverse * 1.15) || aim.distance > batteryMaxRange(ship, side, ship.ammo) * 0.95) return;
  const error = AIM_ERROR[ship.faction] ?? 0.15;
  const distance = aim.distance * (1 + randomRange(state.random, -error, error));
  const traverse = aim.traverse + randomRange(state.random, -error * 0.4, error * 0.4);
  if (fireRollingBroadside(state, ship, side, distance, ship.ammo, traverse)) ship.reload[side] *= ENEMY_RELOAD_FACTOR;
}

function captainMerchant(state, ship) {
  const player = state.player;
  const threat = Math.hypot(player.x - ship.x, player.z - ship.z);
  if (ship.alarm > 0 && threat < 700) {
    const away = headingToward(player.x, player.z, ship.x, ship.z);
    const downwind = state.wind.toward;
    const flee = wrapAngle(away + angleBetween(away, downwind) * 0.5);
    ship.sailLevel = 2;
    return flee;
  }
  const port = state.world.ports[ship.ai.routeIndex % state.world.ports.length];
  const mooring = portMooring(port);
  if (Math.hypot(mooring.x - ship.x, mooring.z - ship.z) < 160) ship.ai.routeIndex += 1;
  ship.sailLevel = 2;
  return headingToward(ship.x, ship.z, mooring.x, mooring.z);
}

function captainWarship(state, ship) {
  const player = state.player;
  const d = Math.hypot(player.x - ship.x, player.z - ship.z);
  const notice = ship.faction === 'navy' ? 1400 : 900;
  if (!player.alive || d > notice) {
    const home = ship.ai.home;
    ship.sailLevel = 1;
    if (Math.hypot(home.x - ship.x, home.z - ship.z) < 120) ship.ai.home = { x: home.x + randomRange(state.random, -400, 400), z: home.z + randomRange(state.random, -400, 400) };
    return headingToward(ship.x, ship.z, ship.ai.home.x, ship.ai.home.z);
  }
  const fightRange = batteryMaxRange(ship, 'starboard', ship.ammo) * 0.62;
  ship.ammo = d < 90 && ship.faction === 'corsair' ? 'grape' : player.sails / player.sailsMax > 0.7 && ship.faction === 'navy' ? 'chain' : 'round';
  fireWhenBearing(state, ship, player);
  if (d > fightRange * 1.4) {
    ship.sailLevel = 2;
    const windward = windFromHeading(state.wind);
    const up = headingVector(windward);
    return headingToward(ship.x, ship.z, player.x + up.x * 80, player.z + up.z * 80);
  }
  ship.sailLevel = 1;
  const toPlayer = headingToward(ship.x, ship.z, player.x, player.z);
  const portBeam = wrapAngle(toPlayer + Math.PI / 2);
  const starboardBeam = wrapAngle(toPlayer - Math.PI / 2);
  const pick = Math.abs(angleBetween(ship.heading, portBeam)) < Math.abs(angleBetween(ship.heading, starboardBeam)) ? portBeam : starboardBeam;
  const closing = d > fightRange * 1.15 ? 0.6 : d > fightRange ? 0.3 : d < fightRange * 0.45 ? -0.4 : 0;
  return wrapAngle(pick + closing * Math.sign(angleBetween(pick, toPlayer)));
}

export function updateEnemyCaptain(state, ship) {
  if (!ship.alive) return 0;
  if (ship.ai.scripted) return ship.ai.scriptedHelm ?? 0;
  const desired = ship.ai.role === 'merchant' ? captainMerchant(state, ship) : captainWarship(state, ship);
  if (ship.ai.role === 'merchant' && ship.alarm > 0) fireWhenBearing(state, ship, state.player);
  const heading = steerableHeading(state, ship, desired);
  if (Math.abs(angleBetween(ship.heading, heading)) > 2.4) ship.ai.tackSign *= -1;
  return helmToward(ship, heading);
}

function spawnPointNear(state, distance) {
  const half = WORLD.size / 2 - 200;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const angle = state.random() * Math.PI * 2;
    const x = clamp(state.player.x + Math.sin(angle) * distance, -half, half);
    const z = clamp(state.player.z + Math.cos(angle) * distance, -half, half);
    if (state.world.islands.every((island) => Math.hypot(x - island.x, z - island.z) > island.r + 80)) return { x, z };
  }
  return { x: state.player.x + distance, z: state.player.z };
}

export function maintainFleetPopulation(state, dt) {
  state.notoriety = Math.max(0, state.notoriety - NOTORIETY.decayPerSecond * dt);
  state.spawnClock -= dt;
  if (state.spawnClock > 0) return;
  state.spawnClock = 9;
  const alive = (role) => state.ships.filter((s) => s.alive && s.faction === role).length;
  if (alive('merchant') < 3) {
    const at = spawnPointNear(state, 900);
    createEnemyCaptain(state, 'merchant', 'galleon', at.x, at.z, state.random() * Math.PI * 2);
  } else if (alive('corsair') < 2) {
    const at = spawnPointNear(state, 1000);
    createEnemyCaptain(state, 'corsair', 'sloop', at.x, at.z, state.random() * Math.PI * 2);
  } else {
    const wanted = NOTORIETY.navyAt.filter((level) => state.notoriety >= level).length;
    if (alive('navy') < wanted) {
      const at = spawnPointNear(state, 1100);
      createEnemyCaptain(state, 'navy', 'frigate', at.x, at.z, headingToward(at.x, at.z, state.player.x, state.player.z));
      state.emit('navy', { count: alive('navy') + 1 });
    }
  }
}
