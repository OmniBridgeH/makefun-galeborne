// The stage: renderer, sky dome, dusk lights, chase camera with orbit and shake, storm lighting and the island landforms.
import * as THREE from 'three';
import { PALETTE } from '../config.js';
import { clamp, damp } from '../angles.js';
import { harbourLayout } from '../world.js';
import { SKY_GLSL, createOcean, createSkyUniforms, sampleOceanWaveHeight, updateOcean } from './ocean.js';

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;
const SKY_FRAGMENT = /* glsl */ `
${SKY_GLSL}
uniform float uTime;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
void main() {
  vec3 dir = normalize(vDir);
  vec3 col = skyColor(dir);
  float up = max(dir.y, 0.0);
  vec2 uv = dir.xz / (up + 0.12) * 1.6 + vec2(uTime * 0.004, 0.0);
  float cloud = smoothstep(0.52 - uStorm * 0.25, 0.85, fbm(uv));
  float bandMask = smoothstep(0.015, 0.08, up) * (1.0 - smoothstep(0.35, 0.8, up));
  float sunSide = max(dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0.0);
  vec3 cloudLit = mix(vec3(0.46, 0.5, 0.62), uHorizonGlow * 1.25, (0.25 + 0.75 * pow(sunSide, 2.0)) * (1.0 - uStorm));
  cloudLit = mix(cloudLit, uStormSky * 0.8, uStorm);
  col = mix(col, cloudLit, cloud * bandMask * (0.6 + uStorm * 0.35));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createScene(canvas, world) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 1, 12000);
  const skyUniforms = createSkyUniforms();
  const skyMaterial = new THREE.ShaderMaterial({ uniforms: { ...skyUniforms, uTime: { value: 0 } }, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT, side: THREE.BackSide, depthWrite: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMaterial);
  sky.frustumCulled = false;
  sky.renderOrder = -2;
  const hemi = new THREE.HemisphereLight(0x9cc4e4, 0x0d2236, 1.1);
  // Low warm sun and a cold sky rim: amber edges on sails and crests against an indigo sea.
  const sun = new THREE.DirectionalLight(PALETTE.sun, 3.4);
  sun.position.copy(skyUniforms.uSunDir.value).multiplyScalar(1000);
  const rim = new THREE.DirectionalLight(0xa9c8ff, 1.3);
  rim.position.set(600, 400, 900);
  scene.add(sky, hemi, sun, sun.target, rim);
  const ocean = createOcean(scene, world.islands, [{ x: 0, z: 0 }, { x: -1000, z: -700 }], world.whirlpools, skyUniforms);
  const islands = world.islands.map((island) => buildIsland(scene, island));
  return {
    renderer, scene, camera, sky, skyMaterial, skyUniforms, hemi, sun, rim, ocean, islands,
    orbit: { yaw: 0, pitch: 0, dragging: false },
    shake: 0, aimLean: 0,
    camPos: new THREE.Vector3(),
    camLook: new THREE.Vector3(),
    framing: { distance: 138, height: 42, side: 0.32, lookAhead: 40, aimReach: 80 },
    initialised: false,
  };
}

export function resizeStage(stage) {
  stage.renderer.setSize(window.innerWidth, window.innerHeight, false);
  stage.camera.aspect = window.innerWidth / window.innerHeight;
  stage.camera.updateProjectionMatrix();
}

export function shakeCamera(stage, amount) {
  stage.shake = Math.min(1.2, stage.shake + amount);
}

// Low behind the quarter; a locked battery swings the eye over so the target side opens up.
export function updateChaseCamera(stage, ship, dt, time, aimSide = 0) {
  const f = stage.framing;
  const orbit = stage.orbit;
  if (!orbit.dragging) {
    orbit.yaw = damp(orbit.yaw, 0, 2.2, dt);
    orbit.pitch = damp(orbit.pitch, 0, 2.2, dt);
  }
  stage.aimLean = damp(stage.aimLean, aimSide, 2.5, dt);
  const yaw = ship.heading + Math.PI + f.side * (1 - Math.abs(stage.aimLean)) - stage.aimLean * 0.42 + orbit.yaw;
  const distance = f.distance * (1 + orbit.pitch * 0.4);
  const height = clamp(f.height + orbit.pitch * 40, 8, 120);
  const reach = stage.aimLean * f.aimReach;
  const wantPos = new THREE.Vector3(ship.x + Math.sin(yaw) * distance, height, ship.z + Math.cos(yaw) * distance);
  const wantLook = new THREE.Vector3(ship.x + Math.sin(ship.heading) * f.lookAhead - Math.cos(ship.heading) * reach, 10, ship.z + Math.cos(ship.heading) * f.lookAhead + Math.sin(ship.heading) * reach);
  if (!stage.initialised) {
    stage.camPos.copy(wantPos);
    stage.camLook.copy(wantLook);
    stage.initialised = true;
  }
  const k = 1 - Math.exp(-dt * 4.5);
  stage.camPos.lerp(wantPos, k);
  stage.camLook.lerp(wantLook, k);
  stage.camera.position.copy(stage.camPos);
  stage.camera.position.y = Math.max(stage.camPos.y, sampleOceanWaveHeight(stage.camPos.x, stage.camPos.z, time) + 4);
  if (stage.shake > 0.001) {
    const s = stage.shake * stage.shake * 1.6;
    stage.camera.position.x += (Math.sin(time * 91) + Math.sin(time * 57)) * s;
    stage.camera.position.y += Math.sin(time * 73) * s;
    stage.shake = damp(stage.shake, 0, 6, dt);
  }
  stage.camera.lookAt(stage.camLook);
}

export function setStormLighting(stage, storm, flash, time) {
  stage.skyUniforms.uStorm.value = storm;
  stage.skyUniforms.uFlash.value = flash;
  stage.skyMaterial.uniforms.uTime.value = time;
  stage.sun.intensity = 3.4 * (1 - storm * 0.78) + flash * 3;
  stage.hemi.intensity = 1.1 * (1 - storm * 0.45) + flash * 1.5;
  stage.renderer.toneMappingExposure = 0.95 - storm * 0.12;
}

export function animateIslands(stage, time) {
  for (const island of stage.islands) {
    if (island.beam) island.beam.rotation.y = time * 0.9 + island.phase;
    if (island.wreck) island.wreck.rotation.z = 0.32 + Math.sin(time * 0.6) * 0.015;
  }
}

export function renderStage(stage, time, swell) {
  updateOcean(stage.ocean, time, stage.camera, swell);
  stage.sky.position.copy(stage.camera.position);
  stage.renderer.render(stage.scene, stage.camera);
}

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });
const ROCK = mat(0x3a434c);
const BASALT = mat(0x3a3a3c, { flatShading: false, roughness: 1 });
const SAND = mat(0xcdb98c, { roughness: 1 });
const GRASS = mat(0x2f5a3f, { roughness: 1 });
const PINE = mat(0x1d3b30, { roughness: 1 });
const WOOD = mat(0x8a6646);
const DARK_WOOD = mat(0x4a3626);
const STONE = mat(0x8c8f8e, { roughness: 0.85 });
const ROOF = mat(0x7a2f24);
const LAMP_GLOW = new THREE.MeshBasicMaterial({ color: 0xffc46a });

function place(group, mesh, x, y, z) {
  mesh.position.set(x, y, z);
  group.add(mesh);
  return mesh;
}

// A cone with its rim pushed in and out by smooth seeded waves.
function mound(radius, height, segments, material, seed, jitter = 0.18) {
  // A tiny non-zero top radius: r169's ConeGeometry drops half the triangles of each ring when heightSegments > 1.
  const geometry = new THREE.CylinderGeometry(0.05, radius, height, segments, 6, false);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    if (y > height / 2 - 0.01) continue;
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const n = Math.sin(a * 3 + seed) * 0.6 + Math.sin(a * 5 + seed * 2.3) * 0.4;
    pos.setX(i, pos.getX(i) * (1 + n * jitter));
    pos.setZ(i, pos.getZ(i) * (1 + n * jitter));
  }
  // Keep the cone's own smooth normals: recomputing them splits the apex into bright and dark teeth.
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = height / 2 - 2;
  return mesh;
}

// A volcanic peak turned from a concave profile, with a crater lip and gently ridged flanks.
function volcanoPeak(radius, height, material, seed) {
  const profile = [];
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    profile.push(new THREE.Vector2(radius * (0.14 + 0.86 * Math.pow(1 - t, 1.25)), height * t));
  }
  profile.push(new THREE.Vector2(radius * 0.12, height * 0.96));
  const geometry = new THREE.LatheGeometry(profile, 40);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const a = Math.atan2(pos.getZ(i), pos.getX(i));
    const k = 1 + 0.07 * Math.sin(a * 5 + seed) + 0.04 * Math.sin(a * 9 + seed * 1.7);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function pine(x, z, scale) {
  const tree = new THREE.Group();
  place(tree, new THREE.Mesh(new THREE.ConeGeometry(4 * scale, 12 * scale, 7), PINE), 0, 6 * scale, 0);
  place(tree, new THREE.Mesh(new THREE.ConeGeometry(3 * scale, 9 * scale, 7), PINE), 0, 11 * scale, 0);
  tree.position.set(x, 0, z);
  return tree;
}

function buildIsland(scene, island) {
  const group = new THREE.Group();
  group.position.set(island.x, 0, island.z);
  const record = { group, beam: null, wreck: null, phase: island.index };
  const builders = { lighthouse: buildLighthousePort, volcano: buildTwinPeakVolcano, stacks: buildSeaStacks, atoll: buildAtoll, wreck: buildWreckShoal };
  builders[island.kind](group, record, island.r, island.index * 3.17 + 1, island);
  scene.add(group);
  return record;
}

// Bright at the top of the texture (the beam's narrow end) to black at the bottom: additive black is invisible.
function beamFadeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.35, '#7a7a7a');
  grad.addColorStop(1, '#000000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Stone base, banded tower, railed lantern room under a dome, lit windows and a turning beam.
function buildLighthouse(group, record, x, z) {
  const tower = new THREE.Group();
  tower.position.set(x, 4, z);
  place(tower, new THREE.Mesh(new THREE.CylinderGeometry(8, 9.5, 7, 12), STONE), 0, 3.5, 0);
  place(tower, new THREE.Mesh(new THREE.CylinderGeometry(3.4, 5.4, 40, 14), new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.7 })), 0, 27, 0);
  for (const y of [16, 32]) place(tower, new THREE.Mesh(new THREE.CylinderGeometry(4.9 - y * 0.04, 5.1 - y * 0.04, 4, 14), new THREE.MeshStandardMaterial({ color: 0xa83a2c })), 0, y, 0);
  for (const [y, a] of [[12, 0.3], [22, 2.2], [30, 4.1]]) {
    const pane = place(tower, new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), LAMP_GLOW), Math.sin(a) * 4.6, y, Math.cos(a) * 4.6);
    pane.rotation.y = a;
  }
  place(tower, new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.6, 0.8, 16), DARK_WOOD), 0, 47.4, 0);
  const rail = place(tower, new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 1.6, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0x1d2228, wireframe: true })), 0, 48.6, 0);
  rail.material.side = THREE.DoubleSide;
  place(tower, new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 5, 12), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })), 0, 50.5, 0);
  place(tower, new THREE.Mesh(new THREE.ConeGeometry(4.2, 4.5, 14), new THREE.MeshStandardMaterial({ color: 0x2a3138, metalness: 0.4, roughness: 0.5 })), 0, 55.2, 0);
  // Two beams whose narrow ends start at the lamp and widen outward, fading to nothing along their length.
  const beam = new THREE.Group();
  beam.position.set(x, 54.5, z);
  const beamMaterial = new THREE.MeshBasicMaterial({ map: beamFadeTexture(), color: 0xffd38a, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (const dir of [1, -1]) {
    const cone = place(beam, new THREE.Mesh(new THREE.CylinderGeometry(1.2, 20, 150, 20, 1, true), beamMaterial), dir * 75, 0, 0);
    cone.rotation.z = dir * (Math.PI / 2);
  }
  const glow = new THREE.PointLight(0xffc27a, 2.5, 260, 1.5);
  glow.position.set(x, 54.5, z);
  group.add(tower, beam, glow);
  record.beam = beam;
}

// A timber pier on pilings with bollards, cargo stacks and warm lanterns along it.
function buildPier(group, x, z, length) {
  place(group, new THREE.Mesh(new THREE.BoxGeometry(9, 1.2, length), WOOD), x, 3.2, z);
  for (let i = 0; i <= 6; i += 1) {
    const dz = z - length / 2 + (length * i) / 6;
    for (const dx of [-4, 4]) place(group, new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 7, 6), DARK_WOOD), x + dx, 0.5, dz);
    if (i % 2 === 0) place(group, new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.8, 1.4, 8), DARK_WOOD), x + 3.6, 4.4, dz);
    if (i % 3 === 1) {
      place(group, new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 6, 5), DARK_WOOD), x - 4, 6.6, dz);
      place(group, new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), LAMP_GLOW), x - 4, 9.8, dz);
      const light = new THREE.PointLight(0xffb060, 1.6, 50, 1.6);
      place(group, light, x - 4, 9.8, dz);
    }
  }
  for (let i = 0; i < 4; i += 1) {
    const crate = place(group, new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), mat(0x9a7448)), x - 1.5 + (i % 2) * 2.8, 5.1 + (i > 2 ? 2.6 : 0), z + length * 0.3 - Math.floor(i / 2) * 3);
    crate.rotation.y = i * 0.4;
  }
  for (let i = 0; i < 3; i += 1) place(group, new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 2.4, 10), mat(0x6a4226)), x + 1, 5, z - length * 0.2 + i * 2.3);
}

function buildLighthousePort(group, record, r, seed, island) {
  group.add(mound(r * 0.95, 10, 24, SAND, seed, 0.12));
  const hill = mound(r * 0.7, 46, 20, GRASS, seed + 1, 0.15);
  hill.position.y = 20;
  group.add(hill);
  for (let i = 0; i < 9; i += 1) {
    const a = i * 0.7 + seed;
    group.add(pine(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45 - r * 0.1, 0.9 + (i % 3) * 0.2));
  }
  for (const part of harbourLayout(island)) {
    if (part.kind === 'mole') place(group, new THREE.Mesh(new THREE.BoxGeometry(part.hx * 2, 5, part.hz * 2), STONE), part.x, 2.5, part.z);
    else buildPier(group, part.x, part.z, part.hz * 2);
  }
  for (let i = 0; i < 3; i += 1) {
    const x = -r * 0.25 + i * 20;
    place(group, new THREE.Mesh(new THREE.BoxGeometry(16, 11, 12), WOOD), x, 9, r * 0.72);
    place(group, new THREE.Mesh(new THREE.ConeGeometry(12, 7, 4), ROOF), x, 18, r * 0.72).rotation.y = Math.PI / 4;
    place(group, new THREE.Mesh(new THREE.PlaneGeometry(4, 3), LAMP_GLOW), x, 9, r * 0.72 + 6.05);
  }
  buildLighthouse(group, record, r * 0.62, r * 0.55);
}

// Two smooth basalt peaks with ridged flanks, a dull ember glow in the crater, and a belt of pines.
function buildTwinPeakVolcano(group, record, r, seed) {
  group.add(mound(r, 14, 28, BASALT, seed, 0.14));
  const peaks = [[r * 0.8, 72, -r * 0.2, -r * 0.1, BASALT], [r * 0.62, 54, r * 0.32, r * 0.12, mat(0x464c52, { flatShading: false })]];
  for (const [radius, height, x, z, material] of peaks) place(group, volcanoPeak(radius, height, material, seed + x), x, -2, z);
  const crater = place(group, new THREE.Mesh(new THREE.CylinderGeometry(r * 0.14, r * 0.15, 1.5, 20), new THREE.MeshBasicMaterial({ color: 0x5a1e10 })), -r * 0.2, 68.5, -r * 0.1);
  place(group, new THREE.PointLight(0xff5a20, 2, 90, 1.8), crater.position.x, 74, crater.position.z);
  for (let i = 0; i < 12; i += 1) {
    const a = i * 0.52 + seed;
    group.add(pine(Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72, 0.8 + (i % 4) * 0.15));
  }
}

function buildSeaStacks(group, record, r, seed) {
  for (let i = 0; i < 7; i += 1) {
    const a = i * 0.9 + seed;
    const d = r * (0.15 + (i % 3) * 0.22);
    const h = 30 + ((i * 37) % 50);
    const stack = place(group, new THREE.Mesh(new THREE.CylinderGeometry(5 + (i % 3) * 3, 9 + (i % 2) * 5, h, 9), ROCK), Math.cos(a) * d, h / 2 - 3, Math.sin(a) * d);
    stack.rotation.z = Math.sin(seed + i) * 0.08;
    place(group, new THREE.Mesh(new THREE.ConeGeometry(6 + (i % 3) * 3, 6, 9), GRASS), stack.position.x, h - 1, stack.position.z);
  }
}

function buildAtoll(group, record, r, seed) {
  const ring = place(group, new THREE.Mesh(new THREE.TorusGeometry(r * 0.72, r * 0.16, 6, 28), SAND), 0, 0.5, 0);
  ring.rotation.x = Math.PI / 2;
  ring.scale.z = 0.25;
  for (let i = 0; i < 10; i += 1) {
    const a = (i / 10) * Math.PI * 2 + seed;
    const palm = new THREE.Group();
    const trunk = place(palm, new THREE.Mesh(new THREE.CylinderGeometry(0.8, 1.2, 16, 5), WOOD), 0, 8, 0);
    trunk.rotation.z = 0.2;
    place(palm, new THREE.Mesh(new THREE.ConeGeometry(7, 4, 6), GRASS), 1.6, 16, 0);
    palm.position.set(Math.cos(a) * r * 0.72, 2, Math.sin(a) * r * 0.72);
    palm.rotation.y = a;
    group.add(palm);
  }
}

function buildWreckShoal(group, record, r, seed) {
  group.add(mound(r * 0.6, 4, 12, ROCK, seed, 0.3));
  const wreck = new THREE.Group();
  place(wreck, new THREE.Mesh(new THREE.BoxGeometry(12, 9, 40), mat(0x3b2a1e)), 0, 1, 0);
  place(wreck, new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1, 34, 6), WOOD), 0, 18, 4);
  place(wreck, new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 18, 5), WOOD), 0, 28, 4).rotation.z = Math.PI / 2 + 0.3;
  wreck.rotation.set(-0.12, 0, 0.32);
  group.add(wreck);
  record.wreck = wreck;
}
