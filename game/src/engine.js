// EMBERLINE COMMAND — the rules engine. Pure logic, no DOM: the same module
// drives the browser UI, the screenshot staging, and the headless autopilot
// self-test (tests/selftest.mjs), so what is tested is what ships.
//
// Signature systems:
//  1. Telegraphed intent — every enemy publishes its planned move + target +
//     expected damage before you act; the enemy phase executes that plan.
//  2. Forecast combat — hit %, damage, crit, counter and every modifier
//     (cover, highland, ward, smoke) are itemised before you commit.
//  3. Campaign layer — five maps, four objective kinds, an upgrade draft,
//     scars for fallen heroes (permadeath-lite), and S/A/B/C ranks.
import { TERRAIN, HEROES, ENEMIES, MAPS, UPGRADES } from './data.js';

export const W = 10, H = 8;
export const key = (x, y) => x + ',' + y;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// Deterministic seeded RNG (mulberry32) so battles, tests and screenshots agree.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

let uid = 1;
function makeUnit(side, spec, x, y, campaign) {
  const u = { uid: uid++, side, x, y, status: {}, cooldowns: {}, ward: 0, acted: false, moved: false, alive: true, kills: 0 };
  if (side === 'hero') {
    Object.assign(u, { kind: spec.id, name: spec.name, title: spec.title, glyph: spec.glyph, hue: spec.hue,
      maxHp: spec.hp, atk: spec.atk, def: spec.def, spd: spec.spd, mov: spec.mov, range: spec.range,
      hit: spec.hit, crit: spec.crit, weapon: spec.weapon, blurb: spec.blurb, abilities: spec.abilities });
    const scar = campaign?.scars?.[spec.id] || 0;
    u.maxHp -= scar * 3; u.scar = scar;
    for (const up of campaign?.upgrades || []) applyUpgradeToUnit(u, up);
    if (campaign?.upgrades?.includes('aegisweave')) u.ward = 6;
  } else {
    Object.assign(u, { kind: spec.id, name: spec.name, glyph: spec.glyph, maxHp: spec.hp, atk: spec.atk,
      def: spec.def, spd: spec.spd, mov: spec.mov, range: spec.range, hit: spec.hit, crit: spec.crit,
      xp: spec.xp, flying: !!spec.flying, boss: !!spec.boss, poison: !!spec.poison, burn: !!spec.burn });
  }
  u.hp = u.maxHp;
  return u;
}
function applyUpgradeToUnit(u, id) {
  if (id === 'plating') u.maxHp += 4;
  if (id === 'whetstone') u.atk += 1;
  if (id === 'boots') u.mov += 1;
  if (id === 'lenses') { u.hit += 6; u.crit += 4; }
}

export function newCampaign(seed = 20261214) {
  return { seed, mapIndex: 0, upgrades: [], scars: {}, fallen: [], score: 0, ranks: [], secondWindUsed: false };
}

export function startMap(campaign, mapIndex = campaign.mapIndex, seedSalt = 0) {
  const map = MAPS[mapIndex];
  const state = {
    campaign, map, mapIndex, turn: 1, phase: 'player', over: null, // over: 'win' | 'lose'
    rng: makeRng(campaign.seed + mapIndex * 7919 + seedSalt),
    grid: map.rows.map(row => [...row].map(ch => TERRAIN[ch])),
    units: [], log: [], intents: [], stats: { dealt: 0, taken: 0, kos: 0, heroKos: 0 },
    bossEnraged: false, objectiveTile: null,
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
    if (state.grid[y][x].objective) state.objectiveTile = { x, y };
  for (const [i, x, y] of map.heroes) state.units.push(makeUnit('hero', HEROES[i], x, y, campaign));
  for (const [kind, x, y] of map.enemies) state.units.push(makeUnit('enemy', { ...ENEMIES[kind], id: kind }, x, y, campaign));
  campaign.secondWindUsed = false;
  log(state, `— ${map.name} — ${map.brief}`);
  planIntents(state);
  return state;
}

export const heroes = s => s.units.filter(u => u.side === 'hero' && u.alive);
export const enemies = s => s.units.filter(u => u.side === 'enemy' && u.alive);
export const unitAt = (s, x, y) => s.units.find(u => u.alive && u.x === x && u.y === y);
export const terrainAt = (s, x, y) => s.grid[y][x];
function log(s, text, kind = 'info') { s.log.push({ turn: s.turn, text, kind }); if (s.log.length > 220) s.log.shift(); }

// --- Movement: Dijkstra over terrain costs; foes block, allies can be passed.
export function reachableTiles(state, unit, extraMov = 0) {
  const budget = unit.mov + extraMov;
  const cost = new Map([[key(unit.x, unit.y), 0]]);
  const prev = new Map();
  const queue = [[0, unit.x, unit.y]];
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [c, x, y] = queue.shift();
    if (c > cost.get(key(x, y))) continue;
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const nx = x + dx, ny = y + dy;
      if (!inBounds(nx, ny)) continue;
      const t = terrainAt(state, nx, ny);
      let step = t.move;
      if (unit.flying) step = t.blocksSight ? 99 : 1;
      if (step >= 99) continue;
      const occ = unitAt(state, nx, ny);
      if (occ && occ.side !== unit.side) continue; // cannot pass through foes
      const nc = c + step;
      if (nc <= budget && nc < (cost.get(key(nx, ny)) ?? 99)) {
        cost.set(key(nx, ny), nc); prev.set(key(nx, ny), key(x, y)); queue.push([nc, nx, ny]);
      }
    }
  }
  const tiles = new Map();
  for (const [k, c] of cost) {
    const [x, y] = k.split(',').map(Number);
    if (unitAt(state, x, y) && !(x === unit.x && y === unit.y)) continue; // cannot stop on anyone
    const path = []; let cur = k;
    while (cur) { const [px, py] = cur.split(',').map(Number); path.unshift({ x: px, y: py }); cur = prev.get(cur); }
    tiles.set(k, { x, y, cost: c, path });
  }
  return tiles;
}

