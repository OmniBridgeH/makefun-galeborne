// Gunnery: ballistic arcs, rolling broadsides, three kinds of shot, hits and flotsam.
import { AMMO, GOODS, GOOD_KEYS, PHYSICS } from './config.js';
import { clamp, headingVector, starboardVector } from './angles.js';
import { applyShipDamage, computeReloadTime, freeHoldTons } from './ship.js';
import { calculateHeelRangeBonus } from './wind.js';
import { randomRange } from './random.js';

const GUN_HEIGHT = 2.6;
const ROLL_DELAY = 0.042;
const MIN_AIM = 24;
const PICKUP_RADIUS = 24;
const MAX_TRAVERSE = 0.62;

export function batteryRangeBonus(ship, side) {
  if (!ship.point) return 0;
  return calculateHeelRangeBonus(ship.heelDeg, side, ship.point.windwardSide);
}

export function batteryMaxRange(ship, side, ammoKey = ship.ammo) {
  const ammo = AMMO[ammoKey];
  return ((PHYSICS.muzzleSpeed * PHYSICS.muzzleSpeed) / PHYSICS.gravity) * ammo.range * (1 + batteryRangeBonus(ship, side));
}

export function computeBroadsideArc(ship, side, distance, ammoKey = ship.ammo, samples = 36, traverse = 0) {
  const ammo = AMMO[ammoKey];
  const maxRange = batteryMaxRange(ship, side, ammoKey);
  const d = clamp(distance, MIN_AIM, maxRange);
  const speed = PHYSICS.muzzleSpeed * Math.sqrt(ammo.range * (1 + batteryRangeBonus(ship, side)));
  const g = PHYSICS.gravity;
  const elevation = 0.5 * Math.asin(clamp((g * d) / (speed * speed), 0, 1));
  const beam = batteryBeamVector(ship, side);
  const t = clamp(traverse, -MAX_TRAVERSE, MAX_TRAVERSE);
  const out = { x: beam.x * Math.cos(t) - beam.z * Math.sin(t), z: beam.x * Math.sin(t) + beam.z * Math.cos(t) };
  const origin = { x: ship.x + out.x * ship.cls.beam * 0.5, y: GUN_HEIGHT, z: ship.z + out.z * ship.cls.beam * 0.5 };
  const horizontal = speed * Math.cos(elevation);
  const vertical = speed * Math.sin(elevation);
  const flightTime = (vertical + Math.sqrt(vertical * vertical + 2 * g * GUN_HEIGHT)) / g;
  const points = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = (flightTime * i) / samples;
    points.push({
      x: origin.x + out.x * horizontal * t,
      y: origin.y + vertical * t - 0.5 * g * t * t,
      z: origin.z + out.z * horizontal * t,
    });
  }
  const landing = points[points.length - 1];
  return { side, ammo: ammoKey, maxRange, distance: d, traverse: t, elevation, speed, out, origin, flightTime, points, landing };
}

export function batteryBeamVector(ship, side) {
  const sb = starboardVector(ship.heading);
  return side === 'starboard' ? sb : { x: -sb.x, z: -sb.z };
}

export function batteryBearingTo(ship, side, x, z) {
  const out = batteryBeamVector(ship, side);
  const dx = x - ship.x;
  const dz = z - ship.z;
  return { traverse: Math.atan2(out.x * dz - out.z * dx, out.x * dx + out.z * dz), distance: Math.hypot(dx, dz) };
}

export function withinTraverse(traverse) {
  return Math.abs(traverse) <= MAX_TRAVERSE;
}

export function findBatteryTarget(state, ship, side) {
  let best = null;
  const max = batteryMaxRange(ship, side);
  for (const other of state.ships) {
    if (other === ship || !other.alive || other.faction === ship.faction) continue;
    const first = batteryBearingTo(ship, side, other.x, other.z);
    if (!withinTraverse(first.traverse) || first.distance > max * 1.05) continue;
    const flight = first.distance / 75;
    const fwd = headingVector(other.heading);
    const aim = batteryBearingTo(ship, side, other.x + fwd.x * other.speed * flight, other.z + fwd.z * other.speed * flight);
    if (!best || aim.distance < best.distance) best = { ship: other, ...aim };
  }
  return best;
}

export function batteryReady(ship, side) {
  return ship.alive && ship.reload[side] <= 0 && ship.cargo.powder >= 1;
}

export function fireRollingBroadside(state, ship, side, distance, ammoKey = ship.ammo, traverse = 0) {
  if (!batteryReady(ship, side)) return false;
  const ammo = AMMO[ammoKey];
  const guns = ship.guns;
  ship.cargo.powder = Math.max(0, ship.cargo.powder - Math.max(1, Math.round(guns / 3)));
  ship.reload[side] = computeReloadTime(ship);
  const pellets = ammoKey === 'grape' ? 3 : 1;
  for (let gun = 0; gun < guns; gun += 1) {
    const along = (gun / Math.max(1, guns - 1) - 0.5) * ship.cls.length * 0.55;
    for (let p = 0; p < pellets; p += 1) {
      state.pendingShots.push({
        delay: gun * ROLL_DELAY + p * 0.012,
        shipId: ship.id,
        side,
        along,
        distance: distance * randomRange(state.random, 0.965, 1.035),
        yaw: randomRange(state.random, -ammo.spread, ammo.spread),
        traverse,
        ammo: ammoKey,
        first: gun === 0 && p === 0,
      });
    }
  }
  state.emit('broadside', { ship, side, ammo: ammoKey });
  return true;
}

