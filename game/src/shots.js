// The ?shot=<name>&seed=<n> director: sets up a real voyage moment, plays the real game forward, and freezes the frame.
import { PHYSICS } from './config.js';
import { headingToward } from './angles.js';
import { createEnemyCaptain } from './ai.js';
import { batteryBearingTo, fireRollingBroadside, spawnFlotsam, withinTraverse } from './combat.js';
import { portMooring, updateExplorationFog } from './world.js';

// A long voyage round the Reach: every scene has sailed it, so the chart is half lifted.
const VOYAGE_ROUTE = [[30, 560], [700, 300], [1260, -700], [1350, -150], [900, -400], [260, -1300], [-300, -900], [-1100, -880], [-900, -250], [-650, 420], [-1200, 900], [-400, 1050], [400, 1100], [1100, 700]];

function play(game, api, seconds, each = null) {
  for (let i = 0; i < Math.round(seconds / PHYSICS.step); i += 1) {
    api.stepVoyage(game.state, { helm: 0 }, PHYSICS.step);
    if (each) each(i * PHYSICS.step);
    api.renderFrame(game, PHYSICS.step);
  }
}

function placeEnemy(state, role, classKey, at, heading, o = {}) {
  const ship = createEnemyCaptain(state, role, classKey, at.x, at.z, heading);
  ship.ai.scripted = true;
  ship.speed = o.speed ?? 7;
  ship.sailLevel = o.sailLevel ?? 2;
  if (o.name) ship.name = o.name;
  if (o.hull !== undefined) ship.hull = ship.hullMax * o.hull;
  if (o.sails !== undefined) ship.sails = ship.sailsMax * o.sails;
  return ship;
}

function returnFire(state, enemy, target) {
  for (const side of ['port', 'starboard']) {
    const aim = batteryBearingTo(enemy, side, target.x, target.z);
    if (!withinTraverse(aim.traverse)) continue;
    fireRollingBroadside(state, enemy, side, aim.distance * 0.97, 'round', aim.traverse);
    return;
  }
}

function prepareVoyage(state) {
  state.ships = [state.player];
  state.world.bounty = null;
  state.spawnClock = 1e9;
  Object.assign(state.player, { gold: 860, guns: 5, holdCapacity: 40, cargo: { rum: 9, spice: 7, silk: 5, powder: 34 }, crew: { total: 30, sails: 11, guns: 13, repair: 6 } });
  state.banked = 1450;
  state.notoriety = 1.6;
}

function holdWind(state, toward, speed) {
  Object.assign(state.wind, { toward, speed, targetSpeed: speed, drift: 0, gustClock: 1e9 });
}

function chartRoute(state, route) {
  for (let i = 1; i < route.length; i += 1) {
    const [x1, z1] = route[i - 1];
    const [x2, z2] = route[i];
    const steps = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 40);
    for (let s = 0; s <= steps; s += 1) {
      const x = x1 + ((x2 - x1) * s) / steps;
      const z = z1 + ((z2 - z1) * s) / steps;
      updateExplorationFog(state.world, x, z);
      if (s % 3 === 0) state.track.push({ x, z });
    }
  }
}

// Points relative to the player's ship: `ahead` along the bow, `right` toward starboard.
function relativeTo(p) {
  const fx = Math.sin(p.heading);
  const fz = Math.cos(p.heading);
  return (ahead, right) => ({ x: p.x + fx * ahead - fz * right, z: p.z + fz * ahead + fx * right });
}

function startQuietly(game, api) {
  api.startVoyage(game);
  game.hud.toastBox.innerHTML = '';
  game.hud.toasts.length = 0;
  for (const ship of game.state.ships) game.state.sightings.add(ship.id);
}

// Cover: a dusk beam-reach duel with the frigate, a galleon and a corsair sloop on the horizon.
function sceneBroadside(game, api) {
  const { state } = game;
  prepareVoyage(state);
  const p = state.player;
  chartRoute(state, [...VOYAGE_ROUTE.slice(0, 13), [360, 1180]]);
  Object.assign(p, { x: 360, z: 1180, speed: 11, sailLevel: 2, heading: headingToward(360, 1180, 40, 460) + 0.12 });
  holdWind(state, p.heading + Math.PI / 2, 19);
  const at = relativeTo(p);
  const frigate = placeEnemy(state, 'navy', 'frigate', at(80, 160), p.heading + 0.95, { name: 'HMS Borealis', speed: 2, hull: 0.55, sails: 0.8 });
  placeEnemy(state, 'merchant', 'galleon', at(330, 250), p.heading - 1.35, { name: 'Amber Loom', speed: 6 });
  state.world.bounty = placeEnemy(state, 'corsair', 'sloop', at(390, 200), p.heading + 1.9, { name: 'Red Kelpie', speed: 9 });
  startQuietly(game, api);
  game.input.forcedSide = 'starboard';
  // The first volley lands as the frigate's reply and our second volley are in the air.
  play(game, api, 1.4);
  api.firePlayerBroadside(game);
  play(game, api, 1.2);
  returnFire(state, frigate, p);
  play(game, api, 0.4);
  p.reload.starboard = 0;
  api.firePlayerBroadside(game);
  play(game, api, 0.75);
}