// Line of sight: ramparts block ranged shots (Bresenham between tile centres).
export function hasSight(state, a, b) {
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - x), dy = Math.abs(b.y - y);
  const sx = x < b.x ? 1 : -1, sy = y < b.y ? 1 : -1;
  let err = dx - dy, guard = 0;
  while (!(x === b.x && y === b.y) && guard++ < 40) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (!(x === b.x && y === b.y) && terrainAt(state, x, y).blocksSight) return false;
  }
  return true;
}

export function inRange(attacker, target, range = attacker.range) {
  const d = dist(attacker, target);
  return d >= range[0] && d <= range[1];
}

// The forecast: every number the UI shows, with the reasons attached.
export function forecast(state, attacker, target, opts = {}) {
  const range = opts.range || attacker.range;
  const d = dist(attacker, target);
  const mods = [];
  let hit = attacker.hit, dmg = Math.max(1, Math.round(attacker.atk * (opts.dmgMul ?? 1)) - target.def - terrainAt(state, target.x, target.y).def);
  const tTerr = terrainAt(state, target.x, target.y), aTerr = terrainAt(state, attacker.x, attacker.y);
  if (tTerr.cover) { hit -= tTerr.cover; mods.push(`${tTerr.name} cover −${tTerr.cover} hit`); }
  if (tTerr.def) mods.push(`${tTerr.name} −${tTerr.def} dmg`);
  if (aTerr.high && !tTerr.high) { hit += 12; dmg += 2; mods.push('Highland +12 hit, +2 dmg'); }
  if (tTerr.high && !aTerr.high) { hit -= 8; mods.push('Shooting uphill −8 hit'); }
  if (target.status.smoke) { hit -= 45; mods.push('Smoke veil −45 hit'); }
  // Combo layer: a foe your team has pinned, stunned or set burning is Exposed.
  if (attacker.side === 'hero' && (target.status.pin || target.status.stun || target.status.burn)) {
    dmg += 3; mods.push('Exposed combo +3 dmg (pinned/stunned/burning)');
  }
  if (target.ward > 0) mods.push(`Ward absorbs ${target.ward}`);
  let crit = attacker.crit + (opts.critBonus || 0);
  if (attacker.side === 'hero' && target.hp <= dmg) mods.push('LETHAL if it lands');
  hit = Math.max(5, Math.min(100, hit));
  const canCounter = target.alive && !opts.noCounter && inRange(target, attacker) && hasSight(state, target, attacker);
  let counter = null;
  if (canCounter) {
    const cf = forecast(state, target, attacker, { noCounter: true });
    counter = { hit: cf.hit, dmg: cf.dmg, crit: cf.crit };
  }
  return { hit, dmg, crit, mods, distance: d, inRange: d >= range[0] && d <= range[1],
    sight: hasSight(state, attacker, target), counter, lethal: target.hp - Math.min(target.ward, dmg) <= dmg - Math.min(target.ward, dmg) && target.hp <= dmg };
}

function applyDamage(state, target, amount, source, events) {
  let left = amount;
  if (target.ward > 0) { const absorbed = Math.min(target.ward, left); target.ward -= absorbed; left -= absorbed; events.push({ type: 'ward', uid: target.uid, amount: absorbed }); }
  target.hp -= left;
  if (source?.side === 'hero') state.stats.dealt += left;
  if (target.side === 'hero') state.stats.taken += left;
  events.push({ type: 'damage', uid: target.uid, amount: left, x: target.x, y: target.y });
  if (target.hp <= 0 && target.alive) killUnit(state, target, source, events);
  return left;
}

function killUnit(state, unit, source, events) {
  if (unit.side === 'hero' && state.campaign.upgrades.includes('secondwind') && !state.campaign.secondWindUsed) {
    state.campaign.secondWindUsed = true; unit.hp = 1;
    log(state, `Second Wind! ${unit.name} refuses to fall.`, 'hero');
    events.push({ type: 'secondwind', uid: unit.uid }); return;
  }
  unit.alive = false; unit.hp = 0;
  events.push({ type: 'ko', uid: unit.uid, x: unit.x, y: unit.y });
  if (source) source.kills++;
  if (unit.side === 'enemy') { state.stats.kos++; log(state, `${unit.name} is routed.`, 'kill'); }
  else { state.stats.heroKos++; log(state, `${unit.name} falls! (scar: −3 max HP next maps)`, 'hurt'); }
  if (unit.boss) log(state, 'The Ember Warden shatters into cinders!', 'kill');
  checkEnd(state);
}

