// The four procedural ships (Brigantine, Sloop, Galleon, Frigate): hulls, rigging, sails, gun ports and live posing.
import * as THREE from 'three';
import { angleBetween, clamp, damp } from '../angles.js';
import { sampleOceanSlope, sampleOceanWaveHeight } from './ocean.js';

const MAX_PORTS_PER_SIDE = 7;
const SAIL_TEXTURE_SIZE = 256;
const SAIL_OPEN = [0, 0.62, 1];

const HULLS = {
  brigantine: { freeboard: 4.2, draught: 4.2, sheer: 2.2, stern: 0.62, bow: 0.9, castle: 0 },
  sloop: { freeboard: 3.0, draught: 3.4, sheer: 1.6, stern: 0.5, bow: 1.15, castle: 0 },
  galleon: { freeboard: 5.2, draught: 5.6, sheer: 3.2, stern: 0.82, bow: 0.7, castle: 1 },
  frigate: { freeboard: 6.2, draught: 5.2, sheer: 2.0, stern: 0.7, bow: 0.95, castle: 0.35 },
};

const RIGS = {
  brigantine: { masts: [{ at: 0.2, height: 1.12, square: [0.82, 0.64], nest: true }, { at: -0.14, height: 1.2, gaff: 1, nest: true }], jib: 1, bowsprit: 0.32 },
  sloop: { masts: [{ at: 0.1, height: 1.5, lateen: 1, rake: -0.14 }], jib: 0.9, bowsprit: 0.38 },
  galleon: { masts: [{ at: 0.22, height: 0.95, square: [0.95, 0.74] }, { at: -0.06, height: 1.05, square: [1.05, 0.8], nest: true }], jib: 0.6, bowsprit: 0.25, mizzenLateen: -0.36 },
  frigate: { masts: [{ at: 0.27, height: 0.95, square: [1.0, 0.84, 0.62], nest: true }, { at: 0.0, height: 1.08, square: [1.1, 0.92, 0.68], nest: true }, { at: -0.27, height: 0.86, square: [0.86, 0.7, 0.5] }], jib: 1.1, bowsprit: 0.42, spanker: 1 },
};

const FLAGS = { brigantine: ['#11283f', '#4CE0D2'], sloop: ['#140b0b', '#c4262a'], galleon: ['#e8dcc0', '#b8642c'], frigate: ['#e6eef5', '#7fb6e6'] };

function hullHalfWidth(t, beam, shape) {
  const bowTaper = Math.pow(Math.max(0, 1 - t), shape.bow * 0.55);
  const sternTaper = shape.stern + (1 - shape.stern) * Math.sin(Math.min(1, t * 1.8) * Math.PI * 0.5);
  return (beam / 2) * Math.min(bowTaper * 1.15, 1) * sternTaper;
}

function deckHeightAt(t, shape) {
  return shape.freeboard + shape.sheer * Math.pow(2 * t - 1, 2) + (t < 0.18 ? shape.castle * 4 * (1 - t / 0.18) : 0);
}

