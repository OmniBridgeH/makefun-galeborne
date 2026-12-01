// Trade, hiring, repairs, shipwright upgrades and the vault that wins the voyage.
import { GOODS, GOOD_KEYS, UPGRADES, WORLD } from './config.js';
import { freeHoldTons } from './ship.js';

const CHEAP = 0.62;
const DEAR = 1.55;
const SELL_SPREAD = 0.86;

export function portPrices(port, good, clock = 0) {
  const base = GOODS[good].price;
  let factor = 1;
  if (port.port.cheap.includes(good)) factor = CHEAP;
  if (port.port.dear.includes(good)) factor = DEAR;
  const tide = 1 + 0.06 * Math.sin(clock / 90 + port.index * 1.7 + good.length);
  const buy = Math.max(1, Math.round(base * factor * tide));
  const sell = Math.max(1, Math.round(base * factor * tide * SELL_SPREAD));
  return { buy, sell };
}

export function portPriceBoard(port, clock = 0) {
  return GOOD_KEYS.map((good) => ({ good, label: GOODS[good].label, ...portPrices(port, good, clock) }));
}

export function buyGood(ship, port, good, count = 1, clock = 0) {
  const { buy } = portPrices(port, good, clock);
  const room = Math.floor(freeHoldTons(ship) / GOODS[good].tons);
  const affordable = Math.floor(ship.gold / buy);
  const n = Math.max(0, Math.min(count, room, affordable));
  ship.cargo[good] += n;
  ship.gold -= n * buy;
  return n;
}

export function sellGood(ship, port, good, count = 1, clock = 0) {
  const { sell } = portPrices(port, good, clock);
  const n = Math.max(0, Math.min(count, ship.cargo[good]));
  ship.cargo[good] -= n;
  ship.gold += n * sell;
  return n;
}

export function hireCrew(ship, port) {
  const cost = port.port.hireCost;
  if (ship.gold < cost || ship.crew.total >= Math.round(ship.cls.crew * 1.6)) return false;
  ship.gold -= cost;
  ship.crew.total += 1;
  return true;
}

export function repairCost(ship) {
  return Math.ceil((ship.hullMax - ship.hull) * 1.6 + (ship.sailsMax - ship.sails) * 0.9);
}

export function repairAtPort(ship) {
  const cost = repairCost(ship);
  if (cost <= 0) return 0;
  const share = Math.min(1, ship.gold / cost);
  ship.hull += (ship.hullMax - ship.hull) * share;
  ship.sails += (ship.sailsMax - ship.sails) * share;
  const paid = Math.round(cost * share);
  ship.gold -= paid;
  return paid;
}

export function nextUpgrade(ship, kind) {
  const upgrade = UPGRADES[kind];
  const current = kind === 'guns' ? ship.guns : kind === 'hold' ? ship.holdCapacity : ship.weatherly;
  const index = upgrade.steps.indexOf(current);
  if (index < 0 || index + 1 >= upgrade.steps.length) return null;
  return { kind, label: upgrade.label, from: current, to: upgrade.steps[index + 1], cost: upgrade.cost[index + 1] };
}

export function buyUpgrade(ship, kind) {
  const step = nextUpgrade(ship, kind);
  if (!step || ship.gold < step.cost) return false;
  ship.gold -= step.cost;
  if (kind === 'guns') ship.guns = step.to;
  if (kind === 'hold') ship.holdCapacity = step.to;
  if (kind === 'sails') ship.weatherly = step.to;
  return true;
}

export function bankGold(state, keep = 0) {
  const amount = Math.max(0, state.player.gold - keep);
  state.player.gold -= amount;
  state.banked += amount;
  return amount;
}

export function checkVictory(state) {
  return state.banked >= WORLD.victoryBank;
}
