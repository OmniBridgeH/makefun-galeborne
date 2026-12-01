// Everything that flies, burns or foams: tracers, aim arc, muzzle fire, smoke, splashes, wakes, flotsam, rain, lightning.
import * as THREE from 'three';
import { AMMO } from '../config.js';
import { createRandom, randomRange } from '../random.js';
import { sampleOceanWaveHeight } from './ocean.js';

const TRAIL_POINTS = 50;
const WAKE_POINTS = 44;
const RAIN_DROPS = 1400;
const BOLT_LIFE = 0.9;
const ENEMY_SHOT_COLOR = 0xff5a48;
const MAX_SPRITES = 480;

function softTexture(inner, outer) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.45, outer);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// A ribbon through a list of points, rebuilt each frame: 'camera' faces the eye, 'flat' lies on the water.
function createRibbon(maxPoints, material) {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(maxPoints * 6);
  const colors = new Float32Array(maxPoints * 8);
  const indices = [];
  for (let i = 0; i < maxPoints - 1; i += 1) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, positions, colors, maxPoints };
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

function shapeRibbon(ribbon, points, camera, facing, widthAt, colorAt) {
  const n = Math.min(points.length, ribbon.maxPoints);
  const pos = ribbon.positions;
  for (let i = 0; i < n; i += 1) {
    const p = points[i];
    const q = points[Math.min(n - 1, i + 1)];
    const o = points[Math.max(0, i - 1)];
    tmpA.set(q.x - o.x, q.y - o.y, q.z - o.z).normalize();
    if (facing === 'flat') tmpC.set(-tmpA.z, 0, tmpA.x).normalize();
    else tmpC.crossVectors(tmpA, tmpB.set(camera.position.x - p.x, camera.position.y - p.y, camera.position.z - p.z)).normalize();
    const w = widthAt(i, n) / 2;
    pos.set([p.x + tmpC.x * w, p.y + tmpC.y * w, p.z + tmpC.z * w, p.x - tmpC.x * w, p.y - tmpC.y * w, p.z - tmpC.z * w], i * 6);
    const c = colorAt(i, n);
    ribbon.colors.set(c, i * 8);
    ribbon.colors.set(c, i * 8 + 4);
  }
  ribbon.mesh.geometry.attributes.position.needsUpdate = true;
  ribbon.mesh.geometry.attributes.color.needsUpdate = true;
  ribbon.mesh.geometry.setDrawRange(0, Math.max(0, (n - 1) * 6));
}

