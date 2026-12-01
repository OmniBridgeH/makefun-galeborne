// The frosted HUD: mini-chart, crew and hold, wind compass, guns, ship tags, tactical chart, port and end cards.
import * as THREE from 'three';
import { AMMO, AMMO_KEYS, FACTIONS, GOODS, GOOD_KEYS, PALETTE, PHYSICS, SAIL_LEVELS, UPGRADES, WORLD } from './config.js';
import { compassBearing, compassPoint, DEG } from './angles.js';
import { computeCargoSpeedPenalty, computeReloadTime, computeSpeedBreakdown, idleHands, sailHandling } from './ship.js';
import { batteryMaxRange, batteryRangeBonus } from './combat.js';
import { windFromHeading } from './wind.js';
import { chartedPercent, portMooring } from './world.js';
import { nextUpgrade, portPriceBoard, repairCost } from './economy.js';

const SEA_NAME = 'Ironwind Reach';
const GOOD_COLORS = { rum: '#c9843c', spice: '#e0603e', silk: '#a99be8', powder: '#8fa2b4' };
const STATIONS = { sails: 'Sails', guns: 'Guns', repair: 'Repair' };
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const projected = new THREE.Vector3();

function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function canvasEl(size) {
  const canvas = el('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function onButton(node, selector, handler) {
  node.addEventListener('click', (e) => {
    const b = e.target.closest(selector);
    if (!b || b.disabled) return;
    e.stopPropagation();
    handler(b);
  });
}

export function createHud(root, actions) {
  const hud = { root, actions, tags: new Map(), floaters: new Map(), toasts: [], chartOpen: false, portOpen: false, lastPortKey: '' };
  hud.fogCanvas = canvasEl(WORLD.fogCells);

  hud.mini = el('div', 'panel minimap');
  hud.miniCanvas = canvasEl(220);
  hud.miniTitle = el('div', 'panel-caption');
  hud.mini.append(hud.miniCanvas, hud.miniTitle);

  hud.crew = el('div', 'panel crew-panel', `
    <div class="panel-head"><span class="ship-name">Galeborne</span><span class="ship-class">Brigantine</span></div>
    <div class="bars">
      <div class="bar-row"><span>Hull</span><div class="bar"><i class="hull-fill"></i></div><b class="hull-num"></b></div>
      <div class="bar-row"><span>Canvas</span><div class="bar"><i class="sail-fill"></i></div><b class="sail-num"></b></div>
    </div>
    <div class="section-title">CREW <b class="crew-total"></b></div>
    <div class="stations">${Object.entries(STATIONS).map(([key, label]) => `<div class="station" data-station="${key}"><span class="st-name">${label}</span><button class="st-btn" data-d="-1">−</button><b class="st-count"></b><button class="st-btn" data-d="1">+</button><span class="st-effect"></span></div>`).join('')}</div>
    <div class="section-title">CARGO HOLD <b class="hold-total"></b></div>
    <div class="holdbar"><i class="hold-fill"></i></div>
    <div class="goods"></div>
    <div class="penalty"></div>`);
  onButton(hud.crew, '.st-btn', (b) => actions.crew(b.closest('.station').dataset.station, Number(b.dataset.d)));

  hud.compass = el('div', 'panel compass-panel');
  hud.compassCanvas = canvasEl(150);
  hud.compassInfo = el('div', 'compass-info');
  hud.compass.append(hud.compassCanvas, hud.compassInfo);

  const battery = (side, label) => `<div class="battery ${side}-battery"><span>${label}</span><div class="reload"><i></i></div><b></b></div>`;
  hud.guns = el('div', 'panel gun-panel', `${battery('port', 'PORT')}
    <div class="ammo-chips">${AMMO_KEYS.map((k) => `<button class="chip chip-${k}" data-ammo="${k}"><kbd>${AMMO[k].hotkey}</kbd>${AMMO[k].label}</button>`).join('')}</div>
    ${battery('starboard', 'STBD')}<div class="aim-line"></div>`);
  onButton(hud.guns, '.chip', (b) => actions.ammo(b.dataset.ammo));

  hud.objective = el('div', 'panel objective');
  hud.prompt = el('div', 'prompt');
  hud.toastBox = el('div', 'toasts');
  hud.tagLayer = el('div', 'tag-layer');
  hud.buttons = el('div', 'corner-buttons', '<button data-act="chart" title="Chart (M)">🗺</button><button data-act="mute" title="Sound">🔊</button>');
  onButton(hud.buttons, 'button', (b) => actions[b.dataset.act]());

  hud.chart = el('div', 'overlay chart-overlay hidden');
  hud.chartCanvas = canvasEl(1000);
  hud.chartSide = el('div', 'chart-side');
  hud.chart.append(hud.chartCanvas, hud.chartSide);

  hud.port = el('div', 'overlay port-overlay hidden');
  hud.portPanel = el('div', 'panel port-panel');
  hud.port.append(hud.portPanel);
  onButton(hud.portPanel, 'button[data-port]', (b) => actions.port(b.dataset.port, b.dataset.arg));

  hud.title = el('div', 'overlay title-overlay hidden', `
    <div class="title-card">
      <div class="title-kicker">A VOYAGE ACROSS THE ${SEA_NAME.toUpperCase()}</div>
      <h1>GALEBORNE</h1>
      <p class="title-pitch">Read the wind. Trim the canvas. Lay your broadside before they lay theirs.</p>
      <button class="set-sail">Set Sail</button>
      <div class="keys">
        <span><kbd>A</kbd><kbd>D</kbd> helm</span><span><kbd>W</kbd><kbd>S</kbd> sail</span>
        <span><kbd>Q</kbd><kbd>E</kbd> / mouse aim</span><span><kbd>Click</kbd><kbd>Space</kbd> fire</span>
        <span><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> shot</span><span><kbd>M</kbd> chart</span><span><kbd>F</kbd> port</span>
      </div>
    </div>`);
  onButton(hud.title, '.set-sail', () => actions.start());

  hud.end = el('div', 'overlay end-overlay hidden');
  onButton(hud.end, 'button[data-end]', (b) => actions.end(b.dataset.end));

  root.append(hud.tagLayer, hud.mini, hud.crew, hud.compass, hud.guns, hud.objective, hud.prompt, hud.toastBox, hud.buttons, hud.chart, hud.port, hud.title, hud.end);
  return hud;
}

export function showToast(hud, text, tone = 'info', seconds = 4) {
  const node = el('div', `toast toast-${tone}`);
  node.textContent = text;
  hud.toastBox.prepend(node);
  hud.toasts.push({ node, life: seconds });
  while (hud.toastBox.children.length > 3) hud.toastBox.lastChild.remove();
}

// Hits on one ship within a moment add up into one report: "4 HITS · −36 hull · −14 canvas".
export function showHitReadout(hud, ship, hit, incoming) {
  let f = hud.floaters.get(ship.id);
  if (!f || f.life < 1.0) {
    if (f) f.node.remove();
    f = { node: el('div', `hit-readout ${incoming ? 'incoming' : ''}`), hits: 0, hull: 0, sails: 0, crew: 0, ship, life: 0 };
    hud.tagLayer.append(f.node);
    hud.floaters.set(ship.id, f);
  }
  f.hits += 1;
  f.hull += hit.hull;
  f.sails += hit.sails;
  f.crew += hit.crew;
  f.life = 2.4;
  const parts = [`−${fmt(f.hull)} hull`];
  if (f.sails >= 4) parts.push(`−${fmt(f.sails)} canvas`);
  if (f.crew >= 1) parts.push(`−${Math.floor(f.crew)} hands`);
  f.node.innerHTML = `<b>${f.hits > 1 ? `${f.hits} HITS` : 'HIT'}</b><span>${parts.join(' · ')}</span>`;
}

function updateHitReadouts(hud, camera, dt) {
  for (const [id, f] of hud.floaters) {
    f.life -= dt;
    if (f.life <= 0) {
      f.node.remove();
      hud.floaters.delete(id);
      continue;
    }
    // On the water just under the struck hull, clear of its sails and the corner panels.
    const at = screenPoint(camera, f.ship.x, -2, f.ship.z);
    const sink = (2.4 - f.life) * 6;
    f.node.style.transform = `translate(${at.x}px, ${at.y + 14 + sink}px) translate(-50%, 0)`;
    f.node.style.opacity = String(Math.min(1, f.life / 0.5));
    f.node.classList.toggle('hidden', !at.visible);
  }
}

function screenPoint(camera, x, y, z) {
  projected.set(x, y, z).project(camera);
  return {
    x: ((projected.x + 1) / 2) * window.innerWidth,
    y: ((1 - projected.y) / 2) * window.innerHeight,
    visible: projected.z < 1 && Math.abs(projected.x) < 1.05 && Math.abs(projected.y) < 1.05,
  };
}

export function setHudVisible(hud, visible) {
  for (const node of [hud.mini, hud.crew, hud.compass, hud.guns, hud.objective, hud.buttons, hud.tagLayer, hud.toastBox, hud.prompt]) node.classList.toggle('hidden', !visible);
}

export function setTitleVisible(hud, visible) {
  hud.title.classList.toggle('hidden', !visible);
}

export function setChartOpen(hud, open) {
  hud.chartOpen = open;
  hud.chart.classList.toggle('hidden', !open);
  hud.root.classList.toggle('in-chart', open);
}

export function setPortOpen(hud, open) {
  hud.portOpen = open;
  hud.port.classList.toggle('hidden', !open);
  hud.root.classList.toggle('in-port', open);
  hud.lastPortKey = '';
}

export function showEndCard(hud, state, won) {
  const tally = (value, label) => `<div><b>${value}</b><span>${label}</span></div>`;
  hud.end.innerHTML = `
    <div class="panel end-card ${won ? 'won' : 'lost'}">
      <div class="title-kicker">${won ? 'THE VAULT IS FULL' : 'THE SEA TAKES THE GALEBORNE'}</div>
      <h2>${won ? 'Voyage Complete' : 'Sunk'}</h2>
      <div class="tallies">${tally(`${(state.stats.distance / 1000).toFixed(1)} km`, 'sailed')}${tally(`${chartedPercent(state.world)}%`, 'charted')}${tally(state.stats.sunk, 'ships sunk')}${tally(fmt(state.banked), 'doubloons banked')}</div>
      <div class="end-buttons">${won ? '<button data-end="continue">Keep Sailing</button>' : ''}<button data-end="restart">${won ? 'New Voyage' : 'Sail Again'}</button></div>
    </div>`;
  hud.end.classList.remove('hidden');
}

export function hideEndCard(hud) {
  hud.end.classList.add('hidden');
}

export function updateHud(hud, state, camera, dt) {
  const p = state.player;
  const info = computeSpeedBreakdown(p, state.wind, state.stormLevel);
  updateCrewPanel(hud, p, info);
  drawMiniChart(hud, state);
  drawCompass(hud, state, info);
  updateGunPanel(hud, state);
  updateTags(hud, state, camera);
  updateHitReadouts(hud, camera, dt);
  const wanted = '★'.repeat(Math.floor(state.notoriety)) + '☆'.repeat(Math.max(0, 3 - Math.floor(state.notoriety)));
  hud.objective.innerHTML = `<span>Vault goal <b class="amber">${fmt(WORLD.victoryBank)} g</b> · banked ${fmt(state.banked)}</span><div class="vault"><i style="width:${Math.min(100, (state.banked / WORLD.victoryBank) * 100)}%"></i></div><span>Purse <b class="amber">${fmt(p.gold)} g</b> · Wanted <b class="coral">${wanted}</b></span>`;
  hud.prompt.textContent = state.promptText ?? '';
  hud.prompt.classList.toggle('hidden', !state.promptText || hud.portOpen || hud.chartOpen);
  for (let i = hud.toasts.length - 1; i >= 0; i -= 1) {
    const t = hud.toasts[i];
    t.life -= dt;
    if (t.life < 0.6) t.node.style.opacity = String(Math.max(0, t.life / 0.6));
    if (t.life <= 0) {
      t.node.remove();
      hud.toasts.splice(i, 1);
    }
  }
  if (hud.chartOpen) drawTacticalChart(hud, state);
  if (hud.portOpen && state.port) renderPortPanel(hud, state);
}

function updateCrewPanel(hud, p, info) {
  const c = hud.crew;
  const q = (selector) => c.querySelector(selector);
  q('.hull-fill').style.width = `${(p.hull / p.hullMax) * 100}%`;
  q('.hull-fill').classList.toggle('low', p.hull / p.hullMax < 0.4);
  q('.hull-num').textContent = Math.round(p.hull);
  q('.sail-fill').style.width = `${(p.sails / p.sailsMax) * 100}%`;
  q('.sail-num').textContent = `${Math.round((p.sails / p.sailsMax) * 100)}%`;
  const idle = idleHands(p);
  q('.crew-total').textContent = `${p.crew.total} hands${idle > 0 ? ` · ${idle} idle` : ''}`;
  const effects = { sails: `helm ${Math.round(sailHandling(p) * 100)}%`, guns: `reload ${computeReloadTime(p).toFixed(1)}s`, repair: `+${(p.crew.repair * 0.07).toFixed(1)} hull/s` };
  for (const row of c.querySelectorAll('.station')) {
    row.querySelector('.st-count').textContent = p.crew[row.dataset.station];
    row.querySelector('.st-effect').textContent = effects[row.dataset.station];
  }
  const cargo = info.cargo;
  q('.hold-total').textContent = `${cargo.tons.toFixed(0)} / ${cargo.capacity} t`;
  q('.hold-fill').style.width = `${Math.min(100, cargo.fill * 100)}%`;
  q('.hold-fill').classList.toggle('heavy', cargo.penalty > 0.12);
  c.querySelector('.goods').innerHTML = GOOD_KEYS.map((k) => `<div class="good"><i style="background:${GOOD_COLORS[k]}"></i><span>${GOODS[k].label}</span><b>${p.cargo[k]}</b></div>`).join('');
  q('.penalty').textContent = `Cargo drag −${Math.round(cargo.penalty * 100)}% top speed`;
  q('.penalty').classList.toggle('heavy', cargo.penalty > 0.08);
}

// The fog as a soft-edged image: one pixel per chart cell, drawn scaled and blurred.
function paintFog(hud, world) {
  const g = hud.fogCanvas.getContext('2d');
  const cells = WORLD.fogCells;
  const image = g.createImageData(cells, cells);
  for (let i = 0; i < world.fog.length; i += 1) {
    image.data.set(world.fog[i] ? [34, 96, 136, 255] : [0, 0, 0, 0], i * 4);
  }
  g.putImageData(image, 0, 0);
  return hud.fogCanvas;
}

function drawFog(g, hud, world, x, y, size, blur) {
  g.save();
  g.imageSmoothingEnabled = true;
  g.filter = `blur(${blur}px)`;
  g.drawImage(paintFog(hud, world), x, y, size, size);
  g.restore();
}

// An irregular coastline: the same seeded wobble every frame, so islands read as land, not dots.
function coastPath(g, cx, cy, r, seed) {
  g.beginPath();
  for (let i = 0; i <= 36; i += 1) {
    const a = (i / 36) * Math.PI * 2;
    const k = 1 + 0.16 * Math.sin(a * 3 + seed) + 0.09 * Math.sin(a * 7 + seed * 2.1) + 0.05 * Math.cos(a * 11 + seed);
    const px = cx + Math.cos(a) * r * k;
    const py = cy + Math.sin(a) * r * k;
    if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
  }
  g.closePath();
}

function drawIslandShape(g, island, x, y, r, withShoals) {
  const seed = island.index * 1.7 + 0.4;
  if (withShoals) {
    g.strokeStyle = 'rgba(160,220,230,0.35)';
    g.lineWidth = 1;
    for (const ring of [1.55, 1.3]) {
      coastPath(g, x, y, r * ring, seed);
      g.stroke();
    }
    coastPath(g, x, y, r * 1.12, seed);
    g.fillStyle = 'rgba(70,170,165,0.35)';
    g.fill();
  }
  coastPath(g, x, y, r, seed);
  g.fillStyle = island.port ? '#d9c897' : island.kind === 'volcano' ? '#6d6a66' : '#9aa88f';
  g.fill();
  g.strokeStyle = 'rgba(20,30,36,0.7)';
  g.lineWidth = 1.2;
  g.stroke();
}

function drawShipArrow(g, x, y, heading, size, color) {
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  g.fillStyle = color;
  g.strokeStyle = '#04121c';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(x + fx * size, y + fz * size);
  g.lineTo(x - fx * size * 0.7 + fz * size * 0.6, y - fz * size * 0.7 - fx * size * 0.6);
  g.lineTo(x - fx * size * 0.3, y - fz * size * 0.3);
  g.lineTo(x - fx * size * 0.7 - fz * size * 0.6, y - fz * size * 0.7 + fx * size * 0.6);
  g.closePath();
  g.fill();
  g.stroke();
}

function drawMiniChart(hud, state) {
  const g = hud.miniCanvas.getContext('2d');
  const size = hud.miniCanvas.width;
  const span = 1500;
  const k = size / span;
  const P = (x, z) => ({ x: size / 2 + (x - state.player.x) * k, y: size / 2 + (z - state.player.z) * k });
  const world = state.world;
  g.fillStyle = '#0d1a26';
  g.fillRect(0, 0, size, size);
  const corner = P(-WORLD.size / 2, -WORLD.size / 2);
  drawFog(g, hud, world, corner.x, corner.y, WORLD.size * k, 3);
  g.strokeStyle = 'rgba(159,216,230,0.14)';
  g.lineWidth = 1;
  for (let v = -WORLD.size / 2; v <= WORLD.size / 2; v += 300) {
    const a = P(v, v);
    g.beginPath(); g.moveTo(a.x, 0); g.lineTo(a.x, size); g.moveTo(0, a.y); g.lineTo(size, a.y); g.stroke();
  }
  for (const storm of world.storms) {
    const a = P(storm.x, storm.z);
    g.fillStyle = 'rgba(30,40,60,0.55)';
    g.beginPath(); g.arc(a.x, a.y, storm.r * k, 0, Math.PI * 2); g.fill();
  }
  for (const island of world.islands) {
    const a = P(island.x, island.z);
    drawIslandShape(g, island, a.x, a.y, Math.max(3, island.r * k * 0.85), false);
    if (island.port) {
      g.fillStyle = PALETTE.amber;
      g.beginPath(); g.arc(a.x, a.y, 3, 0, Math.PI * 2); g.fill();
    }
  }
  for (const ship of state.ships) {
    if (ship === state.player || !ship.alive || Math.hypot(ship.x - state.player.x, ship.z - state.player.z) > WORLD.sightRadius * 3) continue;
    const a = P(ship.x, ship.z);
    g.fillStyle = FACTIONS[ship.faction].color;
    g.beginPath(); g.arc(a.x, a.y, 3.5, 0, Math.PI * 2); g.fill();
  }
  if (state.track.length > 1) {
    g.strokeStyle = 'rgba(242,247,252,0.5)';
    g.setLineDash([3, 3]);
    g.beginPath();
    state.track.forEach((t, i) => { const a = P(t.x, t.z); if (i) g.lineTo(a.x, a.y); else g.moveTo(a.x, a.y); });
    g.stroke();
    g.setLineDash([]);
  }
  drawShipArrow(g, size / 2, size / 2, state.player.heading, 8, PALETTE.teal);
  g.fillStyle = PALETTE.text;
  g.font = 'bold 13px system-ui, sans-serif';
  g.fillText('N', size / 2 - 4, 14);
  hud.miniTitle.innerHTML = `<b>${SEA_NAME}</b><span>Charted ${chartedPercent(world)}%</span>`;
}

function drawCompass(hud, state, info) {
  const g = hud.compassCanvas.getContext('2d');
  const s = hud.compassCanvas.width;
  const c = s / 2;
  const R = c - 10;
  const p = state.player;
  const bow = compassBearing(p.heading) * DEG;
  const from = compassBearing(windFromHeading(state.wind)) * DEG;
  g.clearRect(0, 0, s, s);
  g.save();
  g.translate(c, c);
  g.rotate(-bow);
  g.strokeStyle = 'rgba(155,179,201,0.5)';
  g.lineWidth = 1.5;
  g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 32; i += 1) {
    const a = (i / 32) * Math.PI * 2;
    const len = i % 8 === 0 ? 10 : i % 4 === 0 ? 6 : 3;
    g.beginPath(); g.moveTo(Math.sin(a) * R, -Math.cos(a) * R); g.lineTo(Math.sin(a) * (R - len), -Math.cos(a) * (R - len)); g.stroke();
  }
  g.font = 'bold 16px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const [t, b] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
    g.save();
    g.translate(Math.sin(b * DEG) * (R - 20), -Math.cos(b * DEG) * (R - 20));
    g.rotate(bow);
    g.fillStyle = t === 'N' ? PALETTE.coral : PALETTE.text;
    g.fillText(t, 0, 0);
    g.restore();
  }
  g.fillStyle = 'rgba(242,107,91,0.24)';
  g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R - 2, from - Math.PI / 2 - 0.66, from - Math.PI / 2 + 0.66); g.closePath(); g.fill();
  g.rotate(from);
  g.strokeStyle = PALETTE.teal;
  g.fillStyle = PALETTE.teal;
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(0, -R + 8); g.lineTo(0, R - 22); g.stroke();
  g.beginPath(); g.moveTo(0, R - 8); g.lineTo(-10, R - 26); g.lineTo(10, R - 26); g.closePath(); g.fill();
  g.restore();
  g.fillStyle = PALETTE.text;
  g.beginPath(); g.moveTo(c, 12); g.lineTo(c - 7, 26); g.lineTo(c + 7, 26); g.closePath(); g.fill();
  const windward = info.point.windwardSide;
  const bonus = Math.round(batteryRangeBonus(p, windward) * 100);
  const dots = SAIL_LEVELS.slice(1).map((l, i) => `<i class="${i + 1 <= p.sailLevel ? 'on' : ''}"></i>`).join('');
  hud.compassInfo.innerHTML = `
    <div class="wind-line"><b class="teal">${Math.round(state.wind.speed)} kn</b> from the ${compassPoint(compassBearing(windFromHeading(state.wind)))}</div>
    <div class="pos-chip pos-${info.point.key}">${info.point.label}</div>
    <div class="speed"><b>${(p.speed * PHYSICS.knotsPerUnit).toFixed(1)}</b><span>knots</span></div>
    <div class="sail-line">${SAIL_LEVELS[p.sailLevel].label} <span class="dots">${dots}</span></div>
    <div class="heel-line">Heel <b class="amber">${Math.round(p.heelDeg)}°</b> · ${windward === 'starboard' ? 'stbd' : 'port'} guns <b class="amber">+${bonus}%</b></div>`;
}

