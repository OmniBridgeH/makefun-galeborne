// Heading arithmetic shared by sailing, gunnery, AI and the HUD (north is -z).

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export function wrapAngle(angle) {
  let a = angle % TAU;
  if (a <= -Math.PI) a += TAU;
  if (a > Math.PI) a -= TAU;
  return a;
}

export function angleBetween(from, to) {
  return wrapAngle(to - from);
}

export function headingVector(h) {
  return { x: Math.sin(h), z: Math.cos(h) };
}

export function starboardVector(h) {
  return { x: -Math.cos(h), z: Math.sin(h) };
}

export function headingToward(x1, z1, x2, z2) {
  return Math.atan2(x2 - x1, z2 - z1);
}

export function compassBearing(h) {
  const deg = (Math.PI - h) / DEG;
  return ((deg % 360) + 360) % 360;
}

export function compassPoint(bearing) {
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return names[Math.round(bearing / 22.5) % 16];
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function damp(current, target, rate, dt) {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}
