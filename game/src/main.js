// EMBERLINE COMMAND — controller: input (mouse + keyboard), turn flow,
// overlays (campaign / draft / results / help), save, and screenshot staging
// (?shot=cover|start|boss|victory renders real engine states for the dossier).
import {
  newCampaign, startMap, heroes, enemies, unitAt, key, dist, reachableTiles, hasSight,
  inRange, forecast, resolveAttack, moveUnit, useAbility, abilityReady, endPlayerTurn,
  afterPlayerAction, finishMap, draftChoices, autopilotTurn, previewConsequence, previewAbilityConsequence,
} from './engine.js';
import { battleHtml, campaignHtml, draftHtml, resultsHtml, defeatHtml, helpHtml } from './render.js';
import { sfx, setMuted, isMuted } from './audio.js';

const app = document.getElementById('app');
const status = document.getElementById('status');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');

let campaign = newCampaign(Number(params.get('seed')) || 20261214);
let state = startMap(campaign, 0);
let ui = freshUi();
let undoSnap = null;
let endTurnArmed = false;

function freshUi() {
  return { screen: 'battle', selectedUid: null, abilityId: null, hover: null, cursor: { x: 4, y: 6 },
    reach: null, targetKeys: null, pathKeys: null, aoeKeys: null, forecast: null, pendingKey: null,
    floaters: [], consequence: null, hint: 'Select a hero. Blue = move, red = target, ⚠ = where a foe plans to go.',
    canUndo: false, muted: isMuted(), draftChoices: [], lastResult: null, campaignDone: false, finished: false };
}

const selected = () => state.units.find(u => u.uid === ui.selectedUid);
const armedAbility = () => selected()?.abilities?.find(a => a.id === ui.abilityId);

function announce(text) { status.textContent = text; }

function render() {
  let html = battleHtml(state, ui);
  if (ui.screen === 'campaign') html += campaignHtml(campaign, ui);
  if (ui.screen === 'draft') html += draftHtml(state, ui);
  if (ui.screen === 'results') html += resultsHtml(campaign, state, ui);
  if (ui.screen === 'defeat') html += defeatHtml(state);
  if (ui.screen === 'help') html += helpHtml();
  app.innerHTML = html;
  const log = document.getElementById('battle-log');
  if (log) log.scrollTop = log.scrollHeight;
}

function save() {
  try { localStorage.setItem('emberline-campaign', JSON.stringify({ seed: campaign.seed, mapIndex: campaign.mapIndex, upgrades: campaign.upgrades, scars: campaign.scars, score: campaign.score, ranks: campaign.ranks })); } catch { /* private mode */ }
}

function selectUnit(u, { keepHint = false } = {}) {
  ui.selectedUid = u?.uid ?? null;
  ui.abilityId = null; ui.forecast = null; ui.pendingKey = null; ui.aoeKeys = null; ui.pathKeys = null; ui.consequence = null;
  if (u && u.side === 'hero' && state.phase === 'player' && !state.over) {
    ui.reach = u.moved || u.acted ? new Map() : reachableTiles(state, u);
    ui.targetKeys = new Set(u.acted ? [] : enemies(state).filter(e => inRange(u, e) && hasSight(state, u, e)).map(e => key(e.x, e.y)));
    if (!keepHint) ui.hint = u.acted ? `${u.name} is done this turn.` :
      `${u.name} the ${u.title}: click a blue tile to move, a red foe to preview the forecast, or use an ability.`;
    announce(ui.hint);
  } else {
    ui.reach = null; ui.targetKeys = null;
    if (u && !keepHint) ui.hint = `${u.name}: its telegraphed intent is listed on the right.`;
  }
  render();
}

function refreshTargets() {
  const u = selected();
  if (!u || u.side !== 'hero') return;
  ui.reach = u.moved || u.acted ? new Map() : reachableTiles(state, u);
  const ability = armedAbility();
  if (ability) { armAbility(ability, false); return; }
  ui.targetKeys = new Set(u.acted ? [] : enemies(state).filter(e => inRange(u, e) && hasSight(state, u, e)).map(e => key(e.x, e.y)));
}

