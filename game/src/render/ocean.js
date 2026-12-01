// The sea surface: GLSL Gerstner swell with a chart printed on the water, sampled on the CPU too.
import * as THREE from 'three';
import { PALETTE } from '../config.js';

const MAX_ISLANDS = 12;
const SEA_EXTENT = 5200;
const GRID = 300;

const WAVES = [
  { dx: 0.96, dz: 0.28, length: 132, amp: 1.5, q: 0.32 },
  { dx: -0.37, dz: 0.93, length: 74, amp: 0.85, q: 0.3 },
  { dx: 0.71, dz: -0.7, length: 41, amp: 0.42, q: 0.28 },
  { dx: -0.92, dz: -0.39, length: 23, amp: 0.2, q: 0.25 },
];
const WAVE_DATA = WAVES.map((w) => {
  const k = (Math.PI * 2) / w.length;
  return { ...w, k, omega: Math.sqrt(9.8 * k) * 0.9 };
});

export function sampleOceanWaveHeight(x, z, time, swell = 1) {
  let h = 0;
  for (const w of WAVE_DATA) h += w.amp * swell * Math.sin(w.k * (w.dx * x + w.dz * z) - w.omega * time);
  return h;
}

export function sampleOceanSlope(x, z, time, swell = 1) {
  let sx = 0;
  let sz = 0;
  for (const w of WAVE_DATA) {
    const c = w.amp * swell * w.k * Math.cos(w.k * (w.dx * x + w.dz * z) - w.omega * time);
    sx += c * w.dx;
    sz += c * w.dz;
  }
  return { x: sx, z: sz };
}

export const SKY_GLSL = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uHorizonGlow;
uniform vec3 uSunColor;
uniform vec3 uStormSky;
uniform float uStorm;
uniform float uFlash;
vec3 skyColor(vec3 dir) {
  float up = clamp(dir.y, -0.2, 1.0);
  vec3 sunFlat = normalize(vec3(uSunDir.x, 0.0, uSunDir.z));
  vec3 dirFlat = normalize(vec3(dir.x, 0.0001, dir.z));
  float facing = dot(dirFlat, sunFlat) * 0.5 + 0.5;
  vec3 col = mix(uSkyMid, uSkyTop, smoothstep(0.02, 0.55, up));
  float band = exp(-max(up, 0.0) * 14.0);
  col = mix(col, uHorizonGlow * 1.12, clamp(band * (0.5 + 0.7 * pow(facing, 2.5)), 0.0, 0.95));
  float sun = max(dot(normalize(dir), uSunDir), 0.0);
  col += uSunColor * (pow(sun, 900.0) * 6.0 + pow(sun, 14.0) * 0.5);
  col = mix(col, uStormSky * (1.0 + band * 0.6), uStorm * 0.85);
  col += vec3(0.75, 0.85, 1.0) * uFlash;
  return col;
}
`;

export function createSkyUniforms() {
  return {
    uSunDir: { value: new THREE.Vector3(-0.86, 0.17, -0.42).normalize() },
    uSkyTop: { value: new THREE.Color(PALETTE.skyTop) },
    uSkyMid: { value: new THREE.Color(PALETTE.skyMid) },
    uHorizonGlow: { value: new THREE.Color(PALETTE.horizonGlow) },
    uSunColor: { value: new THREE.Color(PALETTE.sun) },
    uStormSky: { value: new THREE.Color(PALETTE.stormSky) },
    uStorm: { value: 0 },
    uFlash: { value: 0 },
  };
}

const WAVE_GLSL = WAVE_DATA.map((w) => `vec4(${w.dx.toFixed(4)}, ${w.dz.toFixed(4)}, ${w.k.toFixed(6)}, ${w.omega.toFixed(6)})`).join(',\n  ');
const AMP_GLSL = WAVE_DATA.map((w) => `vec2(${w.amp.toFixed(3)}, ${w.q.toFixed(3)})`).join(',\n  ');

const OCEAN_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSwell;
uniform vec2 uCenter;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vCrest;
const vec4 WAVES[4] = vec4[4](
  ${WAVE_GLSL}
);
const vec2 AMPS[4] = vec2[4](
  ${AMP_GLSL}
);
void main() {
  vec2 p = position.xz + uCenter;
  vec3 offset = vec3(0.0);
  vec3 tangentX = vec3(1.0, 0.0, 0.0);
  vec3 tangentZ = vec3(0.0, 0.0, 1.0);
  float distFade = 1.0 - smoothstep(900.0, 2600.0, length(position.xz));
  for (int i = 0; i < 4; i++) {
    vec2 d = WAVES[i].xy;
    float k = WAVES[i].z;
    float a = AMPS[i].x * uSwell * distFade;
    float q = AMPS[i].y;
    float phase = k * dot(d, p) - WAVES[i].w * uTime;
    float s = sin(phase);
    float c = cos(phase);
    offset.y += a * s;
    offset.xz -= d * (q * a * c);
    tangentX += vec3(-q * d.x * d.x * k * a * s, d.x * k * a * c, -q * d.x * d.y * k * a * s);
    tangentZ += vec3(-q * d.x * d.y * k * a * s, d.y * k * a * c, -q * d.y * d.y * k * a * s);
  }
  vec3 world = vec3(p.x, 0.0, p.y) + offset;
  vWorld = world;
  vNormalW = normalize(cross(tangentZ, tangentX));
  vCrest = offset.y / max(0.6, 2.2 * uSwell);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const OCEAN_FRAGMENT = /* glsl */ `