function updateGunPanel(hud, state) {
  const p = state.player;
  for (const chip of hud.guns.querySelectorAll('.chip')) chip.classList.toggle('active', chip.dataset.ammo === p.ammo);
  const reload = computeReloadTime(p);
  for (const side of ['port', 'starboard']) {
    const box = hud.guns.querySelector(`.${side}-battery`);
    const ready = p.reload[side] <= 0;
    box.querySelector('i').style.width = `${(1 - p.reload[side] / reload) * 100}%`;
    box.querySelector('b').textContent = ready ? 'READY' : `${p.reload[side].toFixed(1)}s`;
    box.classList.toggle('ready', ready);
    box.classList.toggle('aimed', state.aim?.side === side);
  }
  const aim = state.aim;
  const line = hud.guns.querySelector('.aim-line');
  if (!aim) {
    line.textContent = '';
    return;
  }
  const bonus = Math.round(batteryRangeBonus(p, aim.side) * 100);
  line.innerHTML = `${aim.side === 'starboard' ? 'Starboard' : 'Port'} · ${p.guns} guns · <b>${Math.round(aim.distance)}</b> / ${Math.round(batteryMaxRange(p, aim.side))} m · heel <b class="${bonus >= 0 ? 'amber' : 'coral'}">${bonus >= 0 ? '+' : '−'}${Math.abs(bonus)}%</b> · powder ${p.cargo.powder}`;
}

