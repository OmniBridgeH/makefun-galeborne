// A ship as the simulation sees it: hull, canvas, crew stations, hold weight and sailing.
import { CREW, CREW_STATIONS, GOODS, GOOD_KEYS, SAIL_LEVELS, SHIP_CLASSES } from './config.js';
import { clamp, damp, headingVector, wrapAngle } from './angles.js';
import { calculateHeelAngle, computePointOfSail } from './wind.js';

let nextShipId = 1;

export function createShip(classKey, x, z, heading, options = {}) {
  const cls = SHIP_CLASSES[classKey];
  const crew = options.crew ?? cls.crew;
  return {
    id: nextShipId++,
    classKey,
    cls,
    faction: options.faction ?? cls.faction,
    name: options.name ?? cls.label,
    x, z, heading,
    speed: options.speed ?? 0,
    turnInput: 0,
    turnVelocity: 0,
    sailLevel: options.sailLevel ?? 2,
    hull: cls.hull,
    hullMax: cls.hull,
    sails: cls.sails,
    sailsMax: cls.sails,
    crew: { total: crew, sails: Math.round(crew * 0.4), guns: Math.round(crew * 0.4), repair: crew - Math.round(crew * 0.4) * 2 },
    cargo: { rum: 0, spice: 0, silk: 0, powder: 40, ...(options.cargo ?? {}) },
    gold: options.gold ?? 0,
    guns: options.guns ?? cls.guns,
    holdCapacity: options.hold ?? cls.hold,
    weatherly: options.weatherly ?? 0,
    reload: { port: 0, starboard: 0 },
    ammo: 'round',
    slowTimer: 0,
    heelDeg: 0,
    heelSign: 0,
    point: null,
    alive: true,
    sinking: 0,
    lastHitBy: null,
    alarm: 0,
    ai: options.ai ?? null,
  };
}

export function computeCargoSpeedPenalty(ship) {
  let tons = 0;
  for (const key of GOOD_KEYS) tons += ship.cargo[key] * GOODS[key].tons;
  const fill = clamp(tons / ship.holdCapacity, 0, 1.25);
  const penalty = clamp(0.38 * Math.pow(fill, 1.35), 0, 0.5);
  return { tons, capacity: ship.holdCapacity, fill, penalty };
}

export function freeHoldTons(ship) {
  return Math.max(0, ship.holdCapacity - computeCargoSpeedPenalty(ship).tons);
}

export function idleHands(ship) {
  const c = ship.crew;
  return Math.max(0, c.total - c.sails - c.guns - c.repair);
}

export function allocateCrewStations(ship, station, delta) {
  const c = ship.crew;
  if (!CREW_STATIONS.includes(station)) return false;
  if (delta < 0) {
    if (c[station] <= 0) return false;
    c[station] -= 1;
    return true;
  }
  if (idleHands(ship) <= 0) {
    const donor = CREW_STATIONS.filter((s) => s !== station).sort((a, b) => c[b] - c[a])[0];
    if (c[donor] <= 0) return false;
    c[donor] -= 1;
  }
  c[station] += 1;
  return true;
}

export function computeReloadTime(ship) {
  const needed = ship.guns * 2 * CREW.gunnersPerGun * 0.5;
  const ratio = clamp(ship.crew.guns / Math.max(1, needed), 0.2, 1.6);
  return clamp(CREW.baseReload / ratio, CREW.minReload, 14);
}

export function sailHandling(ship) {
  return clamp(ship.crew.sails / CREW.sailHandsForFull, 0.25, 1.15);
}