export function createEffects(stage) {
  const fx = {
    stage,
    random: createRandom(911),
    smokeTexture: softTexture('rgba(235,238,240,0.95)', 'rgba(200,205,210,0.5)'),
    glowTexture: softTexture('rgba(255,255,255,1)', 'rgba(255,220,160,0.6)'),
    darkTexture: softTexture('rgba(40,38,36,0.95)', 'rgba(30,30,30,0.5)'),
    sprites: [], debris: [], rings: [], ghostTrails: [], moorings: [],
    tracers: new Map(), wakes: new Map(), crates: new Map(),
    group: new THREE.Group(),
    flashLight: new THREE.PointLight(0xffa04a, 0, 220, 1.6),
    time: 0, aim: null, boltLife: 0,
  };
  stage.scene.add(fx.group, fx.flashLight);
  const basic = (extra) => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...extra });
  fx.additive = basic({ blending: THREE.AdditiveBlending });
  fx.blended = basic({});
  fx.foamMaterial = basic({ polygonOffset: true, polygonOffsetFactor: -2 });

  fx.aimRibbon = createRibbon(40, fx.blended);
  fx.aimGlow = createRibbon(40, fx.additive);
  fx.aimTrack = createRibbon(40, fx.foamMaterial);
  fx.aimRing = new THREE.Mesh(new THREE.RingGeometry(7, 9, 48), new THREE.MeshBasicMaterial({ color: 0xffc35a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  fx.aimInner = new THREE.Mesh(new THREE.RingGeometry(2.2, 3.2, 32), fx.aimRing.material);
  fx.aimRing.rotation.x = fx.aimInner.rotation.x = -Math.PI / 2;
  fx.group.add(fx.aimGlow.mesh, fx.aimRibbon.mesh, fx.aimTrack.mesh, fx.aimRing, fx.aimInner);

  const rainPositions = new Float32Array(RAIN_DROPS * 6);
  for (let i = 0; i < RAIN_DROPS; i += 1) {
    const x = randomRange(fx.random, -160, 160);
    const y = randomRange(fx.random, 0, 120);
    const z = randomRange(fx.random, -160, 160);
    rainPositions.set([x, y, z, x + 1.2, y - 7, z], i * 6);
  }
  const rainGeometry = new THREE.BufferGeometry();
  rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  fx.rain = new THREE.LineSegments(rainGeometry, new THREE.LineBasicMaterial({ color: 0xb8cce0, transparent: true, opacity: 0, depthWrite: false }));
  fx.rain.frustumCulled = false;
  fx.bolt = createRibbon(18, fx.additive);
  stage.scene.add(fx.rain);
  fx.group.add(fx.bolt.mesh);
  return fx;
}

// Teal at the bottom of the texture to black at the top: an additive curtain that fades into the air.
function curtainTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 64, 0, 0);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.4, '#5a5a5a');
  grad.addColorStop(1, '#000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(canvas);
}

// Each mooring: a ring on the water and a low glowing curtain that shows from afar to guide you home.
export function addMooringRings(fx, moorings) {
  const curtainMap = curtainTexture();
  for (const m of moorings) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(58, 64, 64), new THREE.MeshBasicMaterial({ color: 0x4ce0d2, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(m.x, 0.6, m.z);
    const curtain = new THREE.Mesh(new THREE.CylinderGeometry(61, 61, 22, 64, 1, true), new THREE.MeshBasicMaterial({ map: curtainMap, color: 0x4ce0d2, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    curtain.position.set(m.x, 11, m.z);
    fx.group.add(ring, curtain);
    fx.moorings.push({ ring, curtain, x: m.x, z: m.z });
  }
}

function updateMoorings(fx, player, time) {
  for (const m of fx.moorings) {
    m.ring.material.opacity = 0.25 + Math.sin(time * 2) * 0.1;
    const d = Math.hypot(player.x - m.x, player.z - m.z);
    const show = fx.quietBeacons ? 0 : smoothstep(180, 260, d) * (1 - smoothstep(620, 750, d));
    m.curtain.material.opacity = show * (0.42 + Math.sin(time * 1.6) * 0.08);
    m.curtain.visible = m.curtain.material.opacity > 0.005;
  }
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function spawnSprite(fx, texture, o) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: o.color ?? 0xffffff, transparent: true, depthWrite: false, blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: o.opacity ?? 1 }));
  sprite.position.set(o.x, o.y, o.z);
  sprite.scale.setScalar(o.size);
  fx.group.add(sprite);
  fx.sprites.push({ sprite, life: o.life, age: 0, grow: o.grow ?? 0, size: o.size, vx: o.vx ?? 0, vy: o.vy ?? 0, vz: o.vz ?? 0, gravity: o.gravity ?? 0, opacity: o.opacity ?? 1, stretch: o.stretch ?? 1 });
  if (fx.sprites.length > MAX_SPRITES) retireSprite(fx, 0);
}

function retireSprite(fx, index) {
  const s = fx.sprites[index];
  fx.group.remove(s.sprite);
  s.sprite.material.dispose();
  fx.sprites.splice(index, 1);
}

function spawnRipple(fx, x, z, radius, color = 0xe8f4fb, life = 1.6) {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 40), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, sampleOceanWaveHeight(x, z, fx.time) + 0.4, z);
  fx.group.add(ring);
  fx.rings.push({ ring, age: 0, life, radius });
}