export function checkEnd(state) {
  if (state.over) return state.over;
  if (heroes(state).length === 0) { state.over = 'lose'; log(state, 'The Emberline is broken.', 'hurt'); }
  else if (state.map.objective === 'boss' && !enemies(state).some(u => u.boss)) state.over = 'win';
  else if ((state.map.objective === 'rout') && enemies(state).length === 0) state.over = 'win';
  else if (state.map.objective === 'survive' && enemies(state).length === 0) state.over = 'win';
  if (state.over === 'win') log(state, 'Victory! The map is yours.', 'hero');
  return state.over;
}

// One attack resolution. Returns animation events for the UI.
export function resolveAttack(state, attacker, target, opts = {}) {
  const events = [];
  const f = forecast(state, attacker, target, opts);
  const roll = Math.floor(state.rng() * 100);
  if (roll < f.hit) {
    const crit = state.rng() * 100 < f.crit;
    const dmg = crit ? Math.round(f.dmg * 1.6) : f.dmg;
    events.push({ type: 'strike', from: attacker.uid, to: target.uid, crit });
    applyDamage(state, target, dmg, attacker, events);
    log(state, `${attacker.name} hits ${target.name} for ${dmg}${crit ? ' — CRITICAL!' : ''} (${f.hit}% · rolled ${roll})`, attacker.side === 'hero' ? 'hero' : 'hurt');
    if (target.alive && attacker.burn) { target.status.burn = Math.max(target.status.burn || 0, 3); }
    if (target.alive && attacker.poison) { target.status.poison = Math.max(target.status.poison || 0, 3); }
    if (opts.onHit && target.alive) opts.onHit(target);
  } else {
    events.push({ type: 'miss', from: attacker.uid, to: target.uid });
    const why = f.mods.find(m => m.includes('cover') || m.includes('Smoke') || m.includes('uphill')) || 'clean dodge';
    log(state, `${attacker.name} misses ${target.name} (${f.hit}% · rolled ${roll} — ${why})`, 'info');
  }
  // Counterattack if the defender survives and can reach back.
  if (target.alive && f.counter && !opts.noCounter) {
    const cf = forecast(state, target, attacker, { noCounter: true });
    const croll = Math.floor(state.rng() * 100);
    if (croll < cf.hit) {
      const crit = state.rng() * 100 < cf.crit;
      const dmg = crit ? Math.round(cf.dmg * 1.6) : cf.dmg;
      events.push({ type: 'counter', from: target.uid, to: attacker.uid, crit });
      applyDamage(state, attacker, dmg, target, events);
      log(state, `${target.name} counters ${attacker.name} for ${dmg}${crit ? ' — CRITICAL!' : ''}`, target.side === 'hero' ? 'hero' : 'hurt');
    } else {
      events.push({ type: 'miss', from: target.uid, to: attacker.uid });
      log(state, `${target.name}'s counter misses (${cf.hit}% · rolled ${croll})`, 'info');
    }
  }
  return events;
}

export function moveUnit(state, unit, tile) {
  unit.x = tile.x; unit.y = tile.y; unit.moved = true;
  const t = terrainAt(state, tile.x, tile.y);
  log(state, `${unit.name} moves to ${t.name} (${tile.x + 1},${tile.y + 1}).`);
  if (state.map.objective === 'seize' && unit.side === 'hero' && state.objectiveTile && tile.x === state.objectiveTile.x && tile.y === state.objectiveTile.y) {
    state.over = 'win'; log(state, `${unit.name} seizes the Beacon — first light breaks!`, 'hero');
  }
}