${SKY_GLSL}
uniform float uTime;
uniform vec3 uCam;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uShallow;
uniform vec3 uFoam;
uniform vec3 uInk;
uniform vec3 uIslands[${MAX_ISLANDS}];
uniform int uIslandCount;
uniform vec2 uRoses[2];
uniform vec3 uPools[2];
uniform float uChart;
varying vec3 vWorld;
varying vec3 vNormalW;
varying float vCrest;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float inkLine(float v, float widthPx) {
  float d = abs(fract(v - 0.5) - 0.5);
  float w = fwidth(v) * widthPx;
  return 1.0 - smoothstep(w * 0.5, w * 1.5, d);
}

void main() {
  vec3 toCam = uCam - vWorld;
  float dist = length(toCam);
  vec3 view = toCam / dist;
  vec2 p = vWorld.xz;

  vec2 r1 = vec2(noise(p * 0.11 + uTime * 0.35), noise(p * 0.11 - uTime * 0.31 + 17.0)) - 0.5;
  vec2 r2 = vec2(noise(p * 0.37 - uTime * 0.6 + 4.0), noise(p * 0.37 + uTime * 0.55 + 9.0)) - 0.5;
  float detailFade = 1.0 - smoothstep(150.0, 900.0, dist);
  vec3 n = normalize(vNormalW + vec3(r1.x * 0.35 + r2.x * 0.18, 0.0, r1.y * 0.35 + r2.y * 0.18) * detailFade);

  float shore = 9999.0;
  for (int i = 0; i < ${MAX_ISLANDS}; i++) {
    if (i >= uIslandCount) break;
    vec3 isl = uIslands[i];
    float wobble = (noise(p * 0.02 + isl.xy * 0.01) - 0.5) * isl.z * 0.25;
    shore = min(shore, length(p - isl.xy) - isl.z + wobble);
  }

  float fresnel = pow(1.0 - max(dot(n, view), 0.0), 4.0);
  vec3 refl = reflect(-view, n);
  refl.y = abs(refl.y);
  vec3 sky = skyColor(refl);
  float shallow = 1.0 - smoothstep(-10.0, 150.0, shore);
  float facingUp = clamp(dot(n, vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
  vec3 body = mix(uDeep, uMid, clamp(0.25 + vCrest * 0.45 + (1.0 - facingUp) * 2.5, 0.0, 1.0));
  body = mix(body, uShallow, shallow * 0.85);
  vec3 col = mix(body, sky * vec3(0.62, 0.72, 0.85), 0.04 + fresnel * 0.42);

  float spec = pow(max(dot(refl, uSunDir), 0.0), 260.0);
  float glitter = pow(max(dot(refl, uSunDir), 0.0), 40.0) * step(0.82, noise(p * 0.9 + uTime * 1.7));
  col += uSunColor * (spec * 3.6 + glitter * 1.2) * (1.0 - uStorm * 0.8);
  col += uHorizonGlow * pow(max(dot(refl, uSunDir), 0.0), 6.0) * 0.16 * (1.0 - uStorm);

  float crestNoise = noise(p * 0.09 + uTime * 0.2) * noise(p * 0.31 - uTime * 0.4);
  float crestFoam = smoothstep(0.62, 1.0, vCrest + crestNoise * 0.45 - 0.1) * detailFade * smoothstep(0.15, 0.5, crestNoise);
  float surf = (1.0 - smoothstep(0.0, 22.0, abs(shore - 8.0 - sin(uTime * 1.3 + p.x * 0.05) * 4.0))) * step(-30.0, shore);
  surf *= 0.55 + 0.45 * noise(p * 0.15 + uTime * 0.6);
  float spiral = 0.0;
  for (int i = 0; i < 2; i++) {
    vec3 pool = uPools[i];
    if (pool.z <= 0.0) continue;
    vec2 d = p - pool.xy;
    float r = length(d);
    float a = atan(d.y, d.x);
    float arms = sin(a * 3.0 + r * 0.06 - uTime * 2.2);
    spiral = max(spiral, smoothstep(0.6, 1.0, arms) * (1.0 - smoothstep(pool.z * 0.2, pool.z * 1.6, r)));
    col = mix(col, uDeep * 0.5, (1.0 - smoothstep(0.0, pool.z * 0.35, r)) * 0.8);
  }
  col = mix(col, uFoam, clamp(crestFoam * 0.32 + surf * 0.8 + spiral * 0.6, 0.0, 0.92));

  float inkFade = uChart * (1.0 - smoothstep(350.0, 1500.0, dist));
  float grid = max(inkLine(p.x / ${GRID.toFixed(1)}, 1.6), inkLine(p.y / ${GRID.toFixed(1)}, 1.6));
  float rhumb = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = p - uRoses[i];
    float r = length(d);
    float a = atan(d.y, d.x) / 6.2831853 * 16.0;
    rhumb = max(rhumb, inkLine(a, 1.2) * (1.0 - smoothstep(200.0, 1100.0, r)) * smoothstep(30.0, 60.0, r));
    rhumb = max(rhumb, inkLine(r / 140.0, 1.4) * (1.0 - smoothstep(120.0, 300.0, r)));
  }
  float contours = inkLine(max(shore, 0.0) / 46.0, 1.3) * (1.0 - smoothstep(60.0, 190.0, shore)) * step(4.0, shore);
  float ink = clamp(grid * 0.5 + rhumb * 0.4 + contours * 0.55, 0.0, 1.0) * inkFade;
  col = mix(col, uInk, ink * 0.42);

  vec3 hazeDir = normalize(vec3(-view.x, 0.0, -view.z));
  float haze = smoothstep(900.0, 3600.0, dist) * 0.9;
  col = mix(col, skyColor(hazeDir + vec3(0.0, 0.01, 0.0)), haze);
  col *= 1.0 - uStorm * 0.35;
  col += vec3(0.6, 0.7, 0.85) * uFlash * 0.4;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildSeaGeometry() {
  const geometry = new THREE.PlaneGeometry(2, 2, 360, 360);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setX(i, Math.sign(x) * Math.pow(Math.abs(x), 2.4) * SEA_EXTENT);
    pos.setZ(i, Math.sign(z) * Math.pow(Math.abs(z), 2.4) * SEA_EXTENT);
  }
  geometry.computeBoundingSphere();
  geometry.boundingSphere.radius = SEA_EXTENT * 2;
  return geometry;
}

export function createOcean(scene, islands, roses, pools, skyUniforms) {
  const islandData = [];
  for (let i = 0; i < MAX_ISLANDS; i += 1) {
    const island = islands[i];
    islandData.push(island ? new THREE.Vector3(island.x, island.z, island.r) : new THREE.Vector3(0, 0, 0));
  }
  const uniforms = {
    ...skyUniforms,
    uTime: { value: 0 },
    uSwell: { value: 1 },
    uCenter: { value: new THREE.Vector2() },
    uCam: { value: new THREE.Vector3() },
    uDeep: { value: new THREE.Color(PALETTE.seaDeep) },
    uMid: { value: new THREE.Color(PALETTE.seaMid) },
    uShallow: { value: new THREE.Color(PALETTE.seaShallow) },
    uFoam: { value: new THREE.Color(PALETTE.foam) },
    uInk: { value: new THREE.Color(PALETTE.chartInk) },
    uIslands: { value: islandData },
    uIslandCount: { value: Math.min(islands.length, MAX_ISLANDS) },
    uRoses: { value: roses.map((r) => new THREE.Vector2(r.x, r.z)) },
    uPools: { value: [0, 1].map((i) => (pools[i] ? new THREE.Vector3(pools[i].x, pools[i].z, pools[i].r) : new THREE.Vector3(0, 0, 0))) },
    uChart: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: OCEAN_VERTEX, fragmentShader: OCEAN_FRAGMENT });
  const mesh = new THREE.Mesh(buildSeaGeometry(), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  scene.add(mesh);
  return { mesh, uniforms };
}

export function updateOcean(ocean, time, camera, swell) {
  const u = ocean.uniforms;
  u.uTime.value = time;
  u.uSwell.value = swell;
  u.uCenter.value.set(Math.round(camera.position.x / 16) * 16, Math.round(camera.position.z / 16) * 16);
  u.uCam.value.copy(camera.position);
}