// One gun going off: a hot flash, a tongue of fire, sparks, and three layers of powder smoke drifting downwind.
export function onMuzzle(fx, e, windToward) {
  const { x, y, z, dirX, dirZ } = e;
  const flashColor = e.ammo === 'chain' ? 0x9ff6ff : 0xffa63a;
  spawnSprite(fx, fx.glowTexture, { x: x + dirX * 2, y, z: z + dirZ * 2, size: 12, grow: 14, life: 0.2, color: flashColor, additive: true });
  spawnSprite(fx, fx.glowTexture, { x: x + dirX * 6, y, z: z + dirZ * 6, size: 7, grow: 10, life: 0.14, color: 0xffffff, additive: true });
  for (let i = 0; i < 4; i += 1) {
    spawnSprite(fx, fx.glowTexture, { x, y, z, size: 0.9, life: 0.5, vx: dirX * randomRange(fx.random, 25, 45) + randomRange(fx.random, -4, 4), vy: randomRange(fx.random, 2, 8), vz: dirZ * randomRange(fx.random, 25, 45) + randomRange(fx.random, -4, 4), gravity: 18, color: 0xffd080, additive: true });
  }
  const wx = Math.sin(windToward) * 2.4;
  const wz = Math.cos(windToward) * 2.4;
  for (let i = 0; i < 6; i += 1) {
    const out = 3 + i * 2.4;
    const thick = i < 2 ? 0.85 : 0.65;
    spawnSprite(fx, fx.smokeTexture, {
      x: x + dirX * out, y: y + randomRange(fx.random, 0, 1.8), z: z + dirZ * out,
      size: randomRange(fx.random, 4.5, 7), grow: randomRange(fx.random, 6, 10), life: randomRange(fx.random, 3.2, 5),
      vx: dirX * (6 - i) + wx, vy: randomRange(fx.random, 0.6, 1.8), vz: dirZ * (6 - i) + wz,
      color: i < 2 ? 0xf2f2ee : 0xc8ccd2, opacity: thick,
    });
  }
  fx.flashLight.position.set(x, y + 3, z);
  fx.flashLight.intensity = e.first ? 70 : Math.max(fx.flashLight.intensity, 40);
}

// A tall white water column with a crown of spray and two spreading rings.
export function onSplash(fx, e) {
  const y = sampleOceanWaveHeight(e.x, e.z, fx.time);
  const tall = e.ammo === 'grape' ? 0.5 : 1;
  spawnSprite(fx, fx.smokeTexture, { x: e.x, y: y + 13 * tall, z: e.z, size: 7 * tall, grow: 4, life: 1.7, vy: 5, color: 0xf6fcff, opacity: 0.97, stretch: 4.2 });
  spawnSprite(fx, fx.smokeTexture, { x: e.x, y: y + 6 * tall, z: e.z, size: 9 * tall, grow: 5, life: 1.4, vy: 3, color: 0xffffff, opacity: 0.9, stretch: 2.2 });
  spawnSprite(fx, fx.smokeTexture, { x: e.x, y: y + 2, z: e.z, size: 10 * tall, grow: 12, life: 2, vy: 1, color: 0xe2f1f8, opacity: 0.7 });
  for (let i = 0; i < 12; i += 1) {
    spawnSprite(fx, fx.smokeTexture, {
      x: e.x, y: y + 1, z: e.z, size: randomRange(fx.random, 2, 3.8) * tall, grow: 2.5, life: randomRange(fx.random, 1.1, 1.8),
      vx: randomRange(fx.random, -5, 5), vy: randomRange(fx.random, 16, 28) * tall, vz: randomRange(fx.random, -5, 5), gravity: 30,
      color: 0xeaf6ff, opacity: 0.9,
    });
  }
  spawnRipple(fx, e.x, e.z, 18 * tall);
  spawnRipple(fx, e.x, e.z, 10 * tall, 0xbfe8f5, 1.1);
}