// --- Abilities ---------------------------------------------------------------
export function abilityReady(state, unit, ability) {
  return (unit.cooldowns[ability.id] || 0) <= 0;
}
export function useAbility(state, unit, ability, targetTile, targetUnit) {
  const events = [];
  const cdCut = state.campaign.upgrades.includes('deepcooldown') ? 1 : 0;
  unit.cooldowns[ability.id] = Math.max(1, ability.cd - cdCut);
  const healBonus = state.campaign.upgrades.includes('fieldkit') ? 6 : 0;
  log(state, `${unit.name} uses ${ability.name}!`, 'hero');
  switch (ability.id) {
    case 'aegis': unit.ward += 12; unit.status.aegis = 1; unit.def += 3; break;
    case 'smoke': unit.status.smoke = 1; break;
    case 'surge': unit.moved = false; unit.acted = false; events.push({ type: 'surge', uid: unit.uid }); return events; // act again
    case 'shove': {
      const dx = Math.sign(targetUnit.x - unit.x), dy = Math.sign(targetUnit.y - unit.y);
      let nx = targetUnit.x, ny = targetUnit.y, slammed = false;
      for (let i = 0; i < 2; i++) {
        const tx = nx + dx, ty = ny + dy;
        if (!inBounds(tx, ty) || terrainAt(state, tx, ty).move >= 99 || unitAt(state, tx, ty)) { slammed = true; break; }
        nx = tx; ny = ty;
      }
      targetUnit.x = nx; targetUnit.y = ny;
      const intoLava = terrainAt(state, nx, ny).hazard;
      applyDamage(state, targetUnit, 3 + (slammed ? 6 : 0) + (intoLava ? 4 : 0), unit, events);
      if (slammed && targetUnit.alive) { targetUnit.status.stun = 1; log(state, `${targetUnit.name} slams into the rampart — stunned!`, 'kill'); }
      if (intoLava) log(state, `${targetUnit.name} lands in the emberflow!`, 'kill');
      break;
    }
    case 'pin': events.push(...resolveAttack(state, unit, targetUnit, { range: ability.range, dmgMul: ability.dmgMul, onHit: t => { t.status.pin = 1; log(state, `${t.name} is pinned in place.`, 'hero'); } })); break;
    case 'ignite': events.push(...resolveAttack(state, unit, targetUnit, { range: ability.range, dmgMul: ability.dmgMul, onHit: t => { t.status.burn = 3; } })); break;
    case 'blink': {
      const spots = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx, dy]) => ({ x: targetUnit.x + dx, y: targetUnit.y + dy }))
        .filter(p => inBounds(p.x, p.y) && terrainAt(state, p.x, p.y).move < 99 && !unitAt(state, p.x, p.y));
      if (spots.length) { unit.x = spots[0].x; unit.y = spots[0].y; }
      events.push(...resolveAttack(state, unit, targetUnit, { range: [1, 1], dmgMul: ability.dmgMul, critBonus: 25 }));
      break;
    }
    case 'chain': {
      events.push(...resolveAttack(state, unit, targetUnit, { range: ability.range, dmgMul: ability.dmgMul }));
      let from = targetUnit;
      for (let hop = 0; hop < 2; hop++) {
        const next = enemies(state).filter(e => e !== from && dist(e, from) <= 2)
          .sort((a, b) => dist(a, from) - dist(b, from))[0];
        if (!next) break;
        events.push({ type: 'arc', from: from.uid, to: next.uid });
        applyDamage(state, next, Math.max(1, Math.round(unit.atk * 0.6) - next.def), unit, events);
        log(state, `Lightning arcs to ${next.name}!`, 'hero');
        from = next;
      }
      break;
    }
    case 'volley': case 'nova': {
      for (const e of enemies(state).filter(e => Math.abs(e.x - targetTile.x) <= 1 && Math.abs(e.y - targetTile.y) <= 1)) {
        events.push(...resolveAttack(state, unit, e, { range: [0, 99], dmgMul: ability.dmgMul, noCounter: true,
          onHit: ability.id === 'nova' ? t => { t.status.burn = 3; } : null }));
      }
      events.push({ type: 'blast', x: targetTile.x, y: targetTile.y });
      break;
    }
    case 'mend': case 'purify': {
      const amount = ability.heal + healBonus;
      targetUnit.hp = Math.min(targetUnit.maxHp, targetUnit.hp + amount);
      if (ability.id === 'purify') { delete targetUnit.status.burn; delete targetUnit.status.poison; delete targetUnit.status.pin; targetUnit.ward += 8; }
      events.push({ type: 'heal', uid: targetUnit.uid, amount });
      log(state, `${unit.name} restores ${amount} HP to ${targetUnit.name}.`, 'hero');
      break;
    }
  }
  unit.acted = true;
  checkEnd(state);
  return events;
}

// --- Telegraphed enemy intent -------------------------------------------------
// Before the player phase, each enemy commits to a plan: where it will move,
// who it will hit, and the expected damage. The plan is drawn on the board and
// the enemy phase executes it (re-pathing only if the tile got blocked).
export function planIntents(state) {
  state.intents = [];
  const hs = heroes(state);
  if (!hs.length) return state.intents;
  for (const e of enemies(state)) {
    if (e.status.stun) { state.intents.push({ uid: e.uid, kind: 'stunned', text: 'Stunned — loses its turn' }); continue; }
    if (state.map.objective === 'survive' && state.objectiveTile && state.turn >= 4 && !e.flying && e.mov >= dist(e, state.objectiveTile)) {
      // Shrine rushers telegraph the objective grab explicitly.
      const reach = reachableTiles(state, e);
      const tile = reach.get(key(state.objectiveTile.x, state.objectiveTile.y));
      if (tile) { state.intents.push({ uid: e.uid, kind: 'objective', moveTo: { x: tile.x, y: tile.y }, text: 'Will seize the Shrine!' }); continue; }
    }
    const plan = bestEnemyPlan(state, e, hs);
    state.intents.push(plan);
  }
  return state.intents;
}