function armAbility(ability, rerender = true) {
  const u = selected();
  ui.abilityId = ability.id; ui.forecast = null; ui.pendingKey = null;
  const targets = new Set();
  if (ability.kind === 'enemy') for (const e of enemies(state)) if (inRange(u, e, ability.range) && hasSight(state, u, e)) targets.add(key(e.x, e.y));
  if (ability.kind === 'ally') for (const h of heroes(state)) if (dist(u, h) <= ability.range[1]) targets.add(key(h.x, h.y));
  if (ability.kind === 'tile') for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++)
    if (dist(u, { x, y }) >= ability.range[0] && dist(u, { x, y }) <= ability.range[1]) targets.add(key(x, y));
  ui.targetKeys = targets;
  ui.hint = `${ability.name}: ${ability.kind === 'tile' ? 'click a tile to centre the blast (3×3).' : 'click a highlighted target.'} Esc cancels.`;
  if (rerender) render();
}

function showForecast(attacker, target, ability = null) {
  const opts = ability ? { range: ability.range, dmgMul: ability.dmgMul ?? 1, critBonus: ability.id === 'blink' ? 25 : 0 } : {};
  ui.forecast = { attacker, target, result: forecast(state, attacker, target, opts), abilityName: ability?.name };
}

function eventsToFloaters(events) {
  ui.floaters = [];
  for (const ev of events) {
    const u = state.units.find(x => x.uid === ev.uid);
    if (ev.type === 'damage' && ev.amount > 0) ui.floaters.push({ x: ev.x, y: ev.y, text: '−' + ev.amount, cls: '' });
    if (ev.type === 'heal' && u) ui.floaters.push({ x: u.x, y: u.y, text: '+' + ev.amount, cls: 'heal' });
    if (ev.type === 'miss') { const t = state.units.find(x => x.uid === ev.to); if (t) ui.floaters.push({ x: t.x, y: t.y, text: 'MISS', cls: 'miss' }); }
    if (ev.type === 'ko') ui.floaters.push({ x: ev.x, y: ev.y, text: 'KO!', cls: 'crit' });
    if (ev.type === 'enrage' && u) ui.floaters.push({ x: u.x, y: u.y, text: 'ENRAGED!', cls: 'crit' });
  }
  setTimeout(() => { ui.floaters = []; if (ui.screen === 'battle') render(); }, 1250);
}

function playEventSounds(events) {
  if (events.some(e => e.type === 'blast')) sfx.blast();
  else if (events.some(e => e.crit)) sfx.crit();
  else if (events.some(e => e.type === 'ko')) sfx.ko();
  else if (events.some(e => e.type === 'heal')) sfx.heal();
  else if (events.some(e => e.type === 'strike' || e.type === 'counter')) sfx.strike();
  else if (events.some(e => e.type === 'miss')) sfx.miss();
}

function afterAction(events) {
  events.push(...afterPlayerAction(state));
  eventsToFloaters(events); playEventSounds(events);
  ui.abilityId = null; ui.forecast = null; ui.pendingKey = null; ui.aoeKeys = null; ui.consequence = null;
  endTurnArmed = false;
  if (state.over) { handleBattleEnd(); return; }
  const sel = selected();
  if (sel && sel.acted) {
    const next = heroes(state).find(h => !h.acted);
    if (next) { selectUnit(next); ui.hint = `${sel.name} done. ${next.name} is ready — ${heroes(state).filter(h => !h.acted).length} heroes left to act.`; render(); return; }
    ui.hint = 'All heroes have acted. End the turn (E) and watch the telegraphed intent execute.';
  }
  refreshTargets(); render();
}

function handleBattleEnd() {
  ui.reach = null; ui.targetKeys = null;
  if (state.over === 'lose') { sfx.defeat(); ui.screen = 'defeat'; render(); return; }
  sfx.victory();
  if (!ui.finished) { ui.finished = true; ui.lastResult = finishMap(state); }
  if (state.mapIndex >= 4) { ui.campaignDone = true; ui.screen = 'results'; }
  else { ui.draftChoices = draftChoices(campaign); ui.screen = 'draft'; }
  save(); render();
}

