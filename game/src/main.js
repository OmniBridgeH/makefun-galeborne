// Entry point: builds the voyage, runs the fixed-step simulation and render loop, and routes input, events and modes.
import * as THREE from 'three';
import { AMMO, AMMO_KEYS, NOTORIETY, PHYSICS, SAIL_LEVELS, WORLD } from './config.js';
import { clamp, compassBearing, compassPoint, headingToward, starboardVector } from './angles.js';
import { createRandom } from './random.js';
import { createWind, updateWind } from './wind.js';
import { createWorld, chartedPercent, portAt, portMooring, resolveShipCollisions, resolveShoreCollision, stormIntensityAt, updateExplorationFog, updateStorms, whirlpoolPull } from './world.js';
import { allocateCrewStations, applyShipDamage, createShip, repairShip, updateShipMotion } from './ship.js';
import { batteryBearingTo, batteryMaxRange, batteryReady, computeBroadsideArc, findBatteryTarget, fireRollingBroadside, updateFlotsam, updateProjectiles } from './combat.js';
import { createEnemyCaptain, maintainFleetPopulation, updateEnemyCaptain } from './ai.js';
import { bankGold, buyGood, buyUpgrade, checkVictory, hireCrew, repairAtPort, sellGood } from './economy.js';
import { createSoundBoard } from './audio.js';
import { buildShipMesh, kickShipMesh, updateShipMesh } from './render/shipMesh.js';
import { addMooringRings, createEffects, onHit, onMuzzle, onSplash, onSunk, setAimPreview, strikeLightning, updateEffects } from './render/effects.js';
import { animateIslands, createScene, renderStage, resizeStage, setStormLighting, shakeCamera, updateChaseCamera } from './render/scene.js';
import { createHud, hideEndCard, mooringPrompt, setChartOpen, setHudVisible, setPortOpen, setTitleVisible, showEndCard, showHitReadout, showToast, updateHud } from './hud.js';
import { directShotScene } from './shots.js';

export function createVoyage(seed) {
  const world = createWorld();
  const home = portMooring(world.ports[0]);
  const state = {
    seed, world,
    random: createRandom(seed),
    wind: createWind(createRandom(seed * 31 + 7)),
    ships: [], projectiles: [], pendingShots: [], flotsam: [], events: [], track: [],
    nextProjectileId: 1, nextFlotsamId: 1, trackClock: 0, lightningClock: 6,
    clock: 0, banked: 0, notoriety: 0, spawnClock: 4, stormLevel: 0,
    stats: { distance: 0, sunk: 0 }, sightings: new Set(),
    aim: null, port: null, promptText: '', mode: 'title', won: false,
  };
  state.emit = (type, data) => state.events.push({ type, ...data });
  state.player = createShip('brigantine', home.x, home.z + 60, Math.PI * 0.85, { name: 'Galeborne', gold: WORLD.startGold, cargo: { rum: 4, spice: 0, silk: 0, powder: 40 }, speed: 4 });
  state.ships.push(state.player);
  const bounty = createEnemyCaptain(state, 'corsair', 'sloop', -420, -260, 1.2);
  bounty.name = 'Red Kelpie';
  world.bounty = bounty;
  createEnemyCaptain(state, 'merchant', 'galleon', 420, 120, -0.6);
  createEnemyCaptain(state, 'merchant', 'galleon', -700, 800, 2.4);
  return state;
}

function sailOneShip(state, ship, helm, dt) {
  const storm = ship === state.player ? state.stormLevel : stormIntensityAt(state.world, ship.x, ship.z);
  const before = { x: ship.x, z: ship.z };
  updateShipMotion(ship, helm, state.wind, dt, storm);
  const pull = whirlpoolPull(state.world, ship.x, ship.z);
  ship.x += pull.x * dt;
  ship.z += pull.z * dt;
  if (pull.danger > 0.6 && ship.alive) applyShipDamage(ship, { hull: pull.danger * 4 * dt, sails: 0, crew: 0 }, null);
  const scrape = resolveShoreCollision(state.world, ship);
  if (scrape > 3 && ship.alive) {
    applyShipDamage(ship, { hull: scrape * 0.3, sails: 0, crew: 0 }, null);
    if (ship === state.player) state.emit('aground', {});
  }
  repairShip(ship, dt);
  if (ship === state.player) state.stats.distance += Math.hypot(ship.x - before.x, ship.z - before.z);
}