// The hull lofted from stern to bow, vertex-coloured: dark bottom, painted topsides, gilt rail, gun-deck bands.
function buildHullGeometry(length, beam, shape, paint, gunRows) {
  const stations = 28;
  const ring = 12;
  const positions = [];
  const colors = [];
  const indices = [];
  const hull = new THREE.Color(paint.hull);
  const trim = new THREE.Color(paint.trim);
  const bottom = new THREE.Color(paint.hull).multiplyScalar(0.45);
  const band = new THREE.Color(paint.hull).lerp(new THREE.Color(0x000000), 0.55);
  const deckY = [];
  for (let i = 0; i <= stations; i += 1) {
    const t = i / stations;
    const z = (t - 0.5) * length;
    const w = hullHalfWidth(t, beam, shape);
    const top = deckHeightAt(t, shape);
    deckY.push(top);
    const keel = -shape.draught * (1 - 0.35 * Math.pow(2 * t - 1, 6));
    for (let k = 0; k <= ring * 2; k += 1) {
      const s = k <= ring ? k / ring : (ring * 2 - k) / ring;
      const y = top + (keel - top) * Math.pow(s, 1.25);
      const x = (k <= ring ? -1 : 1) * w * Math.sqrt(Math.max(0, 1 - Math.pow(s, 2.6)));
      positions.push(x, y, z);
      const fromTop = top - y;
      let c = hull;
      if (fromTop < 0.55) c = trim;
      else if (gunRows > 0 && fromTop > 1.1 && fromTop < 2.7) c = band;
      else if (gunRows > 1 && fromTop > 3.6 && fromTop < 5.0) c = band;
      else if (fromTop > 2.9 && fromTop < 3.25) c = trim;
      else if (y < 0.3) c = bottom;
      colors.push(c.r, c.g, c.b);
    }
  }
  const perRing = ring * 2 + 1;
  for (let i = 0; i < stations; i += 1) {
    for (let k = 0; k < ring * 2; k += 1) {
      const a = i * perRing + k;
      const b = a + perRing;
      indices.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const centre = positions.length / 3;
  positions.push(0, (deckY[0] - shape.draught) / 2, -length / 2);
  colors.push(hull.r * 0.8, hull.g * 0.8, hull.b * 0.8);
  for (let k = 0; k < ring * 2; k += 1) indices.push(centre, k + 1, k);
  indices.push(centre, 0, ring * 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, deckY };
}

// A strip that follows the hull's outline: the deck (flat) or the bulwarks (walls along both sides).
function buildOutlineStrip(length, beam, shape, deckY, kind) {
  const positions = [];
  const indices = [];
  const n = deckY.length;
  for (let i = 0; i < n; i += 1) {
    const t = i / (n - 1);
    const z = (t - 0.5) * length;
    const w = hullHalfWidth(t, beam, shape);
    if (kind === 'deck') positions.push(-w * 0.96, deckY[i] - 0.5, z, w * 0.96, deckY[i] - 0.5, z);
    else for (const side of [-1, 1]) positions.push(side * w, deckY[i] - 0.2, z, side * w * 0.98, deckY[i] + 1.3, z);
  }
  const stride = kind === 'deck' ? 2 : 4;
  for (let i = 0; i < n - 1; i += 1) {
    for (let s = 0; s < stride; s += 2) {
      const a = i * stride + s;
      indices.push(a, a + 1, a + stride, a + 1, a + stride + 1, a + stride);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function createSailTexture(classKey, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = SAIL_TEXTURE_SIZE;
  canvas.height = SAIL_TEXTURE_SIZE;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const record = { canvas, texture, classKey, paint, damage: -1 };
  paintSailTexture(record, 0);
  return record;
}

// An eight-point compass star with a thin ring: the Galeborne's emblem.
function paintCompassStar(g, cx, cy, r, color) {
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 3;
  g.beginPath(); g.arc(cx, cy, r * 0.62, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(cx, cy, r * 0.7, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const len = i % 2 === 0 ? r : r * 0.55;
    const w = i % 2 === 0 ? 0.16 : 0.22;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.lineTo(cx + Math.cos(a + Math.PI / 2) * r * w * 0.5, cy + Math.sin(a + Math.PI / 2) * r * w * 0.5);
    g.lineTo(cx, cy);
    g.lineTo(cx + Math.cos(a - Math.PI / 2) * r * w * 0.5, cy + Math.sin(a - Math.PI / 2) * r * w * 0.5);
    g.closePath();
    g.globalAlpha = i % 2 === 0 ? 1 : 0.7;
    g.fill();
  }
  g.globalAlpha = 1;
}

function paintSailTexture(record, damage) {
  const step = Math.round(damage * 6) / 6;
  if (step === record.damage) return;
  record.damage = step;
  const S = SAIL_TEXTURE_SIZE;
  const g = record.canvas.getContext('2d');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#' + new THREE.Color(record.paint.sail).getHexString();
  g.fillRect(0, 0, S, S);
  const shade = g.createLinearGradient(0, 0, 0, S);
  shade.addColorStop(0, 'rgba(0,0,0,0.12)');
  shade.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  shade.addColorStop(1, 'rgba(0,0,0,0.16)');
  g.fillStyle = shade;
  g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(0,0,0,0.08)';
  for (let x = 0; x < S; x += 28) g.fillRect(x, 0, 2, S);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, 0, S, 6);
  g.fillRect(0, S - 6, S, 6);
  const emblem = '#' + new THREE.Color(record.paint.emblem).getHexString();
  if (record.classKey === 'brigantine') paintCompassStar(g, S / 2, S / 2, S * 0.36, emblem);
  if (record.classKey === 'frigate') {
    g.fillStyle = 'rgba(70,120,170,0.5)';
    g.fillRect(0, S * 0.42, S, S * 0.16);
  }
  if (record.classKey === 'galleon') {
    g.fillStyle = emblem;
    for (let y = 36; y < S; y += 68) g.fillRect(0, y, S, 22);
  }
  if (record.classKey === 'sloop') {
    g.fillStyle = 'rgba(0,0,0,0.32)';
    for (let i = -S; i < S; i += 60) {
      g.beginPath(); g.moveTo(i, S); g.lineTo(i + 26, S); g.lineTo(i + S + 26, 0); g.lineTo(i + S, 0); g.fill();
    }
  }
  if (step > 0) {
    g.globalCompositeOperation = 'destination-out';
    let seed = 7;
    const next = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
    for (let i = 0; i < Math.round(step * 14); i += 1) {
      const r = (6 + step * 18) * ((i % 3) + 1) / 2;
      g.beginPath();
      g.ellipse(next() * (S - 20) + 10, next() * (S - 20) + 10, r, r * 0.6, i, 0, Math.PI * 2);
      g.fill();
    }
  }
  record.texture.needsUpdate = true;
}

// A sail as a segmented sheet; square sails hang across the hull, the rest lie fore and aft.
function makeSail(width, height, material, kind) {
  const geometry = new THREE.PlaneGeometry(width, height, 8, 6);
  const pos = geometry.attributes.position;
  if (kind !== 'square') {
    for (let i = 0; i < pos.count; i += 1) {
      const v = pos.getY(i) / height + 0.5;
      let z = pos.getX(i);
      if (kind === 'jib') z *= Math.max(0.02, 1 - v * 0.98);
      if (kind === 'lateen') z *= 0.25 + 0.75 * (1 - v);
      if (kind === 'gaff') z *= 0.7 + 0.3 * (1 - v);
      pos.setXYZ(i, 0, pos.getY(i), z);
    }
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = { rest: Float32Array.from(pos.array), kind, width, height };
  return mesh;
}

function paintFlag(canvas, classKey) {
  const g = canvas.getContext('2d');
  const [ground, mark] = FLAGS[classKey];
  g.fillStyle = ground;
  g.fillRect(0, 0, 64, 40);
  g.fillStyle = mark;
  if (classKey === 'frigate') {
    g.fillRect(26, 0, 10, 40);
    g.fillRect(0, 15, 64, 10);
  } else if (classKey === 'sloop') {
    g.beginPath(); g.arc(32, 20, 11, 0, Math.PI * 2); g.fill();
  } else if (classKey === 'galleon') {
    g.fillRect(0, 12, 64, 16);
  } else {
    g.beginPath(); g.moveTo(32, 4); g.lineTo(40, 20); g.lineTo(32, 36); g.lineTo(24, 20); g.fill();
  }
}

// Stern castle with lit windows and a gilt rail, for the galleon and the frigate.
function addSternCastle(body, classKey, L, B, shape, deckY, paint) {
  const height = 4 + shape.castle * 6;
  const castle = new THREE.Mesh(new THREE.BoxGeometry(B * 0.74, height, L * 0.2), new THREE.MeshStandardMaterial({ color: paint.hull, roughness: 0.7 }));
  castle.position.set(0, deckY[0] + height / 2 - 0.5, -L * 0.4);
  body.add(castle);
  const windowMaterial = new THREE.MeshBasicMaterial({ color: 0xffc865 });
  const frameMaterial = new THREE.MeshStandardMaterial({ color: paint.trim, metalness: 0.4, roughness: 0.5 });
  for (let row = 0; row < (classKey === 'galleon' ? 2 : 1); row += 1) {
    for (let i = 0; i < 4; i += 1) {
      const x = (i - 1.5) * B * 0.16;
      const y = castle.position.y - height * 0.15 + row * 2.6;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.0, 0.15), frameMaterial);
      frame.position.set(x, y, -L * 0.5 - 0.02);
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.6), windowMaterial);
      pane.position.set(x, y, -L * 0.5 - 0.12);
      pane.rotation.y = Math.PI;
      body.add(frame, pane);
    }
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(B * 0.78, 0.6, L * 0.22), frameMaterial);
  rail.position.set(0, castle.position.y + height / 2 + 0.2, castle.position.z);
  body.add(rail);
}

// Gun ports in gilt frames with short barrels, seven slots a side, shown to match the guns fitted.
function addGunPorts(body, L, B, shape, deckY, gunRows, paint) {
  const portMaterial = new THREE.MeshBasicMaterial({ color: 0x0a0806 });
  const frameMaterial = new THREE.MeshStandardMaterial({ color: paint.trim, metalness: 0.45, roughness: 0.45 });
  const barrelMaterial = new THREE.MeshStandardMaterial({ color: 0x1c1f22, metalness: 0.7, roughness: 0.35 });
  const ports = { port: [], starboard: [] };
  for (let row = 0; row < gunRows; row += 1) {
    for (let i = 0; i < MAX_PORTS_PER_SIDE; i += 1) {
      const t = 0.22 + (i / (MAX_PORTS_PER_SIDE - 1)) * 0.56;
      const station = Math.round(t * (deckY.length - 1));
      const y = deckY[station] - 1.9 - row * 2.6;
      const depth = (deckY[station] - y) / (deckY[station] + shape.draught);
      const w = hullHalfWidth(t, B, shape) * Math.sqrt(Math.max(0, 1 - Math.pow(depth, 2.6)));
      for (const side of ['port', 'starboard']) {
        const sign = side === 'starboard' ? -1 : 1;
        const slot = new THREE.Group();
        slot.add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.7, 1.9), frameMaterial));
        const hole = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.15, 1.35), portMaterial);
        hole.position.x = sign * 0.05;
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.5, 8), barrelMaterial);
        barrel.rotation.z = Math.PI / 2;
        barrel.position.x = sign * 0.6;
        slot.add(hole, barrel);
        slot.position.set(sign * (w + 0.04), y, (t - 0.5) * L);
        body.add(slot);
        ports[side].push({ slot, index: i, row });
      }
    }
  }
  return ports;
}