function updateTags(hud, state, camera) {
  const seen = new Set();
  for (const ship of state.ships) {
    if (ship === state.player || !ship.alive) continue;
    const d = Math.hypot(ship.x - state.player.x, ship.z - state.player.z);
    if (d > 1500) continue;
    const at = screenPoint(camera, ship.x, ship.cls.length * 1.45 + 6, ship.z);
    if (!at.visible) continue;
    seen.add(ship.id);
    let tag = hud.tags.get(ship.id);
    if (!tag) {
      tag = el('div', 'ship-tag', '<div class="tag-name"><i></i><span></span><em></em></div><div class="tag-bars"><b class="tb-hull"></b><b class="tb-sail"></b></div>');
      hud.tagLayer.append(tag);
      hud.tags.set(ship.id, tag);
    }
    tag.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -100%)`;
    tag.querySelector('i').style.background = FACTIONS[ship.faction].color;
    tag.querySelector('span').textContent = ship.name;
    tag.querySelector('em').textContent = `${Math.round(d)} m`;
    tag.querySelector('.tb-hull').style.width = `${(ship.hull / ship.hullMax) * 100}%`;
    tag.querySelector('.tb-sail').style.width = `${(ship.sails / ship.sailsMax) * 100}%`;
    tag.classList.toggle('hostile', ship.faction !== 'merchant' || ship.alarm > 0);
  }
  for (const [id, tag] of hud.tags) {
    if (seen.has(id)) continue;
    tag.remove();
    hud.tags.delete(id);
  }
}

function drawCompassRose(g, x, y, r) {
  g.save();
  g.translate(x, y);
  g.strokeStyle = 'rgba(200,230,240,0.55)';
  g.fillStyle = 'rgba(200,230,240,0.18)';
  g.lineWidth = 1;
  g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
  g.beginPath(); g.arc(0, 0, r * 0.72, 0, Math.PI * 2); g.stroke();
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    const len = i % 2 ? r * 0.6 : r * 1.05;
    g.beginPath();
    g.moveTo(Math.sin(a) * len, -Math.cos(a) * len);
    g.lineTo(Math.sin(a + 0.35) * r * 0.16, -Math.cos(a + 0.35) * r * 0.16);
    g.lineTo(Math.sin(a - 0.35) * r * 0.16, -Math.cos(a - 0.35) * r * 0.16);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.fillStyle = PALETTE.coral;
  g.font = 'bold 13px system-ui, sans-serif';
  g.textAlign = 'center';
  g.fillText('N', 0, -r - 6);
  g.restore();
}

function drawChartFrame(g, W, H, margin) {
  g.strokeStyle = 'rgba(200,230,240,0.6)';
  g.lineWidth = 1.5;
  g.strokeRect(margin, margin, W - margin * 2, H - margin * 2);
  g.strokeRect(margin - 6, margin - 6, W - margin * 2 + 12, H - margin * 2 + 12);
  g.fillStyle = 'rgba(200,230,240,0.7)';
  g.font = '11px system-ui, sans-serif';
  g.textAlign = 'center';
  const steps = 12;
  for (let i = 0; i <= steps; i += 1) {
    const t = margin + ((W - margin * 2) * i) / steps;
    const len = i % 3 === 0 ? 8 : 4;
    g.fillRect(t, margin - 6, 1, len);
    g.fillRect(t, H - margin + 6 - len, 1, len);
    g.fillRect(margin - 6, t, len, 1);
    g.fillRect(W - margin + 6 - len, t, len, 1);
    if (i % 3 === 0 && i > 0 && i < steps) {
      g.fillText(`${14 + i}°W`, t, margin - 10);
      g.fillText(`${32 - i}°N`, margin - 22, t + 4);
    }
  }
}

function drawTacticalChart(hud, state) {
  const g = hud.chartCanvas.getContext('2d');
  const W = hud.chartCanvas.width;
  const margin = 40;
  const scale = (W - margin * 2) / WORLD.size;
  const P = (x, z) => ({ x: W / 2 + x * scale, y: W / 2 + z * scale });
  const world = state.world;
  const half = WORLD.size / 2;
  g.clearRect(0, 0, W, W);
  g.fillStyle = 'rgba(54,66,78,0.88)';
  g.fillRect(margin, margin, W - margin * 2, W - margin * 2);
  drawFog(g, hud, world, margin, margin, W - margin * 2, 6);
  g.strokeStyle = 'rgba(159,216,230,0.16)';
  g.lineWidth = 1;
  for (let v = -half + 300; v < half; v += 300) {
    const a = P(v, v);
    g.beginPath(); g.moveTo(a.x, margin); g.lineTo(a.x, W - margin); g.moveTo(margin, a.y); g.lineTo(W - margin, a.y); g.stroke();
  }
  const wx = Math.sin(state.wind.toward);
  const wz = Math.cos(state.wind.toward);
  g.strokeStyle = 'rgba(76,224,210,0.38)';
  g.fillStyle = 'rgba(76,224,210,0.45)';
  g.lineWidth = 1.5;
  for (let i = -5; i <= 5; i += 1) {
    for (let j = -5; j <= 5; j += 2) {
      const a = P(i * 300 + (j % 4) * 70, j * 300);
      const b = P(i * 300 + (j % 4) * 70 + wx * 160, j * 300 + wz * 160);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      g.beginPath(); g.moveTo(a.x, a.y); g.quadraticCurveTo((a.x + b.x) / 2 + 6, (a.y + b.y) / 2 - 6, b.x, b.y); g.stroke();
      g.beginPath(); g.moveTo(b.x, b.y); g.lineTo(b.x - Math.cos(ang - 0.5) * 7, b.y - Math.sin(ang - 0.5) * 7); g.lineTo(b.x - Math.cos(ang + 0.5) * 7, b.y - Math.sin(ang + 0.5) * 7); g.closePath(); g.fill();
    }
  }
  g.textAlign = 'center';
  for (const storm of world.storms) {
    const a = P(storm.x, storm.z);
    const grad = g.createRadialGradient(a.x, a.y, 0, a.x, a.y, storm.r * scale);
    grad.addColorStop(0, 'rgba(16,22,36,0.85)');
    grad.addColorStop(1, 'rgba(16,22,36,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(a.x, a.y, storm.r * scale, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(190,210,240,0.6)';
    g.setLineDash([5, 5]);
    g.beginPath(); g.arc(a.x, a.y, storm.r * scale * 0.85, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#d6e4f5';
    g.font = 'bold 14px system-ui, sans-serif';
    g.fillText('⚡ THUNDERHEAD', a.x, a.y + 5);
  }
  for (const pool of world.whirlpools) {
    const a = P(pool.x, pool.z);
    g.strokeStyle = 'rgba(242,107,91,0.85)';
    g.lineWidth = 2;
    for (let k = 0; k < 3; k += 1) { g.beginPath(); g.arc(a.x, a.y, pool.r * scale * (0.4 + k * 0.3), k, k + 4.2); g.stroke(); }
    g.fillStyle = PALETTE.coral;
    g.font = 'bold 13px system-ui, sans-serif';
    g.fillText('Maelstrom Reef', a.x, a.y + pool.r * scale + 16);
  }
  if (state.track.length > 1) {
    g.strokeStyle = 'rgba(242,247,252,0.8)';
    g.setLineDash([7, 6]);
    g.lineWidth = 2;
    g.beginPath();
    state.track.forEach((t, i) => { const a = P(t.x, t.z); if (i) g.lineTo(a.x, a.y); else g.moveTo(a.x, a.y); });
    g.stroke();
    g.setLineDash([]);
  }
  for (const island of world.islands) {
    const a = P(island.x, island.z);
    const r = island.r * scale * 0.85;
    drawIslandShape(g, island, a.x, a.y, r, true);
    g.fillStyle = island.port ? PALETTE.amber : PALETTE.text;
    g.font = `${island.port ? 'bold 16px' : '14px'} system-ui, sans-serif`;
    g.fillText(island.name, a.x, a.y - r * 1.6 - 6);
    if (island.port) {
      g.fillStyle = PALETTE.textDim;
      g.font = '12px system-ui, sans-serif';
      g.fillText(`cheap ${island.port.cheap.map((k) => GOODS[k].label).join(', ')} · buys ${island.port.dear.map((k) => GOODS[k].label).join(', ')}`, a.x, a.y + r * 1.6 + 16);
      g.fillStyle = PALETTE.amber;
      g.beginPath(); g.arc(a.x, a.y, 5, 0, Math.PI * 2); g.fill();
    }
  }
  for (const ship of state.ships) {
    if (ship === state.player || !ship.alive) continue;
    const bounty = ship === world.bounty;
    if (!bounty && Math.hypot(ship.x - state.player.x, ship.z - state.player.z) > WORLD.sightRadius * 2.4) continue;
    const a = P(ship.x, ship.z);
    drawShipArrow(g, a.x, a.y, ship.heading, 8, FACTIONS[ship.faction].color);
    if (!bounty) continue;
    g.strokeStyle = PALETTE.coral;
    g.lineWidth = 2;
    g.beginPath(); g.arc(a.x, a.y, 15, 0, Math.PI * 2); g.stroke();
    g.fillStyle = PALETTE.coral;
    g.font = 'bold 14px system-ui, sans-serif';
    g.fillText(`BOUNTY · ${ship.name}`, a.x, a.y + 32);
  }
  const me = P(state.player.x, state.player.z);
  drawShipArrow(g, me.x, me.y, state.player.heading, 12, PALETTE.teal);
  g.fillStyle = PALETTE.teal;
  g.font = 'bold 15px system-ui, sans-serif';
  g.textAlign = 'right';
  g.fillText('GALEBORNE', me.x - 14, me.y + 24);
  g.textAlign = 'center';
  drawChartFrame(g, W, W, margin);
  drawCompassRose(g, W - margin - 70, margin + 74, 46);
  drawCompassRose(g, margin + 64, W - margin - 66, 34);
  g.fillStyle = PALETTE.text;
  g.font = 'italic bold 20px Georgia, serif';
  g.textAlign = 'left';
  g.fillText(`The ${SEA_NAME}`, margin + 16, margin + 30);
  const ports = world.ports.map((port) => {
    const prices = portPriceBoard(port, state.clock).filter((r) => r.good !== 'powder').map((r) => `<em>${r.label} ${r.sell}</em>`).join('');
    return `<div class="cs-port"><b>${port.name}</b><span>${port.port.motto}</span><div class="cs-prices">${prices}</div></div>`;
  }).join('');
  const row = (label, value, tone) => `<div class="cs-row"><span>${label}</span><b class="${tone}">${value}</b></div>`;
  hud.chartSide.innerHTML = `<div class="cs-title">TACTICAL CHART</div>
    <div class="cs-big"><b>${chartedPercent(world)}%</b><span>of the Reach charted</span></div>
    ${row('Wind', `${Math.round(state.wind.speed)} kn from the ${compassPoint(compassBearing(windFromHeading(state.wind)))}`, 'teal')}
    ${row('Wanted', `${state.notoriety.toFixed(1)} / 3`, 'coral')}
    ${row('Vault', `${fmt(state.banked)} / ${fmt(WORLD.victoryBank)} g`, 'amber')}
    <div class="cs-sub">PORT PRICES (they pay)</div>${ports}<div class="cs-key"><kbd>M</kbd> close chart</div>`;
}

function renderPortPanel(hud, state) {
  const p = state.player;
  const port = state.port;
  const cargo = computeCargoSpeedPenalty(p);
  const key = JSON.stringify([port.name, Math.round(p.gold), p.cargo, p.crew.total, Math.round(p.hull), Math.round(p.sails), p.guns, p.holdCapacity, p.weatherly, state.banked]);
  if (key === hud.lastPortKey) return;
  hud.lastPortKey = key;
  const rows = portPriceBoard(port, state.clock).map((r) => {
    const tag = port.port.cheap.includes(r.good) ? '<em class="teal">cheap</em>' : port.port.dear.includes(r.good) ? '<em class="amber">pays well</em>' : '';
    return `<tr><td><i style="background:${GOOD_COLORS[r.good]}"></i>${r.label} ${tag}</td><td class="num">${p.cargo[r.good]}</td><td><button data-port="buy" data-arg="${r.good}">Buy ${r.buy}</button></td><td><button data-port="sell" data-arg="${r.good}">Sell ${r.sell}</button></td></tr>`;
  }).join('');
  const upgrades = Object.keys(UPGRADES).map((kind) => {
    const step = nextUpgrade(p, kind);
    if (!step) return `<div class="upgrade done"><b>${UPGRADES[kind].label}</b><span>fully fitted</span></div>`;
    const what = kind === 'guns' ? `${step.from} → ${step.to} guns a side` : kind === 'hold' ? `${step.from} → ${step.to} t hold` : 'point 8° higher';
    return `<div class="upgrade"><b>${UPGRADES[kind].label}</b><span>${what}</span><button data-port="upgrade" data-arg="${kind}" ${p.gold < step.cost ? 'disabled' : ''}>${step.cost} g</button></div>`;
  }).join('');
  const fix = repairCost(p);
  hud.portPanel.innerHTML = `
    <div class="port-head"><div><div class="title-kicker">MOORED AT</div><h2>${port.name}</h2><span class="dim">${port.port.motto}</span></div><div class="purse"><span>Purse</span><b class="amber">${fmt(p.gold)} g</b></div></div>
    <div class="port-cols">
      <div class="port-col">
        <div class="section-title">MARKET <b>${cargo.tons.toFixed(0)} / ${cargo.capacity} t · drag −${Math.round(cargo.penalty * 100)}%</b></div>
        <table class="market">${rows}</table>
        <div class="section-title">CREW <b>${p.crew.total} hands</b></div>
        <div class="port-actions"><button data-port="hire">Hire a hand · ${port.port.hireCost} g</button><button data-port="repair" ${fix <= 0 ? 'disabled' : ''}>${fix > 0 ? `Repair hull & canvas · ${fix} g` : 'Hull & canvas sound'}</button></div>
      </div>
      <div class="port-col">
        <div class="section-title">SHIPWRIGHT</div>${upgrades}
        <div class="section-title">VAULT</div>
        <div class="vault big"><i style="width:${Math.min(100, (state.banked / WORLD.victoryBank) * 100)}%"></i></div>
        <div class="vault-line">Banked <b class="amber">${fmt(state.banked)}</b> / ${fmt(WORLD.victoryBank)} g · safe if you sink</div>
        <div class="port-actions"><button data-port="bank" class="primary">Bank ${fmt(Math.max(0, p.gold - 100))} g (keep 100)</button></div>
      </div>
    </div>
    <div class="cs-key"><kbd>F</kbd> cast off</div>`;
}

export function mooringPrompt(state) {
  for (const port of state.world.ports) {
    const m = portMooring(port);
    const d = Math.hypot(state.player.x - m.x, state.player.z - m.z);
    if (d < 70) return `Press F to moor at ${port.name}`;
    if (d < 260) return `${port.name} · ${Math.round(d)} m to the mooring ring`;
  }
  return '';
}