export function stepVoyage(state, controls, dt) {
  state.clock += dt;
  state.stormLevel = stormIntensityAt(state.world, state.player.x, state.player.z);
  updateWind(state.wind, dt, state.stormLevel);
  updateStorms(state.world, dt);
  for (const ship of state.ships) {
    const helm = ship === state.player ? (state.mode === 'port' ? 0 : controls.helm) : updateEnemyCaptain(state, ship);
    sailOneShip(state, ship, helm, dt);
  }
  resolveShipCollisions(state.ships);
  updateProjectiles(state, dt);
  updateFlotsam(state, dt);
  updateExplorationFog(state.world, state.player.x, state.player.z);
  maintainFleetPopulation(state, dt);
  state.ships = state.ships.filter((s) => s.alive || s.sinking < 10);
  state.trackClock -= dt;
  if (state.trackClock <= 0) {
    state.trackClock = 2;
    state.track.push({ x: state.player.x, z: state.player.z });
    if (state.track.length > 600) state.track.shift();
  }
}

function pickSeaPoint(camera, sx, sy) {
  const ray = new THREE.Raycaster();
  ray.setFromCamera(new THREE.Vector2((sx / window.innerWidth) * 2 - 1, -(sy / window.innerHeight) * 2 + 1), camera);
  const t = -ray.ray.origin.y / ray.ray.direction.y;
  return t > 0 ? ray.ray.origin.clone().addScaledVector(ray.ray.direction, t) : null;
}

// Free aim: the mouse picks the battery and the point. Locked (Q / E): the battery stays fixed, it trains on
// the nearest enemy that side, and once the mouse moves it fine-tunes range and training on that side only.
function updatePlayerAim(game) {
  const { state, input, stage } = game;
  const p = state.player;
  if (!p.alive || state.mode !== 'sail') {
    state.aim = null;
    return;
  }
  const locked = input.forcedSide;
  const point = input.mouse && (!locked || input.mouseSinceLock) ? pickSeaPoint(stage.camera, input.mouse.x, input.mouse.y) : null;
  const sb = starboardVector(p.heading);
  const side = locked ?? (point ? ((point.x - p.x) * sb.x + (point.z - p.z) * sb.z >= 0 ? 'starboard' : 'port') : input.lastSide ?? 'starboard');
  input.lastSide = side;
  let aim = point ? batteryBearingTo(p, side, point.x, point.z) : null;
  if (aim && Math.abs(aim.traverse) > Math.PI / 2) aim = null;
  if (!aim) {
    const target = findBatteryTarget(state, p, side);
    aim = target ?? { distance: input.keyDistance ?? batteryMaxRange(p, side) * 0.72, traverse: 0 };
  }
  state.aim = computeBroadsideArc(p, side, Math.min(aim.distance, batteryMaxRange(p, side)), p.ammo, 36, aim.traverse);
}

function toggleBatteryLock(game, side) {
  game.input.forcedSide = game.input.forcedSide === side ? null : side;
  game.input.mouseSinceLock = false;
}

function firePlayerBroadside(game) {
  const { state } = game;
  if (state.mode !== 'sail' || !state.aim) return;
  if (batteryReady(state.player, state.aim.side)) fireRollingBroadside(state, state.player, state.aim.side, state.aim.distance, state.player.ammo, state.aim.traverse);
  else if (state.player.cargo.powder < 1) showToast(game.hud, 'No powder left — buy more in port', 'warn', 2.5);
}