// Shrouds from each masthead down to the rails, stays running forward, as thin dark lines.
function addRigging(body, mastTops, sprit, shape, L, B, deckY) {
  const points = [];
  const line = (a, b) => points.push(a.x, a.y, a.z, b.x, b.y, b.z);
  const sorted = [...mastTops].sort((a, b) => b.base.z - a.base.z);
  for (const mast of sorted) {
    const t = mast.base.z / L + 0.5;
    const w = hullHalfWidth(clamp(t, 0, 1), B, shape) * 0.98;
    const railY = deckY[Math.round(clamp(t, 0, 1) * (deckY.length - 1))] + 1.2;
    for (const side of [-1, 1]) {
      for (const dz of [-2.2, -0.8, 0.6]) {
        const foot = new THREE.Vector3(side * w, railY, mast.base.z + dz);
        line(foot, mast.top);
        line(foot, mast.mid);
      }
    }
  }
  for (let i = 1; i < sorted.length; i += 1) line(sorted[i].top, sorted[i - 1].mid);
  line(sorted[0].top, sprit);
  line(sorted[sorted.length - 1].top, new THREE.Vector3(0, deckY[0] + 1.5, -L * 0.5));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  body.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0x1a140e, transparent: true, opacity: 0.85 })));
}

export function buildShipMesh(classKey, cls) {
  const paint = cls.paint;
  const shape = HULLS[classKey];
  const rig = RIGS[classKey];
  const L = cls.length;
  const B = cls.beam;
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const gunRows = classKey === 'frigate' ? 2 : 1;
  const { geometry, deckY } = buildHullGeometry(L, B, shape, paint, gunRows);
  body.add(new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.06, emissive: 0x141c26, emissiveIntensity: 0.55, side: THREE.DoubleSide })));
  body.add(new THREE.Mesh(buildOutlineStrip(L, B, shape, deckY, 'deck'), new THREE.MeshStandardMaterial({ color: paint.deck, roughness: 0.9, side: THREE.DoubleSide })));
  const bulwarkColor = new THREE.Color(paint.hull).lerp(new THREE.Color(paint.trim), 0.18);
  body.add(new THREE.Mesh(buildOutlineStrip(L, B, shape, deckY, 'bulwark'), new THREE.MeshStandardMaterial({ color: bulwarkColor, roughness: 0.6, side: THREE.DoubleSide })));
  const deckMid = deckY[Math.floor(deckY.length / 2)];
  if (shape.castle > 0) addSternCastle(body, classKey, L, B, shape, deckY, paint);
  const gunPorts = addGunPorts(body, L, B, shape, deckY, gunRows, paint);

  const sailTexture = createSailTexture(classKey, paint);
  const sailMaterial = new THREE.MeshStandardMaterial({ map: sailTexture.texture, side: THREE.DoubleSide, roughness: 0.8, alphaTest: 0.5, emissive: 0x2a1c10, emissiveIntensity: 0.35 });
  const furlMaterial = new THREE.MeshStandardMaterial({ color: paint.sail, roughness: 0.9 });
  const woodMaterial = new THREE.MeshStandardMaterial({ color: 0x3b2a1d, roughness: 0.85 });
  const squares = [];
  const foreAft = [];
  const mastTops = [];
  const scale = L / 30;
  for (const mast of rig.masts) {
    const height = mast.height * L * 1.05;
    const mz = mast.at * L;
    const rake = mast.rake ?? 0;
    const mastGroup = new THREE.Group();
    mastGroup.position.set(0, deckMid - 0.5, mz);
    mastGroup.rotation.x = rake;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35 * scale, 0.6 * scale, height, 8), woodMaterial);
    pole.position.y = height / 2;
    mastGroup.add(pole);
    const at = (y) => new THREE.Vector3(0, deckMid - 0.5 + y * Math.cos(rake), mz + y * Math.sin(rake));
    mastTops.push({ group: mastGroup, height, base: at(0), top: at(height * 0.96), mid: at(height * 0.62) });
    if (mast.nest) {
      const nest = new THREE.Mesh(new THREE.CylinderGeometry(1.5 * scale, 1.2 * scale, 1.1 * scale, 10, 1, true), woodMaterial);
      nest.material = new THREE.MeshStandardMaterial({ color: 0x4a3524, roughness: 0.85, side: THREE.DoubleSide });
      nest.position.y = height * 0.74;
      const floor = new THREE.Mesh(new THREE.CylinderGeometry(1.5 * scale, 1.5 * scale, 0.25, 10), woodMaterial);
      floor.position.y = height * 0.74 - 0.5 * scale;
      mastGroup.add(nest, floor);
    }
    if (mast.square) {
      let top = height * 0.97;
      mast.square.forEach((size, tier) => {
        const sailH = height * (tier === 0 ? 0.34 : 0.27) * (1 - tier * 0.06);
        const sailW = B * 1.85 * size;
        const yard = new THREE.Group();
        yard.position.y = top;
        const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * scale, 0.22 * scale, sailW * 1.08, 6), woodMaterial);
        spar.rotation.z = Math.PI / 2;
        const furl = new THREE.Mesh(new THREE.CylinderGeometry(0.7 * scale, 0.7 * scale, sailW * 0.96, 8), furlMaterial);
        furl.rotation.z = Math.PI / 2;
        furl.position.set(0, -0.4 * scale, 0.35);
        const sail = makeSail(sailW, sailH, sailMaterial, 'square');
        sail.position.set(0, -sailH / 2, 0.6);
        yard.add(spar, furl, sail);
        mastGroup.add(yard);
        squares.push({ yard, sail, furl, tier });
        top -= sailH * 1.02;
      });
    }
    if (mast.gaff || mast.lateen) {
      const kind = mast.lateen ? 'lateen' : 'gaff';
      const sailH = height * (mast.lateen ? 0.86 : 0.62);
      const sailW = L * (mast.lateen ? 0.58 : 0.42);
      const boom = new THREE.Group();
      boom.position.y = height * (mast.lateen ? 0.08 : 0.24);
      const sail = makeSail(sailW, sailH, sailMaterial, kind);
      sail.position.set(0, sailH / 2, -sailW / 2 + 0.4);
      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.2 * scale, 0.2 * scale, sailW, 6), woodMaterial);
      spar.rotation.x = Math.PI / 2;
      spar.position.z = -sailW / 2;
      const furl = new THREE.Mesh(new THREE.CylinderGeometry(0.6 * scale, 0.6 * scale, sailW * 0.9, 8), furlMaterial);
      furl.rotation.x = Math.PI / 2;
      furl.position.set(0, 0.6 * scale, -sailW / 2);
      boom.add(sail, spar, furl);
      mastGroup.add(boom);
      foreAft.push({ boom, sail, furl, kind });
    }
    body.add(mastGroup);
  }

  const spritLength = rig.bowsprit * L;
  const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * scale, 0.45 * scale, spritLength, 6), woodMaterial);
  sprit.rotation.x = Math.PI / 2 - 0.32;
  sprit.position.set(0, deckY[deckY.length - 1] + 0.8, L * 0.5 + spritLength * 0.42);
  body.add(sprit);
  const spritTip = new THREE.Vector3(0, sprit.position.y + Math.sin(0.32) * spritLength * 0.5, sprit.position.z + Math.cos(0.32) * spritLength * 0.5);
  const foremast = rig.masts.reduce((a, b) => (b.at > a.at ? b : a));
  const jibH = foremast.height * L * 0.72 * rig.jib;
  const jibW = spritLength + (0.5 - foremast.at) * L;
  const jibPivot = new THREE.Group();
  jibPivot.position.set(0, deckY[deckY.length - 1] + 1.8, foremast.at * L);
  const jib = makeSail(jibW, jibH, sailMaterial, 'jib');
  jib.position.set(0, jibH / 2, jibW / 2);
  jibPivot.add(jib);
  body.add(jibPivot);
  foreAft.push({ boom: jibPivot, sail: jib, kind: 'jib' });

  if (rig.spanker || rig.mizzenLateen) {
    const pivot = new THREE.Group();
    pivot.position.set(0, deckMid + (rig.spanker ? 3 : 4 + shape.castle * 6), (rig.mizzenLateen ?? -0.27) * L);
    const h = L * 0.5;
    const w = L * 0.26;
    if (rig.mizzenLateen) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * scale, 0.45 * scale, h * 1.1, 6), woodMaterial);
      pole.position.y = h * 0.55;
      pivot.add(pole);
    }
    const sail = makeSail(w, h, sailMaterial, rig.spanker ? 'gaff' : 'lateen');
    sail.position.set(0, h / 2, -w / 2);
    pivot.add(sail);
    body.add(pivot);
    foreAft.push({ boom: pivot, sail, kind: 'gaff' });
  }
  addRigging(body, mastTops, spritTip, shape, L, B, deckY);

  const tallest = mastTops.reduce((a, b) => (b.height > a.height ? b : a));
  const flagCanvas = document.createElement('canvas');
  flagCanvas.width = 64;
  flagCanvas.height = 40;
  paintFlag(flagCanvas, classKey);
  const flagTexture = new THREE.CanvasTexture(flagCanvas);
  flagTexture.colorSpace = THREE.SRGBColorSpace;
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(6 * scale, 3.8 * scale, 6, 1), new THREE.MeshBasicMaterial({ map: flagTexture, side: THREE.DoubleSide }));
  flag.position.set(0, tallest.height + 1.6 * scale, -3 * scale);
  flag.rotation.y = Math.PI / 2;
  flag.userData.rest = Float32Array.from(flag.geometry.attributes.position.array);
  tallest.group.add(flag);

  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.8, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffcf7a }));
  lantern.position.set(0, deckY[0] + 2.4 + shape.castle * 6, -L * 0.5 - 0.4);
  body.add(lantern);

  group.userData = {
    classKey, body, squares, foreAft, flag, gunPorts, sailTexture,
    recoil: 0, shownGuns: -1, length: L, beam: B,
    smokeAnchor: new THREE.Vector3(0, deckY[0] + 1, -L * 0.42),
  };
  return group;
}