export function onHit(fx, e) {
  spawnSprite(fx, fx.glowTexture, { x: e.x, y: e.y, z: e.z, size: 9, grow: 14, life: 0.25, color: 0xffa040, additive: true });
  const woodMaterial = new THREE.MeshStandardMaterial({ color: 0x8a6440, flatShading: true });
  for (let i = 0; i < 9; i += 1) {
    const chip = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, randomRange(fx.random, 1, 2.6)), woodMaterial);
    chip.position.set(e.x, e.y, e.z);
    fx.group.add(chip);
    fx.debris.push({ mesh: chip, vx: randomRange(fx.random, -9, 9), vy: randomRange(fx.random, 6, 16), vz: randomRange(fx.random, -9, 9), spin: randomRange(fx.random, -9, 9), age: 0, life: 1.6 });
  }
  for (let i = 0; i < 6; i += 1) {
    spawnSprite(fx, fx.glowTexture, { x: e.x, y: e.y, z: e.z, size: 1.2, life: 0.7, vx: randomRange(fx.random, -14, 14), vy: randomRange(fx.random, 4, 14), vz: randomRange(fx.random, -14, 14), gravity: 20, color: 0xffc060, additive: true });
  }
  spawnSprite(fx, fx.darkTexture, { x: e.x, y: e.y + 1, z: e.z, size: 5, grow: 7, life: 2.6, vy: 2.5, color: 0x55524f, opacity: 0.7 });
}

export function onSunk(fx, e) {
  const s = e.ship;
  for (let i = 0; i < 8; i += 1) {
    spawnSprite(fx, fx.glowTexture, { x: s.x + randomRange(fx.random, -8, 8), y: 4, z: s.z + randomRange(fx.random, -8, 8), size: 10, grow: 18, life: 0.6, vy: 6, color: 0xff7a2e, additive: true });
    spawnSprite(fx, fx.darkTexture, { x: s.x + randomRange(fx.random, -10, 10), y: 6, z: s.z + randomRange(fx.random, -10, 10), size: 10, grow: 10, life: 5, vy: 4, color: 0x3c3a38, opacity: 0.8 });
  }
  spawnRipple(fx, s.x, s.z, 40, 0xe8f4fb, 3);
}

export function setAimPreview(fx, arc, ready) {
  fx.aim = arc ? { arc, ready } : null;
}

function tracerFor(fx, p) {
  let tracer = fx.tracers.get(p.id);
  if (tracer) return tracer;
  const hostile = p.owner && p.owner.faction !== 'player';
  const ammo = AMMO[p.ammo];
  const ball = new THREE.Group();
  const core = new THREE.Mesh(new THREE.SphereGeometry(p.ammo === 'grape' ? 0.5 : 0.9, 8, 6), new THREE.MeshBasicMaterial({ color: 0x15171a }));
  ball.add(core);
  if (p.ammo === 'chain') {
    const twin = core.clone();
    twin.position.x = 2.2;
    core.position.x = -2.2;
    const link = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 4.4, 4), new THREE.MeshBasicMaterial({ color: 0x9ff6ff }));
    link.rotation.z = Math.PI / 2;
    ball.add(twin, link);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: fx.glowTexture, color: hostile ? ENEMY_SHOT_COLOR : ammo.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(p.ammo === 'grape' ? 3 : 5.2);
  ball.add(halo);
  const ribbon = createRibbon(TRAIL_POINTS, fx.additive);
  const glow = createRibbon(TRAIL_POINTS, fx.additive);
  fx.group.add(ball, glow.mesh, ribbon.mesh);
  tracer = { ball, ribbon, glow, points: [], color: new THREE.Color(hostile ? ENEMY_SHOT_COLOR : ammo.trail), ammo: p.ammo, fade: 1 };
  fx.tracers.set(p.id, tracer);
  return tracer;
}

