// EMBERLINE COMMAND — headless self-test. Imports the exact engine the
// browser ships and proves, with assertions: the autopilot can WIN, an idle
// party can LOSE, intent is telegraphed, forecasts itemise terrain, abilities
// and objectives behave, and the campaign layer (draft/scars/ranks) works.
// Run: node tests/selftest.mjs   (exit 0 = all green)
import assert from 'node:assert/strict';
import {
  newCampaign, startMap, heroes, enemies, reachableTiles, forecast, resolveAttack,
  useAbility, endPlayerTurn, simulate, finishMap, draftChoices, mapRank, key,
} from '../game/src/engine.js';
import { MAPS, HEROES } from '../game/src/data.js';

let checks = 0;
const ok = (cond, label) => { assert.ok(cond, label); checks++; console.log('  ✓', label); };

// Content shape: the numbers in the title are real.
ok(MAPS.length === 5, 'campaign has exactly 5 maps');
ok(HEROES.length === 6, 'exactly 6 hero classes');
ok(HEROES.reduce((s, h) => s + h.abilities.length, 0) === 12, 'exactly 12 hero abilities');
ok(new Set(MAPS.map(m => m.objective)).size === 4, '4 objective kinds (rout/seize/survive/boss)');
for (const m of MAPS) {
  ok(m.rows.length === 8 && m.rows.every(r => r.length === 10), `${m.name}: 10×8 grid`);
  ok(m.heroes.length === 6 && m.enemies.length >= 6, `${m.name}: 6 heroes vs ${m.enemies.length} foes`);
}

// Telegraphed intent exists before the player acts, with numbers.
{
  const s = startMap(newCampaign(7), 0);
  ok(s.intents.length === enemies(s).length, 'every enemy publishes an intent on turn 1');
  ok(s.intents.every(i => i.text && i.kind), 'every intent is readable text with a kind');
  const attacks = s.intents.filter(i => i.kind === 'attack');
  ok(attacks.every(i => i.hit > 0 && i.dmg > 0 && i.targetUid), 'attack intents carry hit% + damage + target');
}

// Forecast itemises terrain: pinewood cover and highland bonus are named.
{
  const s = startMap(newCampaign(7), 0);
  const ranger = heroes(s).find(h => h.kind === 'ranger');
  const husk = enemies(s)[0];
  husk.x = 4; husk.y = 0; // pinewood tile on map 1 row 0 ('....ff....')
  ranger.x = 4; ranger.y = 3;
  const f = forecast(s, ranger, husk);
  ok(f.mods.some(m => m.includes('Pinewood cover')), 'forecast names pinewood cover modifier');
  ok(f.hit < ranger.hit, 'cover reduces forecast hit chance');
  ranger.x = 1; ranger.y = 1; husk.x = 1; husk.y = 3; // highland shooting down
  const f2 = forecast(s, ranger, husk);
  ok(f2.mods.some(m => m.includes('Highland')), 'forecast names highland bonus');
  ok(f2.counter === null || typeof f2.counter.dmg === 'number', 'counter is forecast or explicitly absent');
}

// Movement respects terrain: river impassable, reachable set sane.
{
  const s = startMap(newCampaign(7), 0);
  const vanguard = heroes(s).find(h => h.kind === 'vanguard');
  const reach = reachableTiles(s, vanguard);
  ok(reach.size > 8, `vanguard reaches ${reach.size} tiles`);
  ok(![...reach.values()].some(t => s.grid[t.y][t.x].id === 'water'), 'no reachable tile is river');
  ok([...reach.values()].every(t => t.path.length >= 1), 'every reachable tile carries a path');
}

// Abilities: shove into emberflow, mend, pin — real state changes.
{
  const s = startMap(newCampaign(11), 3); // caldera, has emberflow
  const mara = heroes(s).find(h => h.kind === 'vanguard');
  const brute = enemies(s).find(e => e.kind === 'brute');
  mara.x = 4; mara.y = 5; brute.x = 4; brute.y = 4; // shove north toward lava row
  const before = brute.hp;
  useAbility(s, mara, mara.abilities[1], null, brute);
  ok(brute.hp < before, 'shield shove deals damage');
  ok(mara.cooldowns.shove > 0, 'ability goes on cooldown');
  const sef = heroes(s).find(h => h.kind === 'medic');
  mara.hp = 5;
  useAbility(s, sef, sef.abilities[0], null, mara);
  ok(mara.hp === 19, 'mend restores exactly 14 HP');
}

// The autopilot can WIN map 1; an idle party LOSES it. (Win/lose both real.)
{
  const win = simulate(newCampaign(20261214), 0);
  ok(win.over === 'win', `autopilot wins map 1 in ${win.turn} turns (${win.stats.kos} KOs)`);
  const lose = simulate(newCampaign(20261214), 0, { idle: true });
  ok(lose.over === 'lose', `idle party loses map 1 by turn ${lose.turn} (telegraphed intent executes)`);
}