function sceneChart(game, api) {
  const { state } = game;
  prepareVoyage(state);
  const p = state.player;
  chartRoute(state, VOYAGE_ROUTE);
  Object.assign(p, { x: 1100, z: 700, heading: 2.3, speed: 9 });
  state.world.bounty = placeEnemy(state, 'corsair', 'sloop', { x: 560, z: -1180 }, -1.4, { name: 'Red Kelpie' });
  placeEnemy(state, 'navy', 'frigate', { x: 820, z: 440 }, 1.0, { name: 'HMS Coldwater' });
  placeEnemy(state, 'merchant', 'galleon', { x: 1320, z: 520 }, -2.1, { name: 'Salt Spindle' });
  holdWind(state, 2.6, 17);
  startQuietly(game, api);
  play(game, api, 1.0);
  api.setChartOpen(game.hud, true);
  play(game, api, 0.1);
}

// Moored at Saltspire Haven at dusk: sails furled, a merchantman passing, the port panel open.
function scenePort(game, api) {
  const { state } = game;
  prepareVoyage(state);
  const p = state.player;
  const ring = portMooring(state.world.ports[0]);
  chartRoute(state, VOYAGE_ROUTE.slice(0, 6));
  Object.assign(p, { x: ring.x, z: ring.z + 4, heading: Math.PI - 0.25, speed: 0.5, sails: p.sailsMax * 0.82, hull: p.hullMax * 0.74 });
  const merchant = placeEnemy(state, 'merchant', 'galleon', { x: p.x - 300, z: p.z - 300 }, p.heading - 1.4, { name: 'Copper Lark', speed: 4, sailLevel: 1 });
  startQuietly(game, api);
  game.stage.framing = { ...game.stage.framing, distance: 128, height: 30, side: 0, lookAhead: 20, aimReach: 60 };
  game.input.forcedSide = 'starboard';
  play(game, api, 1.5);
  // Set the passing merchantman on the open horizon just left of the moored brigantine.
  const eye = game.stage.camera.position;
  const sight = Math.atan2(p.x - eye.x, p.z - eye.z) + 0.2;
  Object.assign(merchant, { x: eye.x + Math.sin(sight) * 480, z: eye.z + Math.cos(sight) * 480 });
  api.togglePort(game);
  play(game, api, 1.2);
}

// A thunderstorm chase: chain shot tearing a Royal Navy frigate's canvas over a field of salvage.
function sceneStorm(game, api) {
  const { state } = game;
  prepareVoyage(state);
  const storm = state.world.storms[0];
  const p = state.player;
  chartRoute(state, [...VOYAGE_ROUTE.slice(4, 9), [storm.x - 100, storm.z - 150]]);
  Object.assign(p, { x: storm.x - 100, z: storm.z - 150, heading: 0.6, speed: 12, ammo: 'chain', hull: p.hullMax * 0.68 });
  holdWind(state, p.heading + Math.PI / 2, 26);
  const at = relativeTo(p);
  placeEnemy(state, 'navy', 'frigate', at(130, 185), p.heading + 1.0, { name: 'HMS Coldwater', speed: 6, hull: 0.34, sails: 0.42 });
  const wreck = placeEnemy(state, 'corsair', 'sloop', at(60, -40), 0, { name: 'Ash Fang' });
  Object.assign(wreck, { cargo: { rum: 6, spice: 6, silk: 4, powder: 0 }, gold: 300 });
  spawnFlotsam(state, wreck);
  const field = at(105, 55);
  for (const crate of state.flotsam) Object.assign(crate, { x: field.x + (crate.x - wreck.x) * 2.4, z: field.z + (crate.z - wreck.z) * 2.4 });
  state.ships = state.ships.filter((s) => s !== wreck);
  startQuietly(game, api);
  game.input.forcedSide = 'starboard';
  state.lightningClock = 1.9;
  play(game, api, 2.0);
  api.firePlayerBroadside(game);
  play(game, api, 1.15);
  state.lightningClock = 0;
  play(game, api, 0.12);
}

const SCENES = { broadside: sceneBroadside, chart: sceneChart, port: scenePort, storm: sceneStorm };

export function directShotScene(game, name, api) {
  if (!SCENES[name]) return;
  game.shotMode = name;
  game.fx.quietBeacons = true;
  SCENES[name](game, api);
  game.frozen = true;
  window.__shotReady = true;
}
