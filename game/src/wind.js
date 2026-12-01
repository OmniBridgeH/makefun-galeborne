// The wind: direction, strength, points of sail, heel and the heel range bonus.
import { POINTS_OF_SAIL } from './config.js';
import { DEG, angleBetween, clamp, damp, starboardVector, wrapAngle } from './angles.js';

const POLAR = [
  [0, 0.04], [30, 0.08], [40, 0.42], [52, 0.64], [70, 0.86], [95, 1.0], [125, 0.95], [150, 0.86], [180, 0.8],
];
const MAX_HEEL_DEG = 16;
const WINDWARD_BONUS_PER_DEG = 0.015;
const LEEWARD_LOSS_PER_DEG = 0.008;

export function createWind(random) {
  return {
    toward: random() * Math.PI * 2,
    speed: 14 + random() * 4,
    drift: (random() - 0.5) * 0.04,
    targetSpeed: 16,
    gustClock: 0,
    random,
  };
}

export function windFromHeading(wind) {
  return wrapAngle(wind.toward + Math.PI);
}

export function updateWind(wind, dt, stormLevel) {
  wind.gustClock -= dt;
  if (wind.gustClock <= 0) {
    wind.gustClock = 6 + wind.random() * 10;
    wind.drift = (wind.random() - 0.5) * 0.05;
    wind.targetSpeed = 9 + wind.random() * 12;
  }
  wind.toward = wrapAngle(wind.toward + wind.drift * dt * (1 + stormLevel * 2));
  const target = clamp(wind.targetSpeed + stormLevel * 10, 8, 30);
  wind.speed = damp(wind.speed, target, 0.25, dt);
}

function polarDrive(offDeg, pointBonus) {
  const off = clamp(offDeg + pointBonus, 0, 180);
  for (let i = 1; i < POLAR.length; i += 1) {
    const [a1, d1] = POLAR[i - 1];
    const [a2, d2] = POLAR[i];
    if (off <= a2) return d1 + (d2 - d1) * ((off - a1) / (a2 - a1));
  }
  return POLAR[POLAR.length - 1][1];
}

export function computePointOfSail(heading, wind, weatherly = 0) {
  const from = windFromHeading(wind);
  const offDeg = Math.abs(angleBetween(heading, from)) / DEG;
  const pointBonus = weatherly * 8;
  const effective = clamp(offDeg + pointBonus * (offDeg < 90 ? 1 : 0), 0, 180);
  const point = POINTS_OF_SAIL.find((p) => effective >= p.from && effective < p.to) ?? POINTS_OF_SAIL[3];
  const side = starboardVector(heading);
  const fromVec = { x: Math.sin(from), z: Math.cos(from) };
  const windwardSide = side.x * fromVec.x + side.z * fromVec.z >= 0 ? 'starboard' : 'port';
  return { key: point.key, label: point.label, offDeg, drive: polarDrive(offDeg, offDeg < 90 ? pointBonus : 0), heelFactor: point.heel, windwardSide };
}

export function calculateHeelAngle(point, wind, sailDrive) {
  const strength = clamp(wind.speed / 22, 0.3, 1.4);
  return MAX_HEEL_DEG * point.heelFactor * strength * sailDrive;
}

export function calculateHeelRangeBonus(heelDeg, side, windwardSide) {
  if (side === windwardSide) return heelDeg * WINDWARD_BONUS_PER_DEG;
  return -heelDeg * LEEWARD_LOSS_PER_DEG;
}