// A bright core and a wide soft glow, so the arc stays a solid line when the screenshot is shrunk.
function drawTrail(tracer, fade, camera) {
  const c = tracer.color;
  const width = tracer.ammo === 'grape' ? 0.9 : tracer.ammo === 'chain' ? 2.2 : 1.9;
  const alphaAt = (i, n) => (0.15 + 0.85 * Math.pow(i / Math.max(1, n - 1), 1.2)) * fade;
  shapeRibbon(tracer.ribbon, tracer.points, camera, 'camera', (i, n) => width * (0.35 + 0.65 * (i / Math.max(1, n - 1))), (i, n) => {
    const a = alphaAt(i, n);
    return [Math.min(1, c.r * 1.3) * a, Math.min(1, c.g * 1.3) * a, Math.min(1, c.b * 1.3) * a, a];
  });
  shapeRibbon(tracer.glow, tracer.points, camera, 'camera', () => width * 3.2, (i, n) => {
    const a = alphaAt(i, n) * 0.32;
    return [c.r * a, c.g * a, c.b * a, a];
  });
}

function updateTracers(fx, projectiles, dt, camera) {
  const live = new Set();
  for (const p of projectiles) {
    live.add(p.id);
    const tracer = tracerFor(fx, p);
    tracer.ball.position.set(p.x, p.y, p.z);
    tracer.ball.rotation.y += dt * 14;
    tracer.points.push({ x: p.x, y: p.y, z: p.z });
    if (tracer.points.length > TRAIL_POINTS) tracer.points.shift();
  }
  for (const [id, tracer] of fx.tracers) {
    if (live.has(id)) continue;
    fx.group.remove(tracer.ball);
    fx.tracers.delete(id);
    fx.ghostTrails.push(tracer);
  }
  for (const tracer of fx.tracers.values()) drawTrail(tracer, 1, camera);
  for (let i = fx.ghostTrails.length - 1; i >= 0; i -= 1) {
    const ghost = fx.ghostTrails[i];
    ghost.fade -= dt * 1.2;
    if (ghost.fade > 0) {
      drawTrail(ghost, ghost.fade, camera);
      continue;
    }
    fx.group.remove(ghost.ribbon.mesh, ghost.glow.mesh);
    ghost.ribbon.mesh.geometry.dispose();
    ghost.glow.mesh.geometry.dispose();
    fx.ghostTrails.splice(i, 1);
  }
}

function updateAim(fx, camera, time) {
  const visible = !!fx.aim;
  for (const m of [fx.aimRibbon.mesh, fx.aimGlow.mesh, fx.aimTrack.mesh, fx.aimRing, fx.aimInner]) m.visible = visible;
  if (!visible) return;
  const { arc, ready } = fx.aim;
  const color = new THREE.Color(AMMO[arc.ammo].trail);
  const alpha = ready ? 0.95 : 0.6;
  const points = arc.points.map((p) => ({ x: p.x, y: Math.max(p.y, 0.6), z: p.z }));
  shapeRibbon(fx.aimRibbon, points, camera, 'camera', () => 1.1, (i) => [color.r, color.g, color.b, alpha * (Math.floor(i + time * 6) % 3 === 0 ? 0.15 : 1)]);
  shapeRibbon(fx.aimGlow, points, camera, 'camera', () => 2.6, () => [color.r * 0.3, color.g * 0.3, color.b * 0.3, 0.3]);
  const track = arc.points.map((q) => ({ x: q.x, y: sampleOceanWaveHeight(q.x, q.z, time) + 0.45, z: q.z }));
  shapeRibbon(fx.aimTrack, track, camera, 'flat', () => 1.4, (i) => [color.r, color.g, color.b, (i % 2 === 0 ? 0.75 : 0.05) * alpha]);
  const land = arc.landing;
  const y = sampleOceanWaveHeight(land.x, land.z, time) + 0.5;
  fx.aimRing.position.set(land.x, y, land.z);
  fx.aimInner.position.set(land.x, y, land.z);
  fx.aimRing.scale.setScalar((1 + Math.sin(time * 6) * 0.08) * (arc.ammo === 'grape' ? 2.2 : 1.4));
  fx.aimRing.material.color.copy(color);
}