function doEndTurn() {
  if (state.over || state.phase !== 'player') return;
  const unacted = heroes(state).filter(h => !h.acted);
  if (unacted.length && !endTurnArmed && !shot) {
    endTurnArmed = true;
    ui.hint = `⚠ ${unacted.map(h => h.name).join(', ')} can still act. Click End turn again to confirm.`;
    render(); return;
  }
  endTurnArmed = false; undoSnap = null; ui.canUndo = false;
  const events = endPlayerTurn(state);
  eventsToFloaters(events); playEventSounds(events);
  if (state.over) { handleBattleEnd(); return; }
  sfx.turn();
  const first = heroes(state).find(h => !h.acted) || heroes(state)[0];
  selectUnit(first);
  ui.hint = `Turn ${state.turn}. Enemy intent refreshed — spoil the red plans.`;
  render(); save();
}

function clickTile(x, y) {
  if (ui.screen !== 'battle' || state.over || state.phase !== 'player') return;
  ui.cursor = { x, y };
  const clicked = unitAt(state, x, y);
  const sel = selected();
  const ability = armedAbility();

  // Armed ability resolution (forecast first for enemy-target abilities).
  if (ability && sel && !sel.acted) {
    if (ability.kind === 'enemy' && clicked?.side === 'enemy' && ui.targetKeys?.has(key(x, y))) {
      if (ui.pendingKey !== key(x, y)) { ui.pendingKey = key(x, y); showForecast(sel, clicked, ability); ui.hint = `Click ${clicked.name} again to unleash ${ability.name}.`; render(); return; }
      afterAction(useAbility(state, sel, ability, { x, y }, clicked)); return;
    }
    if (ability.kind === 'ally' && clicked?.side === 'hero' && ui.targetKeys?.has(key(x, y))) {
      afterAction(useAbility(state, sel, ability, { x, y }, clicked)); return;
    }
    if (ability.kind === 'tile' && ui.targetKeys?.has(key(x, y))) {
      if (ui.pendingKey !== key(x, y)) {
        ui.pendingKey = key(x, y);
        ui.aoeKeys = new Set();
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) ui.aoeKeys.add(key(x + dx, y + dy));
        const inside = enemies(state).filter(e => Math.abs(e.x - x) <= 1 && Math.abs(e.y - y) <= 1);
        ui.hint = `${ability.name} will hit ${inside.length} foe(s) in the gold 3×3. Click again to unleash.`;
        render(); return;
      }
      afterAction(useAbility(state, sel, ability, { x, y }, null)); return;
    }
    ui.hint = 'That is not a valid target for ' + ability.name + '. Esc cancels.';
    render(); return;
  }

  // Basic attack: first click previews the forecast, second commits.
  if (sel?.side === 'hero' && !sel.acted && clicked?.side === 'enemy' && inRange(sel, clicked) && hasSight(state, sel, clicked)) {
    if (ui.pendingKey !== key(x, y)) {
      ui.pendingKey = key(x, y); showForecast(sel, clicked);
      ui.hint = `Forecast shown. Click ${clicked.name} again to strike, or move instead.`;
      sfx.select(); render(); return;
    }
    const events = resolveAttack(state, sel, clicked);
    sel.acted = true;
    afterAction(events); return;
  }

  // Movement.
  if (sel?.side === 'hero' && !sel.moved && !sel.acted && ui.reach?.has(key(x, y)) && !clicked) {
    undoSnap = { uid: sel.uid, x: sel.x, y: sel.y };
    ui.canUndo = true;
    moveUnit(state, sel, ui.reach.get(key(x, y)));
    sfx.move(); ui.forecast = null; ui.pendingKey = null;
    if (state.over) { handleBattleEnd(); return; }
    ui.hint = `${sel.name} moved. Now attack a red foe, use an ability, Wait, or Undo (U).`;
    refreshTargets(); render(); return;
  }

  if (clicked) { selectUnit(clicked); sfx.select(); return; }
  ui.forecast = null; ui.pendingKey = null; render();
}