function handleSinking(game, e) {
  const { state, hud } = game;
  const p = state.player;
  if (e.ship === p || e.attacker !== p) return;
  state.stats.sunk += 1;
  state.notoriety = Math.min(3.5, state.notoriety + NOTORIETY.perSinking[e.ship.faction]);
  if (e.ship !== state.world.bounty) {
    showToast(hud, `${e.ship.name} sunk — her cargo floats free`, 'good', 4);
    return;
  }
  p.gold += 400;
  state.world.bounty = null;
  showToast(hud, `Bounty claimed: ${e.ship.name} · +400 g`, 'good', 5);
}

// Simulation events become effects, sound, shake and HUD lines.
function handleEvents(game) {
  const { state, fx, audio, hud, meshes } = game;
  const p = state.player;
  for (const e of state.events) {
    const near = e.x !== undefined ? Math.hypot(e.x - p.x, e.z - p.z) : 0;
    switch (e.type) {
      case 'broadside':
        if (meshes.has(e.ship.id)) kickShipMesh(meshes.get(e.ship.id), e.side);
        if (e.ship === p) shakeCamera(game.stage, 0.55);
        break;
      case 'muzzle':
        onMuzzle(fx, e, state.wind.toward);
        if (e.first || state.random() < 0.5) audio.cannon(near);
        break;
      case 'splash':
        onSplash(fx, e);
        if (near < 500) audio.splash(near);
        break;
      case 'hit':
        onHit(fx, e);
        audio.splinter(near);
        if (e.ship === p || e.attacker === p) showHitReadout(hud, e.ship, AMMO[e.ammo], e.ship === p);
        if (e.ship === p) shakeCamera(game.stage, 0.25);
        break;
      case 'sunk':
        onSunk(fx, e);
        handleSinking(game, e);
        break;
      case 'pickup': {
        audio.coin();
        const goods = e.amount > 0 ? `+${e.amount} ${e.good[0].toUpperCase()}${e.good.slice(1)} · ` : '';
        showToast(hud, `${goods}+${e.gold} g${e.lost > 0 ? ` · hold full, ${e.lost} lost` : ''}`, 'good', 3);
        break;
      }
      case 'navy':
        showToast(hud, 'Sail ho! A Royal Navy frigate is hunting you', 'warn', 5);
        break;
      case 'aground':
        if (!game.groundWarned) showToast(hud, 'Aground! The shoals scrape the hull', 'warn', 2.5);
        game.groundWarned = true;
        break;
      default:
    }
  }
  state.events.length = 0;
}

function announceSightings(game) {
  const { state, hud } = game;
  for (const ship of state.ships) {
    if (ship === state.player || !ship.alive || state.sightings.has(ship.id)) continue;
    if (Math.hypot(ship.x - state.player.x, ship.z - state.player.z) > 900) continue;
    state.sightings.add(ship.id);
    const bearing = compassPoint(compassBearing(headingToward(state.player.x, state.player.z, ship.x, ship.z)));
    if (state.mode === 'sail') showToast(hud, `Sail ho! ${ship.name} (${ship.cls.label}) to the ${bearing}`, ship.faction === 'merchant' ? 'info' : 'warn', 4);
  }
}

function syncShipMeshes(game, dt) {
  const { state, stage, meshes } = game;
  const swell = 1 + state.stormLevel * 1.4;
  for (const ship of state.ships) {
    if (!meshes.has(ship.id)) {
      const mesh = buildShipMesh(ship.classKey, ship.cls);
      stage.scene.add(mesh);
      meshes.set(ship.id, mesh);
    }
    updateShipMesh(meshes.get(ship.id), ship, state.wind, state.clock, swell, dt);
  }
  for (const [id, mesh] of meshes) {
    if (state.ships.some((s) => s.id === id)) continue;
    stage.scene.remove(mesh);
    meshes.delete(id);
  }
}

// Lightning strokes fall ahead of the bow while the player sails through a storm.
function updateWeather(game, dt) {
  const { state, fx, audio } = game;
  game.flash = Math.max(0, (game.flash ?? 0) - dt * 7);
  if (state.stormLevel > 0.25) {
    state.lightningClock -= dt;
    if (state.lightningClock <= 0) {
      state.lightningClock = 3 + state.random() * 6;
      game.flash = 1;
      const a = state.player.heading + (state.random() - 0.5) * 1.2;
      const d = 450 + state.random() * 300;
      strikeLightning(fx, state.player.x + Math.sin(a) * d, state.player.z + Math.cos(a) * d);
      setTimeout(() => audio.thunder(), 400);
    }
  }
  setStormLighting(game.stage, state.stormLevel, game.flash, state.clock);
  audio.updateAmbience(state.wind.speed, state.stormLevel);
}