function updateWakes(fx, ships, meshes, dt, camera, time) {
  for (const ship of ships) {
    let wake = fx.wakes.get(ship.id);
    if (!wake) {
      wake = { left: createRibbon(WAKE_POINTS, fx.foamMaterial), right: createRibbon(WAKE_POINTS, fx.foamMaterial), centre: createRibbon(WAKE_POINTS, fx.foamMaterial), track: [], clock: 0 };
      fx.group.add(wake.left.mesh, wake.right.mesh, wake.centre.mesh);
      fx.wakes.set(ship.id, wake);
    }
    wake.clock -= dt;
    const back = ship.cls.length * 0.48;
    if (wake.clock <= 0) {
      wake.clock = 0.12;
      wake.track.unshift({ x: ship.x - Math.sin(ship.heading) * back, z: ship.z - Math.cos(ship.heading) * back, h: ship.heading, speed: ship.speed, age: 0 });
      if (wake.track.length > WAKE_POINTS) wake.track.pop();
    }
    for (const t of wake.track) t.age += dt;
    const visible = ship.alive && wake.track.length > 2;
    wake.left.mesh.visible = wake.right.mesh.visible = wake.centre.mesh.visible = visible;
    if (!visible) continue;
    const beam = ship.cls.beam * 0.45;
    const strength = Math.min(1, ship.speed / 10);
    const edge = (sign) => wake.track.map((t) => {
      const spread = beam + t.age * (2.2 + t.speed * 0.35);
      const x = t.x - Math.cos(t.h) * sign * spread;
      const z = t.z + Math.sin(t.h) * sign * spread;
      return { x, y: sampleOceanWaveHeight(x, z, time) + 0.35, z };
    });
    const foam = (i, n) => [0.93, 0.97, 1, (1 - i / n) * 0.5 * strength];
    shapeRibbon(wake.left, edge(1), camera, 'flat', (i) => 0.9 + i * 0.07, foam);
    shapeRibbon(wake.right, edge(-1), camera, 'flat', (i) => 0.9 + i * 0.07, foam);
    const centre = wake.track.map((t) => ({ x: t.x, y: sampleOceanWaveHeight(t.x, t.z, time) + 0.3, z: t.z }));
    shapeRibbon(wake.centre, centre, camera, 'flat', (i) => beam * 1.4 + i * 0.5, (i, n) => [0.85, 0.95, 1, (1 - i / n) * 0.35 * strength]);
    if (ship.speed > 6 && fx.random() < dt * ship.speed * 0.35) {
      const bx = ship.x + Math.sin(ship.heading) * ship.cls.length * 0.5;
      const bz = ship.z + Math.cos(ship.heading) * ship.cls.length * 0.5;
      spawnSprite(fx, fx.smokeTexture, { x: bx, y: sampleOceanWaveHeight(bx, bz, time) + 1, z: bz, size: 2.5, grow: 4, life: 0.9, vx: randomRange(fx.random, -3, 3), vy: 3, vz: randomRange(fx.random, -3, 3), gravity: 6, color: 0xf2f9ff, opacity: 0.8 });
    }
    const mesh = meshes.get(ship.id);
    if (mesh && ship.hull / ship.hullMax < 0.4 && fx.random() < dt * 9) {
      const a = mesh.localToWorld(mesh.userData.smokeAnchor.clone());
      spawnSprite(fx, fx.darkTexture, { x: a.x, y: a.y, z: a.z, size: 4, grow: 9, life: 4.5, vx: 1.5, vy: 5, vz: 1.5, color: 0x2a2826, opacity: 0.85 });
      if (fx.random() < 0.6) spawnSprite(fx, fx.glowTexture, { x: a.x, y: a.y, z: a.z, size: 3.5, grow: 2, life: 0.5, vy: 4, color: 0xff6a24, additive: true });
      if (fx.random() < 0.5) spawnSprite(fx, fx.glowTexture, { x: a.x, y: a.y + 2, z: a.z, size: 0.8, life: 1.4, vx: randomRange(fx.random, -3, 3), vy: 9, vz: randomRange(fx.random, -3, 3), color: 0xffb050, additive: true });
    }
  }
  for (const [id, wake] of fx.wakes) {
    if (ships.some((s) => s.id === id)) continue;
    fx.group.remove(wake.left.mesh, wake.right.mesh, wake.centre.mesh);
    fx.wakes.delete(id);
  }
}