function bestEnemyPlan(state, e, hs) {
  const reach = e.status.pin ? new Map([[key(e.x, e.y), { x: e.x, y: e.y, cost: 0, path: [{ x: e.x, y: e.y }] }]]) : reachableTiles(state, e);
  let best = null;
  for (const tile of reach.values()) {
    const ghost = { ...e, x: tile.x, y: tile.y };
    for (const h of hs) {
      if (!inRange(ghost, h) || !hasSight(state, ghost, h)) continue;
      const f = forecast(state, ghost, h, { noCounter: true });
      const expected = f.hit / 100 * f.dmg * (1 + f.crit / 100 * 0.6);
      const killBonus = f.dmg >= h.hp ? 40 : 0;
      const counterRisk = f.counter ? f.counter.hit / 100 * f.counter.dmg : 0;
      const score = expected + killBonus - counterRisk * 0.5 - tile.cost * 0.1;
      if (!best || score > best.score) best = { uid: e.uid, kind: 'attack', moveTo: { x: tile.x, y: tile.y }, targetUid: h.uid,
        hit: f.hit, dmg: f.dmg, crit: f.crit, lethal: f.dmg >= h.hp, score,
        text: `→ ${h.name}: ${f.dmg} dmg @ ${f.hit}%${f.dmg >= h.hp ? ' LETHAL' : ''}` };
    }
  }
  if (best) return best;
  // No attack reachable: advance toward the nearest hero (or the shrine).
  const goal = state.map.objective === 'survive' && state.objectiveTile ? state.objectiveTile
    : hs.slice().sort((a, b) => dist(a, e) - dist(b, e))[0];
  let tile = { x: e.x, y: e.y }, bestD = dist(e, goal);
  for (const t of reach.values()) { const d = dist(t, goal); if (d < bestD) { bestD = d; tile = t; } }
  return { uid: e.uid, kind: 'advance', moveTo: { x: tile.x, y: tile.y }, text: `Advances toward ${goal.name || 'the Shrine'}` };
}

// Execution-accurate consequence preview. The enemy phase executes COMMITTED
// plans (move to the telegraphed tile, strike the telegraphed target, re-aim
// only if that target escaped reach) — so the preview simulates exactly that
// resolution on a cloned state, once as-is and once with the hero ghosted
// onto the hovered tile, and diffs the two. Differential-tested against the
// real endPlayerTurn in tests/selftest.mjs.
function simulateCommittedPlans(state, heroMove, mutate) {
  const units = state.units.map(u => ({ ...u, status: { ...u.status }, cooldowns: { ...u.cooldowns } }));
  const sim = { ...state, units, intents: state.intents, log: [] };
  if (heroMove) { const h = units.find(u => u.uid === heroMove.uid); h.x = heroMove.x; h.y = heroMove.y; }
  if (mutate) mutate(units);
  const results = new Map();
  const order = units.filter(u => u.side === 'enemy' && u.alive).sort((a, b) => b.spd - a.spd);
  for (const e of order) {
    const intent = state.intents.find(i => i.uid === e.uid);
    let result = { uid: e.uid, attacks: false, expected: 0, lethal: false, text: intent?.text || 'No plan' };
    if (intent && !e.status.stun) {
      if (intent.moveTo && !e.status.pin) {
        const reach = reachableTiles(sim, e);
        const tile = reach.get(key(intent.moveTo.x, intent.moveTo.y))
          || [...reach.values()].sort((a, b) => dist(a, intent.moveTo) - dist(b, intent.moveTo))[0];
        if (tile) { e.x = tile.x; e.y = tile.y; }
      }
      if (intent.kind === 'objective' && state.objectiveTile && e.x === state.objectiveTile.x && e.y === state.objectiveTile.y) {
        result = { ...result, attacks: true, objective: true, lethal: true, text: 'Seizes the Shrine!' };
      } else if (intent.kind === 'attack') {
        let target = units.find(u => u.uid === intent.targetUid && u.alive);
        if (!target || !inRange(e, target) || !hasSight(sim, e, target)) {
          target = units.filter(u => u.side === 'hero' && u.alive && inRange(e, u) && hasSight(sim, e, u))[0];
        }
        if (target) {
          const f = forecast(sim, e, target, { noCounter: true });
          result = { uid: e.uid, attacks: true, targetUid: target.uid, targetName: target.name,
            hit: f.hit, dmg: f.dmg, expected: f.hit / 100 * f.dmg, lethal: f.dmg >= target.hp,
            text: `→ ${target.name}: ${f.dmg} dmg @ ${f.hit}%` };
        } else {
          result = { ...result, text: 'Plan spoiled — no target in reach' };
        }
      }
    } else if (e.status.stun) result.text = 'Stunned — loses its turn';
    results.set(e.uid, result);
  }
  return results;
}

export function previewConsequence(state, hero, tile) {
  const before = simulateCommittedPlans(state, null);
  const after = simulateCommittedPlans(state, { uid: hero.uid, x: tile.x, y: tile.y });
  const rows = [];
  let spoiled = 0, newLethal = 0, stillLethal = 0, attacksBefore = 0, attacksAfter = 0;
  let expectedBefore = 0, expectedAfter = 0;
  for (const [uid, b] of before) {
    const a = after.get(uid);
    const e = state.units.find(u => u.uid === uid);
    if (!e || !a) continue;
    if (b.attacks) attacksBefore++;
    if (a.attacks) attacksAfter++;
    expectedBefore += b.expected; expectedAfter += a.expected;
    let verdict = null;
    if (b.attacks && !a.attacks) { verdict = 'spoiled'; spoiled++; }
    else if (!b.attacks && a.attacks) verdict = 'new-threat';
    else if (a.attacks && a.lethal && !b.lethal) { verdict = 'worse'; newLethal++; }
    else if (a.attacks && a.lethal && b.lethal) { verdict = 'still-lethal'; stillLethal++; }
    else if (b.attacks && a.attacks && (a.targetUid !== b.targetUid || a.dmg !== b.dmg || a.hit !== b.hit)) verdict = 'changed';
    if (verdict) rows.push({ enemy: e.name, glyph: e.glyph, before: b.text, after: a.text, verdict });
  }
  return { hero: hero.name, tile, rows, spoiled, newLethal, stillLethal,
    attacksBefore, attacksAfter, attacksPrevented: attacksBefore - attacksAfter,
    expectedBefore: Math.round(expectedBefore * 10) / 10, expectedAfter: Math.round(expectedAfter * 10) / 10,
    perEnemy: [...after.values()].map(r => ({ uid: r.uid, attacks: r.attacks, targetUid: r.targetUid || null })) };
}