export function advanceFrame(game, dt) {
  const { state, input } = game;
  if (!game.frozen) {
    game.accumulator = Math.min(0.25, (game.accumulator ?? 0) + dt);
    const helm = state.mode === 'title' ? Math.sin(state.clock * 0.1) * 0.2 : (input.keys.has('KeyD') ? 1 : 0) - (input.keys.has('KeyA') ? 1 : 0);
    while (game.accumulator >= PHYSICS.step) {
      stepVoyage(state, { helm }, PHYSICS.step);
      game.accumulator -= PHYSICS.step;
    }
  }
  renderFrame(game, game.frozen ? 0 : dt);
}

export function renderFrame(game, dt) {
  const { state, stage, fx, hud } = game;
  updatePlayerAim(game);
  handleEvents(game);
  announceSightings(game);
  syncShipMeshes(game, dt);
  setAimPreview(fx, state.aim, state.aim ? batteryReady(state.player, state.aim.side) : false);
  updateEffects(fx, state, game.meshes, dt, state.clock);
  if (state.mode === 'title') stage.orbit.yaw = Math.sin(state.clock * 0.08) * 0.9 + 0.6;
  const lean = game.input.forcedSide ? (game.input.forcedSide === 'starboard' ? 1 : -1) : 0;
  updateChaseCamera(stage, state.player, dt, state.clock, lean);
  updateWeather(game, dt);
  animateIslands(stage, state.clock);
  state.promptText = state.mode === 'sail' ? mooringPrompt(state) : '';
  updateHud(hud, state, stage.camera, dt);
  renderStage(stage, state.clock, 1 + state.stormLevel * 1.4);
  checkVoyageEnd(game);
}

function checkVoyageEnd(game) {
  const { state, hud } = game;
  if (state.mode === 'end') return;
  const sunk = !state.player.alive && state.player.sinking > 3.5;
  const won = !state.won && checkVictory(state);
  if (!sunk && !won) return;
  state.won = state.won || won;
  state.mode = 'end';
  setPortOpen(hud, false);
  showEndCard(hud, state, won);
}

function togglePort(game) {
  const { state, hud } = game;
  if (state.mode === 'port') {
    Object.assign(state, { mode: 'sail', port: null });
    state.player.sailLevel = 1;
    setPortOpen(hud, false);
    return;
  }
  const port = state.mode === 'sail' ? portAt(state.world, state.player.x, state.player.z) : null;
  if (!port) return;
  Object.assign(state, { mode: 'port', port });
  state.player.sailLevel = 0;
  setChartOpen(hud, false);
  setPortOpen(hud, true);
  game.audio.bell();
}

function hudActions(game) {
  const portActions = {
    buy: (p, port, arg) => buyGood(p, port, arg, 1, game.state.clock),
    sell: (p, port, arg) => sellGood(p, port, arg, 1, game.state.clock),
    hire: (p, port) => hireCrew(p, port),
    repair: (p) => repairAtPort(p),
    upgrade: (p, port, arg) => buyUpgrade(p, arg) && showToast(game.hud, 'The shipwright has done the work', 'good', 2.5),
    bank: () => bankGold(game.state, 100) > 0 && game.audio.coin(),
  };
  return {
    crew: (station, delta) => {
      allocateCrewStations(game.state.player, station, delta);
      game.audio.tick();
    },
    ammo: (key) => { game.state.player.ammo = key; },
    chart: () => toggleChart(game),
    mute: () => game.audio.toggleMute(),
    start: () => startVoyage(game),
    port: (action, arg) => {
      if (!game.state.port) return;
      portActions[action]?.(game.state.player, game.state.port, arg);
      game.audio.tick();
    },
    end: (choice) => {
      if (choice !== 'continue') window.location.reload();
      hideEndCard(game.hud);
      game.state.mode = 'sail';
    },
  };
}