function showGunPorts(data, guns, rows) {
  if (data.shownGuns === guns) return;
  data.shownGuns = guns;
  const first = Math.floor((MAX_PORTS_PER_SIDE - guns) / 2);
  for (const side of ['port', 'starboard']) {
    for (const p of data.gunPorts[side]) p.slot.visible = p.row < rows && p.index >= first && p.index < first + guns;
  }
}

export function kickShipMesh(mesh, side) {
  mesh.userData.recoil += side === 'starboard' ? -0.07 : 0.07;
}

// Poses the mesh: rides the swell, heels to leeward, braces and billows the sails, furls them at anchor.
export function updateShipMesh(mesh, ship, wind, time, swell, dt) {
  const data = mesh.userData;
  const fwdX = Math.sin(ship.heading);
  const fwdZ = Math.cos(ship.heading);
  const half = data.length * 0.35;
  const hBow = sampleOceanWaveHeight(ship.x + fwdX * half, ship.z + fwdZ * half, time, swell);
  const hStern = sampleOceanWaveHeight(ship.x - fwdX * half, ship.z - fwdZ * half, time, swell);
  const slope = sampleOceanSlope(ship.x, ship.z, time, swell);
  const across = -slope.x * Math.cos(ship.heading) + slope.z * Math.sin(ship.heading);
  const pitch = -Math.atan((hBow - hStern) / (half * 2)) * 0.8;
  data.recoil *= Math.exp(-dt * 3.2);
  let roll = ship.heelSign * ship.heelDeg * (Math.PI / 180) + Math.atan(across) * 0.45 + data.recoil;
  let y = ((hBow + hStern) / 2) * 0.85;
  const sink = ship.alive ? 0 : Math.min(1, ship.sinking / 7);
  y -= sink * sink * 26;
  roll += sink * 0.9 * (ship.heelSign || 1);
  mesh.position.set(ship.x, y, ship.z);
  mesh.rotation.set(pitch + sink * 0.35, ship.heading, roll, 'YXZ');
  mesh.visible = ship.sinking < 9;

  showGunPorts(data, ship.guns, ship.classKey === 'frigate' ? 2 : 1);
  paintSailTexture(data.sailTexture, 1 - clamp(ship.sails / ship.sailsMax, 0, 1));

  // Canvas rises and falls over about 0.4 s; each sail stays pinned to its own spar while it does.
  const target = SAIL_OPEN[ship.sailLevel] ?? 1;
  data.sailOpen = data.sailOpen === undefined ? target : damp(data.sailOpen, target, 7.5, dt);
  const open = data.sailOpen;
  const drive = ship.point ? ship.point.drive : 0.5;
  const windRel = angleBetween(ship.heading, wind.toward);
  const brace = clamp(windRel * 0.45, -0.55, 0.55);
  const billow = (0.8 + drive * 2.8) * open * clamp(wind.speed / 16, 0.6, 1.4);
  const shown = open > 0.06;
  for (const s of data.squares) {
    s.yard.rotation.y = brace;
    setSailOpen(s.sail, open, -1, shown);
    s.furl.visible = open < 0.35;
    if (shown) billowSail(s.sail, billow, time, 'square');
  }
  const leeward = Math.sign(windRel) || 1;
  const swing = leeward * (0.15 + (0.95 * Math.abs(windRel)) / Math.PI) * clamp(open * 1.6, 0, 1);
  for (const f of data.foreAft) {
    f.boom.rotation.y = f.kind === 'jib' ? swing * 0.4 : swing;
    setSailOpen(f.sail, open, 1, shown);
    if (f.furl) f.furl.visible = open < 0.35;
    if (shown) billowSail(f.sail, billow * -leeward, time, f.kind);
  }
  waveFlag(data.flag, time, wind);
}