// Ability consequence preview: same committed-plan simulation, but with the
// ability's tactical effect applied first (pin locks movement, shove relocates
// and may stun, blink repositions the hero, smoke/ward change hit math).
export function previewAbilityConsequence(state, hero, ability, target) {
  const before = simulateCommittedPlans(state, null);
  const after = simulateCommittedPlans(state, null, units => {
    const h = units.find(u => u.uid === hero.uid);
    const t = target ? units.find(u => u.uid === target.uid) : null;
    if (ability.id === 'pin' && t) t.status.pin = 1;
    if (ability.id === 'ignite' && t) t.status.burn = 3;
    if (ability.id === 'smoke') h.status.smoke = 1;
    if (ability.id === 'aegis') { h.ward += 12; h.def += 3; }
    if (ability.id === 'shove' && t) {
      const dx = Math.sign(t.x - h.x), dy = Math.sign(t.y - h.y);
      let nx = t.x, ny = t.y, slammed = false;
      for (let i = 0; i < 2; i++) {
        const tx = nx + dx, ty = ny + dy;
        if (!inBounds(tx, ty) || terrainAt(state, tx, ty).move >= 99 || units.some(u => u.alive && u.x === tx && u.y === ty)) { slammed = true; break; }
        nx = tx; ny = ty;
      }
      t.x = nx; t.y = ny;
      if (slammed) t.status.stun = 1;
    }
    if (ability.id === 'blink' && t) {
      const spot = [[1,0],[-1,0],[0,1],[0,-1]].map(([dx, dy]) => ({ x: t.x + dx, y: t.y + dy }))
        .find(p => inBounds(p.x, p.y) && terrainAt(state, p.x, p.y).move < 99 && !units.some(u => u.alive && u.x === p.x && u.y === p.y));
      if (spot) { h.x = spot.x; h.y = spot.y; }
    }
  });
  const rows = [];
  let spoiled = 0, stillLethal = 0, expectedBefore = 0, expectedAfter = 0, attacksBefore = 0, attacksAfter = 0;
  for (const [uid, b] of before) {
    const a = after.get(uid);
    const e = state.units.find(u => u.uid === uid);
    if (!e || !a) continue;
    if (b.attacks) attacksBefore++;
    if (a.attacks) attacksAfter++;
    expectedBefore += b.expected; expectedAfter += a.expected;
    let verdict = null;
    if (b.attacks && !a.attacks) { verdict = 'spoiled'; spoiled++; }
    else if (!b.attacks && a.attacks) verdict = 'new-threat';
    else if (a.attacks && a.lethal && b.lethal) { verdict = 'still-lethal'; stillLethal++; }
    else if (b.attacks && a.attacks && (a.targetUid !== b.targetUid || a.dmg !== b.dmg || a.hit !== b.hit)) verdict = 'changed';
    if (verdict) rows.push({ enemy: e.name, glyph: e.glyph, before: b.text, after: a.text, verdict });
  }
  return { hero: hero.name, tile: target ? { x: target.x, y: target.y } : { x: hero.x, y: hero.y },
    label: ability.name, rows, spoiled, newLethal: 0, stillLethal,
    attacksBefore, attacksAfter, attacksPrevented: attacksBefore - attacksAfter,
    expectedBefore: Math.round(expectedBefore * 10) / 10, expectedAfter: Math.round(expectedAfter * 10) / 10 };
}

// --- Turn flow -----------------------------------------------------------------
function tickStatuses(state, unit, events) {
  const t = terrainAt(state, unit.x, unit.y);
  if (t.hazard && unit.alive) { applyDamage(state, unit, t.hazard, null, events); log(state, `${unit.name} burns in the emberflow (−${t.hazard}).`, 'hurt'); }
  if (t.heal && unit.alive && unit.hp < unit.maxHp) { unit.hp = Math.min(unit.maxHp, unit.hp + t.heal); log(state, `${t.name} restores ${unit.name} (+${t.heal}).`, 'hero'); }
  if (unit.status.burn && unit.alive) { applyDamage(state, unit, 5, null, events); log(state, `${unit.name} burns (−5).`, 'hurt'); unit.status.burn--; }
  if (unit.status.poison && unit.alive) { applyDamage(state, unit, 3, null, events); log(state, `${unit.name} is poisoned (−3).`, 'hurt'); unit.status.poison--; }
}