export function computeSpeedBreakdown(ship, wind, stormLevel = 0) {
  const point = computePointOfSail(ship.heading, wind, ship.weatherly);
  const level = SAIL_LEVELS[ship.sailLevel];
  const cargo = computeCargoSpeedPenalty(ship);
  const canvas = 0.35 + 0.65 * (ship.sails / ship.sailsMax);
  const hands = 0.55 + 0.45 * Math.min(1, sailHandling(ship));
  const windFactor = clamp(wind.speed / 16, 0.55, 1.35);
  const chained = ship.slowTimer > 0 ? 0.6 : 1;
  const storm = 1 - stormLevel * 0.12;
  const top = ship.cls.topSpeed * point.drive * level.drive * canvas * hands * windFactor * (1 - cargo.penalty) * chained * storm;
  return { point, top, cargo, canvas, hands, level };
}

export function updateShipMotion(ship, turn, wind, dt, stormLevel = 0) {
  if (!ship.alive) {
    ship.speed = damp(ship.speed, 0, 1.2, dt);
    ship.sinking += dt;
    return;
  }
  const info = computeSpeedBreakdown(ship, wind, stormLevel);
  ship.point = info.point;
  const accelRate = info.top > ship.speed ? 0.55 : 0.9;
  ship.speed = damp(ship.speed, info.top, accelRate, dt);
  const steerage = 0.45 + 0.55 * clamp(ship.speed / 8, 0, 1);
  const helm = info.level.helm * (0.7 + 0.3 * Math.min(1, sailHandling(ship)));
  const targetTurn = -turn * ship.cls.turn * 0.62 * helm * steerage;
  ship.turnVelocity = damp(ship.turnVelocity, targetTurn, 9, dt);
  ship.heading = wrapAngle(ship.heading + ship.turnVelocity * dt);
  const dir = headingVector(ship.heading);
  ship.x += dir.x * ship.speed * dt;
  ship.z += dir.z * ship.speed * dt;
  const heel = calculateHeelAngle(info.point, wind, info.level.drive * info.canvas);
  ship.heelDeg = damp(ship.heelDeg, heel + Math.abs(ship.turnVelocity) * 6, 2.2, dt);
  ship.heelSign = info.point.windwardSide === 'starboard' ? -1 : 1;
  if (ship.slowTimer > 0) ship.slowTimer -= dt;
  for (const side of ['port', 'starboard']) if (ship.reload[side] > 0) ship.reload[side] = Math.max(0, ship.reload[side] - dt);
  if (ship.alarm > 0) ship.alarm -= dt;
}

export function repairShip(ship, dt) {
  if (!ship.alive) return;
  const rate = ship.crew.repair * CREW.repairPerHand * (ship.sailLevel === 0 ? 2.2 : 1);
  ship.hull = Math.min(ship.hullMax, ship.hull + rate * dt);
  ship.sails = Math.min(ship.sailsMax, ship.sails + rate * 1.3 * dt);
}

export function applyShipDamage(ship, hit, attacker) {
  if (!ship.alive) return false;
  ship.hull -= hit.hull;
  ship.sails = Math.max(0, ship.sails - hit.sails);
  const lost = Math.min(ship.crew.total - 1, hit.crew);
  if (lost > 0) loseCrew(ship, lost);
  if (hit.slow) ship.slowTimer = Math.max(ship.slowTimer, 6 * hit.slow * 3);
  ship.lastHitBy = attacker;
  ship.alarm = 12;
  if (ship.hull <= 0) {
    ship.hull = 0;
    ship.alive = false;
    return true;
  }
  return false;
}

function loseCrew(ship, count) {
  ship.crewLoss = (ship.crewLoss ?? 0) + count;
  while (ship.crewLoss >= 1 && ship.crew.total > 1) {
    ship.crewLoss -= 1;
    ship.crew.total -= 1;
    const station = CREW_STATIONS.slice().sort((a, b) => ship.crew[b] - ship.crew[a])[0];
    if (idleHands(ship) < 0 || ship.crew[station] > 0) ship.crew[station] = Math.max(0, ship.crew[station] - 1);
  }
}

export function hullShare(ship) {
  return ship.hull / ship.hullMax;
}

export function sailShare(ship) {
  return ship.sails / ship.sailsMax;
}