// Salvage afloat: a banded crate, a cask and loose planks, ringed by a soft gold glow on the water.
function buildFlotsamMesh(seed) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5530, roughness: 0.8, emissive: 0x2a1a08 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xf5b951, emissive: 0x7a4c10, metalness: 0.5, roughness: 0.4 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 3.2), wood);
  crate.add(new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.45, 3.3), gold));
  const cask = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.6, 12), new THREE.MeshStandardMaterial({ color: 0x5e3a20, roughness: 0.8 }));
  cask.rotation.z = Math.PI / 2;
  cask.position.set(3.4, -0.5, 1.2);
  for (const dx of [-0.9, 0.9]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.12, 6, 16), gold);
    hoop.rotation.y = Math.PI / 2;
    hoop.position.x = dx;
    cask.add(hoop);
  }
  group.add(crate, cask);
  for (let i = 0; i < 3; i += 1) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 4 + i), wood);
    plank.position.set(-3 + i * 1.4, -0.9, -2.5 + i * 0.8);
    plank.rotation.y = seed + i * 0.9;
    group.add(plank);
  }
  const halo = new THREE.Mesh(new THREE.RingGeometry(3, 8, 40), new THREE.MeshBasicMaterial({ color: 0xffc865, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.9;
  const glint = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  glint.scale.setScalar(4);
  glint.position.y = 2.2;
  group.add(halo, glint);
  group.userData = { halo, glint };
  return group;
}

function updateCrates(fx, flotsam, time) {
  const live = new Set();
  for (const crate of flotsam) {
    live.add(crate.id);
    let mesh = fx.crates.get(crate.id);
    if (!mesh) {
      mesh = buildFlotsamMesh(crate.id);
      mesh.userData.glint.material.map = fx.glowTexture;
      fx.group.add(mesh);
      fx.crates.set(crate.id, mesh);
    }
    mesh.position.set(crate.x, sampleOceanWaveHeight(crate.x, crate.z, time) + 0.4, crate.z);
    mesh.rotation.set(Math.sin(time * 1.3 + crate.id) * 0.15, time * 0.2 + crate.id, Math.cos(time * 1.1 + crate.id) * 0.15);
    mesh.userData.halo.scale.setScalar(1 + Math.sin(time * 3 + crate.id) * 0.15);
    mesh.userData.glint.material.opacity = 0.35 + 0.25 * Math.sin(time * 4 + crate.id);
  }
  for (const [id, mesh] of fx.crates) {
    if (live.has(id)) continue;
    fx.group.remove(mesh);
    fx.crates.delete(id);
  }
}

function updateRain(fx, camera, storm, windToward, dt) {
  fx.rain.material.opacity = storm * 0.55;
  fx.rain.visible = storm > 0.02;
  if (!fx.rain.visible) return;
  fx.rain.position.set(camera.position.x, camera.position.y - 40, camera.position.z);
  const pos = fx.rain.geometry.attributes.position;
  const sx = Math.sin(windToward) * 2.5;
  const sz = Math.cos(windToward) * 2.5;
  const wrap = (v) => (v > 160 ? v - 320 : v < -160 ? v + 320 : v);
  for (let i = 0; i < RAIN_DROPS; i += 1) {
    let y = pos.getY(i * 2) - dt * 120;
    if (y < 0) y += 120;
    const x = wrap(pos.getX(i * 2) + sx * dt * 10);
    const z = wrap(pos.getZ(i * 2) + sz * dt * 10);
    pos.setXYZ(i * 2, x, y, z);
    pos.setXYZ(i * 2 + 1, x + sx, y - 7, z + sz);
  }
  pos.needsUpdate = true;
}

export function strikeLightning(fx, x, z) {
  const points = [];
  let px = x;
  let pz = z;
  for (let i = 0; i < 18; i += 1) {
    px += randomRange(fx.random, -14, 14);
    pz += randomRange(fx.random, -14, 14);
    points.push({ x: px, y: 380 - i * 22, z: pz });
  }
  fx.boltPoints = points;
  fx.boltLife = BOLT_LIFE;
}

function updateParticles(fx, dt, time) {
  for (let i = fx.sprites.length - 1; i >= 0; i -= 1) {
    const s = fx.sprites[i];
    s.age += dt;
    if (s.age >= s.life) {
      retireSprite(fx, i);
      continue;
    }
    const t = s.age / s.life;
    s.vy -= s.gravity * dt;
    s.sprite.position.x += s.vx * dt;
    s.sprite.position.y += s.vy * dt;
    s.sprite.position.z += s.vz * dt;
    s.vx *= 1 - dt * 0.8;
    s.vz *= 1 - dt * 0.8;
    const size = s.size + s.grow * t;
    s.sprite.scale.set(size, size * (s.stretch > 1 ? s.stretch * (1 - t * 0.6) : 1), 1);
    s.sprite.material.opacity = s.opacity * (1 - t) * Math.min(1, s.age * 20);
  }
  for (let i = fx.debris.length - 1; i >= 0; i -= 1) {
    const d = fx.debris[i];
    const m = d.mesh;
    d.age += dt;
    d.vy -= 30 * dt;
    m.position.x += d.vx * dt;
    m.position.z += d.vz * dt;
    m.position.y = Math.max(sampleOceanWaveHeight(m.position.x, m.position.z, time), m.position.y + d.vy * dt);
    m.rotation.x += d.spin * dt;
    m.rotation.y += d.spin * dt * 0.7;
    if (d.age <= d.life) continue;
    fx.group.remove(m);
    m.geometry.dispose();
    fx.debris.splice(i, 1);
  }
  for (let i = fx.rings.length - 1; i >= 0; i -= 1) {
    const r = fx.rings[i];
    r.age += dt;
    const t = r.age / r.life;
    r.ring.scale.setScalar(1 + r.radius * t);
    r.ring.material.opacity = 0.8 * (1 - t);
    if (t < 1) continue;
    fx.group.remove(r.ring);
    r.ring.geometry.dispose();
    fx.rings.splice(i, 1);
  }
}

export function updateEffects(fx, state, meshes, dt, time) {
  fx.time = time;
  const camera = fx.stage.camera;
  updateParticles(fx, dt, time);
  fx.flashLight.intensity *= Math.exp(-dt * 14);
  updateTracers(fx, state.projectiles, dt, camera);
  updateAim(fx, camera, time);
  updateWakes(fx, state.ships, meshes, dt, camera, time);
  updateCrates(fx, state.flotsam, time);
  updateRain(fx, camera, state.stormLevel, state.wind.toward, dt);
  updateMoorings(fx, state.player, time);
  fx.bolt.mesh.visible = fx.boltLife > 0;
  if (fx.boltLife > 0) {
    fx.boltLife -= dt;
    const a = Math.max(0, fx.boltLife / BOLT_LIFE);
    shapeRibbon(fx.bolt, fx.boltPoints, camera, 'camera', (i) => 5 - i * 0.2, () => [0.8 * a, 0.9 * a, a, a]);
  }
}