export function endPlayerTurn(state) {
  const events = [];
  state.phase = 'enemy';
  // Execute the telegraphed plans, fastest enemy first.
  const order = enemies(state).slice().sort((a, b) => b.spd - a.spd);
  for (const e of order) {
    if (state.over) break;
    if (!e.alive) continue;
    tickStatuses(state, e, events);
    if (!e.alive) continue;
    if (e.status.stun) { delete e.status.stun; log(state, `${e.name} is stunned and loses its turn.`); continue; }
    const intent = state.intents.find(i => i.uid === e.uid);
    if (intent?.moveTo && !e.status.pin) {
      const reach = reachableTiles(state, e);
      const tile = reach.get(key(intent.moveTo.x, intent.moveTo.y))
        || [...reach.values()].sort((a, b) => dist(a, intent.moveTo) - dist(b, intent.moveTo))[0];
      if (tile && (tile.x !== e.x || tile.y !== e.y)) { e.x = tile.x; e.y = tile.y; events.push({ type: 'move', uid: e.uid, x: e.x, y: e.y }); }
    }
    delete e.status.pin;
    if (intent?.kind === 'attack') {
      const target = state.units.find(u => u.uid === intent.targetUid);
      if (target?.alive && inRange(e, target) && hasSight(state, e, target)) {
        events.push(...resolveAttack(state, e, target));
      } else if (target?.alive) {
        // Plan spoiled by your positioning — it picks the best available target.
        const alt = heroes(state).filter(h => inRange(e, h) && hasSight(state, e, h))[0];
        if (alt) events.push(...resolveAttack(state, e, alt));
        else log(state, `${e.name}'s telegraphed attack is spoiled — no target in reach.`, 'hero');
      }
    }
    if (state.map.objective === 'survive' && state.objectiveTile && e.alive && e.x === state.objectiveTile.x && e.y === state.objectiveTile.y) {
      state.over = 'lose'; log(state, `${e.name} defiles the Shrine. The rite breaks.`, 'hurt');
    }
    maybeEnrage(state, events);
  }
  if (!state.over) {
    // Objective clocks.
    if (state.map.objective === 'survive' && state.turn >= state.map.turnLimit) state.over = 'win';
    if (state.map.objective === 'seize' && state.turn >= state.map.turnLimit) { state.over = 'lose'; log(state, 'Dawn passes unlit. The beacon stays dark.', 'hurt'); }
  }
  if (state.over) { checkEnd(state); return events; }
  state.turn++;
  state.phase = 'player';
  // Reinforcement wave, telegraphed in the intent panel the turn before.
  const reinf = state.map.reinforcements;
  if (reinf && state.turn === reinf.turn && !state.reinforced) {
    state.reinforced = true;
    for (const [kind, x, y] of reinf.spawns) {
      if (!unitAt(state, x, y) && terrainAt(state, x, y).move < 99) {
        const u = makeUnit('enemy', { ...ENEMIES[kind], id: kind }, x, y, state.campaign);
        state.units.push(u);
        events.push({ type: 'reinforce', uid: u.uid, x, y });
      }
    }
    log(state, '⚠ Enemy reinforcements arrive at the map edges!', 'hurt');
  }
  for (const h of heroes(state)) {
    tickStatuses(state, h, events);
    h.acted = false; h.moved = false;
    if (h.status.aegis) { h.def -= 3; delete h.status.aegis; }
    delete h.status.smoke;
    for (const id of Object.keys(h.cooldowns)) if (h.cooldowns[id] > 0) h.cooldowns[id]--;
  }
  checkEnd(state);
  planIntents(state);
  log(state, `— Turn ${state.turn}: your move. Enemy intent is telegraphed in red. —`);
  return events;
}

function maybeEnrage(state, events) {
  const boss = enemies(state).find(u => u.boss);
  if (boss && !state.bossEnraged && boss.hp <= boss.maxHp / 2) {
    state.bossEnraged = true; boss.atk += 3; boss.mov += 1;
    log(state, 'THE EMBER WARDEN ENRAGES (+3 ATK) and calls two Ash Husks!', 'hurt');
    events.push({ type: 'enrage', uid: boss.uid });
    for (const [x, y] of [[boss.x - 2, boss.y], [boss.x + 2, boss.y]]) {
      if (inBounds(x, y) && !unitAt(state, x, y) && terrainAt(state, x, y).move < 99)
        state.units.push(makeUnit('enemy', { ...ENEMIES.husk, id: 'husk' }, x, y, state.campaign));
    }
  }
}
// Boss damage from the player can also trip the enrage; UI calls this after acts.
export function afterPlayerAction(state) { const ev = []; maybeEnrage(state, ev); checkEnd(state); return ev; }

// --- Scoring -------------------------------------------------------------------
export function mapRank(state) {
  const par = state.map.par;
  let score = 1000 - Math.max(0, state.turn - par) * 90 - state.stats.heroKos * 220
    + heroes(state).reduce((s, h) => s + h.hp, 0) * 2 + state.stats.kos * 25;
  if (state.over !== 'win') score = Math.min(score, 300);
  const rank = score >= 1250 ? 'S' : score >= 1000 ? 'A' : score >= 750 ? 'B' : 'C';
  return { score: Math.max(0, score), rank, par };
}
export function finishMap(state) {
  const { score, rank } = mapRank(state);
  state.campaign.score += score;
  state.campaign.ranks.push(rank);
  for (const h of state.units.filter(u => u.side === 'hero' && !u.alive)) {
    state.campaign.scars[h.kind] = (state.campaign.scars[h.kind] || 0) + 1;
    state.campaign.fallen.push(h.name);
  }
  return { score, rank };
}
export function draftChoices(campaign) {
  const rng = makeRng(campaign.seed + campaign.mapIndex * 131 + campaign.upgrades.length * 17);
  const pool = UPGRADES.filter(u => !campaign.upgrades.includes(u.id));
  const picks = [];
  while (picks.length < 3 && pool.length) picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  return picks;
}