function launchPendingShots(state, dt) {
  for (let i = state.pendingShots.length - 1; i >= 0; i -= 1) {
    const shot = state.pendingShots[i];
    shot.delay -= dt;
    if (shot.delay > 0) continue;
    state.pendingShots.splice(i, 1);
    const ship = state.ships.find((s) => s.id === shot.shipId);
    if (!ship || !ship.alive) continue;
    const arc = computeBroadsideArc(ship, shot.side, shot.distance, shot.ammo, 2, shot.traverse);
    const fwd = headingVector(ship.heading);
    const cos = Math.cos(shot.yaw);
    const sin = Math.sin(shot.yaw);
    const dirX = arc.out.x * cos - arc.out.z * sin;
    const dirZ = arc.out.x * sin + arc.out.z * cos;
    const horizontal = arc.speed * Math.cos(arc.elevation);
    const projectile = {
      x: arc.origin.x + fwd.x * shot.along,
      y: arc.origin.y,
      z: arc.origin.z + fwd.z * shot.along,
      vx: dirX * horizontal,
      vy: arc.speed * Math.sin(arc.elevation),
      vz: dirZ * horizontal,
      ammo: shot.ammo,
      ownerId: ship.id,
      owner: ship,
      age: 0,
      id: state.nextProjectileId++,
    };
    state.projectiles.push(projectile);
    state.emit('muzzle', { ship, side: shot.side, x: projectile.x, y: projectile.y, z: projectile.z, dirX, dirZ, ammo: shot.ammo, first: shot.first });
  }
}

function shipStruckBy(state, projectile) {
  const reach = projectile.ammo === 'chain' ? 30 : 11;
  for (const ship of state.ships) {
    if (!ship.alive || ship.id === projectile.ownerId) continue;
    if (projectile.y > reach) continue;
    const dx = projectile.x - ship.x;
    const dz = projectile.z - ship.z;
    const fwd = headingVector(ship.heading);
    const side = starboardVector(ship.heading);
    const along = dx * fwd.x + dz * fwd.z;
    const across = dx * side.x + dz * side.z;
    if (Math.abs(along) < ship.cls.length * 0.5 && Math.abs(across) < ship.cls.beam * 0.6 + 1.2) return ship;
  }
  return null;
}

export function updateProjectiles(state, dt) {
  launchPendingShots(state, dt);
  const g = PHYSICS.gravity;
  for (let i = state.projectiles.length - 1; i >= 0; i -= 1) {
    const p = state.projectiles[i];
    p.age += dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.z += p.vz * dt;
    p.vy -= g * dt;
    const target = shipStruckBy(state, p);
    if (target) {
      state.projectiles.splice(i, 1);
      strikeShip(state, target, p);
      continue;
    }
    if (p.y <= 0 || p.age > 12) {
      state.projectiles.splice(i, 1);
      state.emit('splash', { x: p.x, z: p.z, ammo: p.ammo });
    }
  }
}

function strikeShip(state, ship, projectile) {
  const ammo = AMMO[projectile.ammo];
  const sunk = applyShipDamage(ship, { hull: ammo.hull, sails: ammo.sails, crew: ammo.crew, slow: ammo.slow }, projectile.owner);
  state.emit('hit', { ship, x: projectile.x, y: Math.max(1.5, projectile.y), z: projectile.z, ammo: projectile.ammo, attacker: projectile.owner });
  if (sunk) {
    spawnFlotsam(state, ship);
    state.emit('sunk', { ship, attacker: projectile.owner });
  }
}

export function spawnFlotsam(state, ship) {
  const crates = 3 + Math.floor(state.random() * 3);
  const goods = GOOD_KEYS.filter((k) => k !== 'powder');
  for (let i = 0; i < crates; i += 1) {
    const key = goods[i % goods.length];
    const amount = Math.max(1, Math.round((ship.cargo[key] || 2 + state.random() * 4) / crates * 2));
    state.flotsam.push({
      id: state.nextFlotsamId++,
      x: ship.x + randomRange(state.random, -18, 18),
      z: ship.z + randomRange(state.random, -18, 18),
      good: key,
      amount,
      gold: Math.round((ship.gold || 120) / crates),
      age: 0,
    });
  }
}

export function updateFlotsam(state, dt) {
  const player = state.player;
  for (let i = state.flotsam.length - 1; i >= 0; i -= 1) {
    const crate = state.flotsam[i];
    crate.age += dt;
    if (crate.age > 240) {
      state.flotsam.splice(i, 1);
      continue;
    }
    if (!player.alive || Math.hypot(player.x - crate.x, player.z - crate.z) > PICKUP_RADIUS) continue;
    const fits = Math.min(crate.amount, Math.floor(freeHoldTons(player) / GOODS[crate.good].tons));
    player.cargo[crate.good] += fits;
    player.gold += crate.gold;
    state.flotsam.splice(i, 1);
    state.emit('pickup', { x: crate.x, z: crate.z, good: crate.good, amount: fits, gold: crate.gold, lost: crate.amount - fits });
  }
}