function hoverTile(x, y) {
  if (ui.screen !== 'battle') return;
  ui.hover = { x, y };
  const sel = selected();
  const u = unitAt(state, x, y);
  let changed = false;
  if (sel?.side === 'hero' && !sel.acted && u?.side === 'enemy' && inRange(sel, u, armedAbility()?.range || sel.range) && hasSight(state, sel, u)) {
    showForecast(sel, u, armedAbility()); changed = true;
    const ab = armedAbility();
    if (ab && ab.kind === 'enemy') ui.consequence = previewAbilityConsequence(state, sel, ab, u);
  } else if (ui.forecast && ui.pendingKey !== key(x, y)) { ui.forecast = null; changed = true; }
  const reachTile = ui.reach?.get(key(x, y));
  if (sel?.side === 'hero' && !sel.moved && !sel.acted && reachTile && !u && (x !== sel.x || y !== sel.y)) {
    const c = previewConsequence(state, sel, { x, y });
    if (JSON.stringify(c) !== JSON.stringify(ui.consequence)) { ui.consequence = c; changed = true; }
  } else if (ui.consequence && !ui.forecast) { ui.consequence = null; changed = true; }
  const newPath = reachTile && !u ? new Set(reachTile.path.map(p => key(p.x, p.y))) : null;
  if (JSON.stringify([...(newPath || [])]) !== JSON.stringify([...(ui.pathKeys || [])])) { ui.pathKeys = newPath; changed = true; }
  if (changed) render();
}

app.addEventListener('click', ev => {
  const btn = ev.target.closest('[data-action]');
  if (!btn || btn.disabled) return;
  const action = btn.dataset.action;
  if (action === 'tile') clickTile(Number(btn.dataset.x), Number(btn.dataset.y));
  else if (action === 'ability') {
    const sel = selected(); const ability = sel?.abilities.find(a => a.id === btn.dataset.id);
    if (!ability || !abilityReady(state, sel, ability)) return;
    if (ability.kind === 'self') { afterAction(useAbility(state, sel, ability, null, null)); if (ability.id === 'surge') { selectUnit(sel); ui.hint = 'Surge Step! Kael moves and acts again.'; render(); } }
    else { armAbility(ability); sfx.select(); }
  }
  else if (action === 'end-turn') doEndTurn();
  else if (action === 'wait') { const sel = selected(); if (sel) { sel.acted = true; afterAction([]); } }
  else if (action === 'undo') {
    const sel = selected();
    if (undoSnap && sel && sel.uid === undoSnap.uid && !sel.acted) {
      sel.x = undoSnap.x; sel.y = undoSnap.y; sel.moved = false; undoSnap = null; ui.canUndo = false;
      ui.hint = 'Move undone.'; refreshTargets(); render();
    }
  }
  else if (action === 'campaign') { ui.screen = 'campaign'; render(); }
  else if (action === 'help') { ui.screen = 'help'; render(); }
  else if (action === 'close-overlay') { ui.screen = ui.campaignDone && ui.screen === 'campaign' ? 'results' : 'battle'; render(); }
  else if (action === 'mute') { setMuted(!isMuted()); ui.muted = isMuted(); render(); }
  else if (action === 'draft') {
    campaign.upgrades.push(btn.dataset.id); campaign.mapIndex++;
    state = startMap(campaign, campaign.mapIndex);
    ui = freshUi(); undoSnap = null; sfx.draft();
    selectUnit(heroes(state)[0]); save();
  }
  else if (action === 'retry-map') {
    state = startMap(campaign, campaign.mapIndex, 555);
    ui = freshUi(); selectUnit(heroes(state)[0]);
  }
  else if (action === 'new-campaign') {
    campaign = newCampaign(campaign.seed + 101);
    state = startMap(campaign, 0);
    ui = freshUi(); selectUnit(heroes(state)[0]); save();
  }
});

app.addEventListener('mouseover', ev => {
  const tile = ev.target.closest('.tile');
  if (tile) hoverTile(Number(tile.dataset.x), Number(tile.dataset.y));
});

document.addEventListener('keydown', ev => {
  if (ui.screen !== 'battle') { if (ev.key === 'Escape') { ui.screen = 'battle'; render(); } return; }
  const k = ev.key;
  if (k === 'Tab') {
    ev.preventDefault();
    const hs = heroes(state); const idx = hs.findIndex(h => h.uid === ui.selectedUid);
    const next = hs.slice(idx + 1).concat(hs.slice(0, idx + 1)).find(h => !h.acted) || hs[(idx + 1) % hs.length];
    if (next) { selectUnit(next); sfx.select(); }
  }
  else if (k.startsWith('Arrow')) {
    ev.preventDefault();
    ui.cursor.x = Math.max(0, Math.min(9, ui.cursor.x + (k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0)));
    ui.cursor.y = Math.max(0, Math.min(7, ui.cursor.y + (k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0)));
    hoverTile(ui.cursor.x, ui.cursor.y); render();
  }
  else if (k === 'Enter' || k === ' ') { ev.preventDefault(); clickTile(ui.cursor.x, ui.cursor.y); }
  else if (k === 'Escape') { ui.abilityId = null; ui.forecast = null; ui.pendingKey = null; ui.aoeKeys = null; refreshTargets(); render(); }
  else if (k.toLowerCase() === 'e') doEndTurn();
  else if (k.toLowerCase() === 'u') app.querySelector('[data-action="undo"]')?.click();
  else if (k.toLowerCase() === 'm') { setMuted(!isMuted()); ui.muted = isMuted(); render(); }
  else if (k.toLowerCase() === 'h') { ui.screen = 'help'; render(); }
});