function toggleChart(game) {
  if (game.state.mode === 'sail' || game.state.mode === 'port') setChartOpen(game.hud, !game.hud.chartOpen);
}

function startVoyage(game) {
  const { state, hud } = game;
  if (state.mode !== 'title') return;
  if (!game.shotMode) game.audio.start();
  state.mode = 'sail';
  state.player.sailLevel = 2;
  setTitleVisible(hud, false);
  setHudVisible(hud, true);
  showToast(hud, `Bank ${WORLD.victoryBank.toLocaleString('en-US')} g in any port vault to win the Reach`, 'info', 6);
}

const KEY_ACTIONS = {
  KeyW: (game) => { game.state.player.sailLevel = Math.min(SAIL_LEVELS.length - 1, game.state.player.sailLevel + 1); },
  KeyS: (game) => { game.state.player.sailLevel = Math.max(0, game.state.player.sailLevel - 1); },
  KeyQ: (game) => toggleBatteryLock(game, 'port'),
  KeyE: (game) => toggleBatteryLock(game, 'starboard'),
  Space: (game) => firePlayerBroadside(game),
  Digit1: (game) => { game.state.player.ammo = AMMO_KEYS[0]; },
  Digit2: (game) => { game.state.player.ammo = AMMO_KEYS[1]; },
  Digit3: (game) => { game.state.player.ammo = AMMO_KEYS[2]; },
  KeyM: (game) => toggleChart(game),
  Tab: (game) => toggleChart(game),
  KeyF: (game) => togglePort(game),
  Escape: (game) => {
    setChartOpen(game.hud, false);
    if (game.state.mode === 'port') togglePort(game);
  },
};

function bindInput(game) {
  const { input } = game;
  window.addEventListener('keydown', (e) => {
    if (e.repeat && !['KeyA', 'KeyD'].includes(e.code)) return;
    input.keys.add(e.code);
    if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    if (game.state.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startVoyage(game);
    else KEY_ACTIONS[e.code]?.(game);
  });
  window.addEventListener('keyup', (e) => input.keys.delete(e.code));
  const canvas = game.stage.renderer.domElement;
  canvas.addEventListener('mousemove', (e) => {
    input.mouse = { x: e.clientX, y: e.clientY };
    input.mouseSinceLock = true;
    if (!game.stage.orbit.dragging) return;
    game.stage.orbit.yaw -= e.movementX * 0.006;
    game.stage.orbit.pitch = clamp(game.stage.orbit.pitch + e.movementY * 0.004, -0.4, 0.9);
  });
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) game.stage.orbit.dragging = true;
    if (e.button === 0) (game.state.mode === 'title' ? startVoyage : firePlayerBroadside)(game);
  });
  window.addEventListener('mouseup', (e) => { if (e.button === 2) game.stage.orbit.dragging = false; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', () => input.keys.clear());
  window.addEventListener('resize', () => resizeStage(game.stage));
}

function boot() {
  const params = new URLSearchParams(window.location.search);
  const state = createVoyage(Number(params.get('seed')) || 7);
  const stage = createScene(document.getElementById('sea'), state.world);
  resizeStage(stage);
  const fx = createEffects(stage);
  addMooringRings(fx, state.world.ports.map(portMooring));
  const game = { state, stage, fx, meshes: new Map(), input: { keys: new Set(), mouse: null, forcedSide: null }, audio: createSoundBoard(), frozen: false };
  game.hud = createHud(document.getElementById('hud'), hudActions(game));
  bindInput(game);
  setHudVisible(game.hud, false);
  setTitleVisible(game.hud, true);
  window.galeborne = game;
  const shot = params.get('shot');
  if (shot) directShotScene(game, shot, { stepVoyage, renderFrame, firePlayerBroadside, startVoyage, togglePort, setChartOpen, chartedPercent });
  let last = performance.now();
  const loop = (now) => {
    advanceFrame(game, Math.min(0.05, (now - last) / 1000));
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

boot();