// Scales a sail to `open`, keeping its top edge on the yard (anchor -1) or its foot on the boom (anchor 1).
function setSailOpen(sail, open, anchor, shown) {
  sail.visible = shown;
  sail.scale.y = Math.max(0.02, open);
  sail.position.y = (anchor * sail.userData.height * open) / 2;
}

function billowSail(sail, amount, time, kind) {
  const { rest, width: w, height: h } = sail.userData;
  const pos = sail.geometry.attributes.position;
  const flutter = 0.12 * Math.sin(time * 7 + sail.id);
  for (let i = 0; i < pos.count; i += 1) {
    const x = rest[i * 3];
    const y = rest[i * 3 + 1];
    const z = rest[i * 3 + 2];
    const v = y / h + 0.5;
    if (kind === 'square') {
      const u = (x / w) * 2;
      pos.setXYZ(i, x, y, z + (1 - u * u) * (0.35 + 0.65 * Math.sin(v * Math.PI * 0.95 + 0.1)) * (amount + flutter));
    } else {
      const u = clamp(z / w + 0.5, 0, 1);
      pos.setXYZ(i, Math.sin(u * Math.PI) * (0.4 + 0.6 * Math.sin(v * Math.PI)) * (amount * 0.8 + flutter), y, z);
    }
  }
  pos.needsUpdate = true;
  sail.geometry.computeVertexNormals();
}

function waveFlag(flag, time, wind) {
  const rest = flag.userData.rest;
  const pos = flag.geometry.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const u = rest[i * 3] / 6 + 0.5;
    pos.setZ(i, Math.sin(time * 9 + u * 6) * u * 0.6 * clamp(wind.speed / 14, 0.5, 1.6));
  }
  pos.needsUpdate = true;
}