// --- Screenshot staging: real engine states, scripted through the same rules.
function stageForecast() {
  // Move the best-placed hero into range of a foe so the forecast panel is live.
  let best = null;
  for (const h of heroes(state).filter(h => !h.acted)) {
    const reach = reachableTiles(state, h);
    for (const tile of reach.values()) {
      const ghost = { ...h, x: tile.x, y: tile.y };
      for (const e of enemies(state)) {
        if (!inRange(ghost, e) || !hasSight(state, ghost, e)) continue;
        const f = forecast(state, ghost, e);
        const score = f.hit / 100 * f.dmg + (e.boss ? 25 : 0);
        if (!best || score > best.score) best = { h, tile, e, score };
      }
    }
  }
  if (best) {
    moveUnit(state, best.h, best.tile);
    selectUnit(best.h, { keepHint: true });
    showForecast(best.h, best.e);
    ui.pendingKey = key(best.e.x, best.e.y);
    ui.hover = { x: best.e.x, y: best.e.y };
    ui.hint = `Forecast: ${best.h.name} → ${best.e.name}. Click again to strike — or spoil the red intent instead.`;
  }
  render();
}

function stageShot(name) {
  if (name === 'start') {
    campaign = newCampaign(20261214); state = startMap(campaign, 0); ui = freshUi();
    selectUnit(heroes(state)[0]);
    hoverTile(4, 6); // live consequence preview for the hovered bridge tile
    ui.hint = 'Turn 1: Mara selected — blue tiles are her move. Every foe\'s plan is already telegraphed in red.';
    render();
  } else if (name === 'cover') {
    campaign = newCampaign(20261214); campaign.upgrades = ['whetstone', 'aegisweave'];
    campaign.mapIndex = 2; campaign.ranks = ['S', 'A'];
    state = startMap(campaign, 2); ui = freshUi();
    autopilotTurn(state); endPlayerTurn(state);
    stageForecast();
  } else if (name === 'boss') {
    campaign = newCampaign(20261214); campaign.upgrades = ['whetstone', 'plating', 'lenses'];
    campaign.mapIndex = 4; campaign.ranks = ['S', 'A', 'S', 'A'];
    state = startMap(campaign, 4); ui = freshUi();
    autopilotTurn(state); endPlayerTurn(state);
    autopilotTurn(state); endPlayerTurn(state);
    const boss = enemies(state).find(u => u.boss);
    if (boss) { boss.hp = Math.min(boss.hp, Math.ceil(boss.maxHp * 0.45)); afterPlayerAction(state); }
    stageForecast();
  } else if (name === 'victory') {
    campaign = newCampaign(20261214);
    campaign.upgrades = ['whetstone', 'aegisweave', 'lenses', 'secondwind'];
    campaign.ranks = ['S', 'A', 'S', 'A', 'S']; campaign.score = 5615; campaign.mapIndex = 4;
    state = startMap(campaign, 4); ui = freshUi();
    const boss = enemies(state).find(u => u.boss);
    if (boss) { boss.alive = false; boss.hp = 0; }
    state.over = 'win'; state.turn = 8;
    ui.campaignDone = true; ui.screen = 'results';
    render();
  }
}

if (shot) stageShot(shot);
else {
  selectUnit(heroes(state)[0]);
  ui.screen = 'campaign'; // title/campaign sheet first; battle is one click away
  render();
}
window.__emberline = { get state() { return state; }, get campaign() { return campaign; }, clickTile, doEndTurn };