// --- Autopilot (self-test + demo): a greedy hero AI using the same forecast ---
export function autopilotTurn(state) {
  const events = [];
  for (const h of heroes(state).slice().sort((a, b) => b.spd - a.spd)) {
    if (state.over || !h.alive || h.acted) continue;
    // Shrine defence: the closest hero plants herself on the shrine tile —
    // a foe cannot seize a tile a hero is standing on.
    if (state.map.objective === 'survive' && state.objectiveTile && h.x === state.objectiveTile.x && h.y === state.objectiveTile.y) {
      h.acted = true; continue; // the shrine-keeper holds the tile, full stop
    }
    if (state.map.objective === 'survive' && state.objectiveTile
        && !heroes(state).some(a => a.x === state.objectiveTile.x && a.y === state.objectiveTile.y)) {
      const reach0 = reachableTiles(state, h);
      const shrineTile = reach0.get(key(state.objectiveTile.x, state.objectiveTile.y));
      const closest = heroes(state).slice().sort((a, b) => dist(a, state.objectiveTile) - dist(b, state.objectiveTile))[0];
      if (shrineTile && closest === h) { moveUnit(state, h, shrineTile); h.acted = true; continue; }
    }
    // Area abilities when two or more foes cluster inside the 3×3.
    const aoe = h.abilities.find(a => a.kind === 'tile' && abilityReady(state, h, a));
    if (aoe) {
      let bestTile = null, bestCount = 1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (dist(h, { x, y }) < aoe.range[0] || dist(h, { x, y }) > aoe.range[1]) continue;
        const count = enemies(state).filter(e => Math.abs(e.x - x) <= 1 && Math.abs(e.y - y) <= 1).length;
        if (count > bestCount) { bestCount = count; bestTile = { x, y }; }
      }
      if (bestTile) { events.push(...useAbility(state, h, aoe, bestTile, null)); afterPlayerAction(state); continue; }
    }
    // Defensive self-abilities when the telegraph says this hero is the target.
    const threatened = state.intents.some(i => i.targetUid === h.uid && (i.lethal || (i.dmg || 0) >= h.hp * 0.45));
    const selfDef = h.abilities.find(a => (a.id === 'aegis' || a.id === 'smoke') && abilityReady(state, h, a));
    if (threatened && selfDef) { events.push(...useAbility(state, h, selfDef, null, null)); continue; }
    // Medic first: heal the most wounded ally in reach of a move.
    if (h.kind === 'medic') {
      const wounded = heroes(state).filter(a => a.hp < a.maxHp - 6).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      const mend = h.abilities[0];
      if (wounded && abilityReady(state, h, mend)) {
        const reach = reachableTiles(state, h);
        const spot = [...reach.values()].find(t => dist(t, wounded) <= 3);
        if (spot) { moveUnit(state, h, spot); events.push(...useAbility(state, h, mend, null, wounded)); continue; }
      }
    }
    // Best (tile, target) by expected damage + kill bonus − telegraphed risk.
    const reach = reachableTiles(state, h);
    let best = null;
    for (const tile of reach.values()) {
      const ghost = { ...h, x: tile.x, y: tile.y };
      for (const e of enemies(state)) {
        if (!inRange(ghost, e) || !hasSight(state, ghost, e)) continue;
        const f = forecast(state, ghost, e);
        const risk = state.intents.filter(i => i.targetUid === h.uid).reduce((s, i) => s + (i.dmg || 0) * (i.hit || 0) / 100, 0);
        const score = f.hit / 100 * f.dmg + (f.dmg >= e.hp ? 30 : 0) - risk * 0.4 + (terrainAt(state, tile.x, tile.y).cover ? 2 : 0);
        if (!best || score > best.score) best = { tile, target: e, score };
      }
    }
    if (best) {
      moveUnit(state, h, best.tile);
      if (!state.over) events.push(...resolveAttack(state, h, best.target));
      h.acted = true;
    } else {
      // Advance toward the objective / nearest enemy, preferring cover.
      const goal = state.map.objective === 'seize' && state.objectiveTile ? state.objectiveTile
        : enemies(state).slice().sort((a, b) => dist(a, h) - dist(b, h))[0] || state.objectiveTile || h;
      const tile = [...reach.values()].sort((a, b) =>
        (dist(a, goal) - (terrainAt(state, a.x, a.y).cover ? 0.6 : 0)) - (dist(b, goal) - (terrainAt(state, b.x, b.y).cover ? 0.6 : 0)))[0];
      if (tile) moveUnit(state, h, tile);
      h.acted = true;
    }
    afterPlayerAction(state);
    if (state.over) break;
  }
  return events;
}

export function simulate(campaign, mapIndex, { idle = false, maxTurns = 40 } = {}) {
  const state = startMap(campaign, mapIndex);
  let guard = 0;
  while (!state.over && guard++ < maxTurns) {
    if (!idle) autopilotTurn(state);
    if (state.over) break;
    endPlayerTurn(state);
  }
  return state;
}