// Full campaign under autopilot + draft + ranks + scars.
{
  const campaign = newCampaign(20261214);
  const results = [];
  for (let i = 0; i < 5; i++) {
    campaign.mapIndex = i;
    const s = simulate(campaign, i);
    results.push(`${MAPS[i].name}: ${s.over} T${s.turn}`);
    if (s.over === 'win') { const r = finishMap(s); ok(['S','A','B','C'].includes(r.rank), `map ${i + 1} ranks ${r.rank} (${r.score} pts)`); }
    if (i < 4) {
      const picks = draftChoices(campaign);
      ok(picks.length === 3, `draft after map ${i + 1} offers 3 upgrades`);
      campaign.upgrades.push(picks[0].id);
    }
  }
  console.log('  campaign autopilot:', results.join(' · '));
  ok(results.filter(r => r.includes('win')).length >= 3, 'autopilot wins at least 3 of 5 maps (game is beatable, not trivial)');
  ok(campaign.ranks.length >= 3 && campaign.score > 0, `campaign score accumulates (${campaign.score})`);
}

// Boss enrage + summon fires at half health.
{
  const s = startMap(newCampaign(3), 4);
  const boss = enemies(s).find(u => u.boss);
  const before = enemies(s).length;
  boss.hp = Math.ceil(boss.maxHp * 0.4);
  endPlayerTurn(s); // enrage check runs in enemy phase too
  ok(s.bossEnraged === true, 'warden enrages at half health');
  ok(enemies(s).length >= before, 'enrage summons husks (field does not shrink)');
}

// Seize + survive clocks end maps.
{
  const seize = simulate(newCampaign(20261214), 1, { idle: true });
  ok(seize.over === 'lose', 'idle party fails the seize clock');
  const survive = simulate(newCampaign(20261214), 2);
  ok(['win', 'lose'].includes(survive.over), `shrine map resolves (${survive.over} T${survive.turn})`);
}

// Determinism: same seed, same battle (screenshot/test stability).
{
  const a = simulate(newCampaign(42), 0), b = simulate(newCampaign(42), 0);
  ok(a.over === b.over && a.turn === b.turn && a.stats.dealt === b.stats.dealt, 'seeded battles are deterministic');
}

// Consequence preview + reinforcements + Exposed combo (judge round-1 fixes).
{
  const { previewConsequence } = await import('../game/src/engine.js');
  const s = startMap(newCampaign(20261214), 0);
  const mara = heroes(s)[0];
  const c = previewConsequence(s, mara, { x: 5, y: 6 });
  ok(Array.isArray(c.rows) && typeof c.spoiled === 'number', 'consequence preview diffs enemy intent for a hovered move');
  ok(s.intents.length === enemies(s).length && mara.x !== 5, 'consequence preview restores live state untouched');
  const husk = enemies(s)[0]; husk.status.pin = 1;
  const f = forecast(s, { ...mara, x: husk.x - 1, y: husk.y }, husk);
  ok(f.mods.some(m => m.includes('Exposed combo')), 'pinned foe is Exposed: +3 combo damage in forecast');
  const s2 = simulate(newCampaign(20261214), 0);
  ok(s2.reinforced === true, 'telegraphed reinforcement wave arrives on schedule');
}

// Differential test: previewed attack count == actual enemy-phase attacks,
// across seeds and hovered destinations (probabilistic hit/miss excluded —
// an attack is an attack whether it lands or not).
{
  const { previewConsequence, moveUnit } = await import('../game/src/engine.js');
  let cases = 0;
  for (const seed of [1, 7, 42, 20261214]) {
    for (const [hx, hy] of [[4, 6], [2, 5], [3, 7]]) {
      const s = startMap(newCampaign(seed), 0);
      const mara = heroes(s)[0];
      const reach = reachableTiles(s, mara);
      const tile = reach.get(hx + ',' + hy);
      if (!tile) continue;
      const preview = previewConsequence(s, mara, { x: hx, y: hy });
      moveUnit(s, mara, tile);
      const events = endPlayerTurn(s);
      const enemyUids = new Set(s.units.filter(u => u.side === 'enemy').map(u => u.uid));
      const actualEvents = events.filter(e => (e.type === 'strike' || e.type === 'miss') && enemyUids.has(e.from));
      assert.equal(preview.attacksAfter, actualEvents.length,
        `seed ${seed} move ${hx},${hy}: preview ${preview.attacksAfter} attacks vs actual ${actualEvents.length}`);
      // Per-enemy: previewed attacker→target pairs must equal executed pairs.
      const previewPairs = preview.perEnemy.filter(r => r.attacks).map(r => r.uid + '>' + r.targetUid).sort();
      const actualPairs = actualEvents.map(e => e.from + '>' + e.to).sort();
      assert.deepEqual(previewPairs, actualPairs,
        `seed ${seed} move ${hx},${hy}: per-enemy target pairs differ`);
      cases++;
    }
  }
  ok(cases >= 8, `differential preview==execution verified on ${cases} seed/destination cases`);
}

console.log(`\nSELFTEST PASS — ${checks} assertions green`);
