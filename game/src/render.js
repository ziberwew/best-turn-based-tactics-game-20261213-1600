// EMBERLINE COMMAND — rendering. Pure string templates from (state, ui);
// main.js owns input and re-renders after every action. The board is DOM
// buttons, so keyboard focus, screen readers and screenshots all see the
// same crisp war-table.
import { W, H, key, heroes, enemies, unitAt, terrainAt, forecast, abilityReady } from './engine.js';
import { MAPS, HEROES } from './data.js';

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function objectiveText(state) {
  const m = state.map;
  const left = enemies(state).length;
  if (m.objective === 'rout') return `<b>Rout all foes</b> — ${left} remain · par ${m.par} turns`;
  if (m.objective === 'seize') return `<b>Seize the Beacon ☀</b> before turn ${m.turnLimit} ends · par ${m.par}`;
  if (m.objective === 'survive') return `<b>Hold the Shrine ✿</b> — survive to end of turn ${m.turnLimit} (now ${state.turn}/${m.turnLimit})`;
  return `<b>Break the Ember Warden ♚</b> — ${left} foes on the field · par ${m.par} turns`;
}

function statusTags(u) {
  const tags = [];
  if (u.ward > 0) tags.push(`<span class="tag good">✦ ward ${u.ward}</span>`);
  if (u.status.burn) tags.push(`<span class="tag bad">♨ burning ${u.status.burn}</span>`);
  if (u.status.poison) tags.push(`<span class="tag bad">☠ poison ${u.status.poison}</span>`);
  if (u.status.pin) tags.push(`<span class="tag bad">⚓ pinned</span>`);
  if (u.status.stun) tags.push(`<span class="tag bad">✸ stunned</span>`);
  if (u.status.smoke) tags.push(`<span class="tag good">≋ smoke −45</span>`);
  if (u.status.aegis) tags.push(`<span class="tag good">✦ aegis +3 DEF</span>`);
  if (u.scar) tags.push(`<span class="tag bad">scar ×${u.scar}</span>`);
  return tags.length ? `<div class="status-tags">${tags.join('')}</div>` : '';
}

function unitCard(state, u, ui) {
  if (!u) return `<div class="panel unit-card"><h3>Unit</h3><p class="blurb">Select a hero (click, or <span class="kbd">Tab</span> to cycle). Blue tiles are movement, red tiles are targets, ⚠ marks where a foe plans to go.</p></div>`;
  const pct = Math.max(0, Math.round(u.hp / u.maxHp * 100));
  const abilities = u.side === 'hero' ? `<div class="ability-row">${u.abilities.map(a => {
    const ready = abilityReady(state, u, a) && !u.acted && state.phase === 'player' && !state.over;
    const cd = u.cooldowns[a.id] || 0;
    return `<button class="ability ${ui.abilityId === a.id ? 'armed' : ''}" data-action="ability" data-id="${a.id}" ${ready ? '' : 'disabled'}>
      <span class="cd">${cd > 0 ? 'CD ' + cd : 'READY'}</span><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></button>`;
  }).join('')}</div>` : `<p class="blurb">${u.boss ? 'Boss. Enrages at half health and summons husks.' : u.flying ? 'Flying: crosses river and emberflow freely.' : 'Its red intent (right) is exactly what it will do.'}</p>`;
  return `<div class="panel unit-card">
    <h3>${u.side === 'hero' ? 'Hero' : 'Enemy'} ${u.acted && u.side === 'hero' ? '· done ✓' : ''}</h3>
    <div class="name">${u.glyph} ${esc(u.name)}</div>
    <div class="title">${esc(u.title || u.name)}${u.weapon ? ' · ' + esc(u.weapon) : ''}</div>
    <div class="hpbar ${pct <= 35 ? 'low' : ''}"><i style="width:${pct}%"></i><span>HP ${u.hp} / ${u.maxHp}</span></div>
    <div class="stat-grid">
      <div class="stat"><b>${u.atk}</b><span>ATK</span></div>
      <div class="stat"><b>${u.def}</b><span>DEF</span></div>
      <div class="stat"><b>${u.mov}</b><span>MOVE</span></div>
      <div class="stat"><b>${u.range[0]}–${u.range[1]}</b><span>RANGE</span></div>
      <div class="stat"><b>${u.hit}%</b><span>HIT</span></div>
      <div class="stat"><b>${u.crit}%</b><span>CRIT</span></div>
      <div class="stat"><b>${u.spd}</b><span>SPEED</span></div>
      <div class="stat"><b>${u.kills}</b><span>KOs</span></div>
    </div>
    ${u.blurb ? `<div class="blurb">${esc(u.blurb)}</div>` : ''}
    ${statusTags(u)}${abilities}
  </div>`;
}

function orderStrip(state, ui) {
  const all = state.units.filter(u => u.alive).slice().sort((a, b) => b.spd - a.spd);
  return `<div class="panel"><h3>Turn order · speed</h3><div class="order-strip">${all.map(u =>
    `<div class="order-chip ${u.side} ${u.acted && u.side === 'hero' ? 'acted' : ''} ${ui.selectedUid === u.uid ? 'current' : ''}" title="${esc(u.name)} · SPD ${u.spd}">${u.glyph}<small>${esc(u.name.split(' ')[0].slice(0, 5).toUpperCase())}</small></div>`).join('')}</div>
    <p class="blurb" style="margin:8px 0 0">You move all 6 heroes, then foes execute their <b style="color:var(--rust)">red telegraphed intent</b> fastest-first.</p></div>`;
}

function boardHtml(state, ui) {
  const intentMoves = new Map(), intentTargets = new Set();
  for (const i of state.intents) {
    if (i.moveTo) intentMoves.set(key(i.moveTo.x, i.moveTo.y), i);
    if (i.targetUid) intentTargets.add(i.targetUid);
  }
  let cells = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = terrainAt(state, x, y), u = unitAt(state, x, y), k = key(x, y);
    const cls = ['tile', 't-' + t.id];
    if (ui.reach?.has(k) && !(u && u.side === 'hero')) cls.push('reachable');
    if (ui.pathKeys?.has(k)) cls.push('path');
    if (ui.targetKeys?.has(k)) cls.push('targetable');
    if (intentMoves.has(k) && state.phase === 'player') cls.push('intent-move');
    if (ui.cursor && ui.cursor.x === x && ui.cursor.y === y) cls.push('cursor');
    if (ui.hover && ui.hover.x === x && ui.hover.y === y && ui.forecast) cls.push('hover-forecast');
    const aoe = ui.aoeKeys?.has(k) ? '<span class="aoe"></span>' : '';
    const floaters = (ui.floaters || []).filter(f => f.x === x && f.y === y)
      .map(f => `<span class="floater ${f.cls || ''}">${esc(f.text)}</span>`).join('');
    const token = u ? `<span class="token ${u.side} ${u.boss ? 'boss' : ''} ${ui.selectedUid === u.uid ? 'selected' : ''} ${u.acted && u.side === 'hero' ? 'acted' : ''} ${intentTargets.has(u.uid) ? 'intent-target' : ''}" style="--hue:${u.hue ?? 8}">
        <span class="cls">${esc(u.side === 'hero' ? u.title.split(' ').map(w => w[0]).join('') : u.name.split(' ').map(w => w[0]).join('').slice(0, 2))}</span>
        <span class="body">${u.glyph}</span>
        ${u.status.burn ? '<span class="marks">♨</span>' : u.status.poison ? '<span class="marks">☠</span>' : u.ward > 0 ? '<span class="marks">✦</span>' : ''}
        <span class="hpmini"><i style="width:${Math.max(0, u.hp / u.maxHp * 100)}%"></i></span>
        <span class="hpnum">${u.hp}/${u.maxHp}</span>
      </span>` : '';
    cells += `<button class="${cls.join(' ')}" data-action="tile" data-x="${x}" data-y="${y}"
      aria-label="${t.name} ${x + 1},${y + 1}${u ? ', ' + u.name + ' HP ' + u.hp : ''}">
      <span class="coord">${x + 1},${y + 1}</span><span class="terr-glyph">${t.glyph}</span>${aoe}${token}${floaters}</button>`;
  }
  return `<div class="board-wrap"><div class="board" role="grid" aria-label="Battle grid 10 by 8">${cells}</div></div>`;
}

function consequenceHtml(ui) {
  const c = ui.consequence;
  if (!c) return '';
  const icon = { spoiled: '✓ SPOILED', 'still-lethal': '☠ STILL LETHAL', worse: '☠ GETS LETHAL', 'new-threat': '⚠ NEW THREAT', changed: '↻ CHANGES' };
  const rows = c.rows.slice(0, 5).map(r =>
    `<div class="intent-row ${r.verdict === 'spoiled' ? 'safe' : ''}"><span>${r.glyph}</span><span><span class="who">${esc(r.enemy)}</span> <b>${icon[r.verdict]}</b><br><small>${esc(r.before)} → ${esc(r.after)}</small></span></div>`).join('');
  return `<div style="margin-top:9px"><h3 style="margin:0 0 6px">${c.label ? 'If ' + esc(c.hero) + ' uses ' + esc(c.label) + '…' : 'If ' + esc(c.hero) + ' moves to ' + (c.tile.x + 1) + ',' + (c.tile.y + 1) + '…'}</h3>
    <div class="intent-list" style="max-height:150px">${rows || '<div class="intent-row safe"><span>No enemy plan changes.</span></div>'}</div>
    <p class="blurb" style="margin:6px 0 0"><b>Incoming expected damage ${c.expectedBefore} → ${c.expectedAfter}</b> · ${c.attacksPrevented} attack(s) prevented · ${c.stillLethal} lethal remain. Execution-accurate simulation of the committed plans — nothing is committed yet.</p></div>`;
}

function forecastHtml(state, ui) {
  const f = ui.forecast;
  if (!f && ui.consequence) {
    return `<div class="panel forecast"><h3>Consequence preview</h3>${consequenceHtml(ui)}</div>`;
  }
  if (!f) {
    const sel = state.units.find(u => u.uid === ui.selectedUid);
    return `<div class="panel forecast"><h3>Combat forecast</h3>
      <p class="blurb" style="font-size:14px">${sel && sel.side === 'hero' && !sel.acted
        ? `Hover or tap a foe in ${esc(sel.name)}'s range to preview <b>hit %, damage, crit and the counter</b> — cover, highland, ward and smoke itemised — before you commit.`
        : 'Every attack previews hit %, damage, crit and the counter — with cover, highland, ward and smoke itemised — before you commit. No blind swings.'}</p></div>`;
  }
  const { attacker, target, result } = f;
  return `<div class="panel forecast"><h3>Combat forecast ${f.abilityName ? '· ' + esc(f.abilityName) : ''}</h3>
    <div class="vs"><span>${attacker.glyph} ${esc(attacker.name)}</span><span class="arrow">➤</span><span>${target.glyph} ${esc(target.name)}</span></div>
    <div class="big-nums">
      <div class="big-num hit"><b>${result.hit}%</b><span>HIT</span></div>
      <div class="big-num dmg"><b>${result.dmg}</b><span>DAMAGE</span></div>
      <div class="big-num crit"><b>${result.crit}%</b><span>CRIT ×1.6</span></div>
    </div>
    <div class="mods">${result.mods.length ? result.mods.map(m => m.includes('LETHAL') ? `<span class="lethal">☠ ${esc(m)}</span>` : '• ' + esc(m)).join('<br>') : '• Clean shot — no terrain modifiers.'}</div>
    ${result.counter ? `<div class="counter-line">↩ Counter: <b>${result.counter.dmg} dmg @ ${result.counter.hit}%</b> if ${esc(target.name)} survives</div>`
      : `<div class="counter-line" style="background:#e6faf5;border-color:var(--teal)">✓ No counter — ${esc(target.name)} cannot reach back</div>`}
    <p class="blurb" style="margin:8px 0 0">Click the foe again to strike. <span class="kbd">Esc</span> cancels.</p>
    ${consequenceHtml(ui)}
  </div>`;
}

function intentHtml(state) {
  const rows = state.intents.map(i => {
    const e = state.units.find(u => u.uid === i.uid);
    if (!e || !e.alive) return '';
    const lethal = i.lethal ? ' <span class="lethal">☠ LETHAL</span>' : '';
    return `<div class="intent-row ${i.kind === 'advance' ? 'safe' : ''}"><span>${e.glyph}</span><span><span class="who">${esc(e.name)}</span> ${esc(i.text.replace(' LETHAL', ''))}${lethal}</span></div>`;
  }).join('');
  const reinf = state.map.reinforcements;
  const warn = reinf && !state.reinforced && state.turn === reinf.turn - 1
    ? `<div class="intent-row"><span>⚠</span><span><span class="who">Reinforcements</span> arrive next turn at ${reinf.spawns.map(([, x, y]) => (x + 1) + ',' + (y + 1)).join(' and ')} — finish or reposition now.</span></div>` : '';
  return `<div class="panel"><h3><span class="red">⚠ Enemy intent</span> — telegraphed</h3><div class="intent-list">${warn}${rows || '<p class="blurb">No foes remain.</p>'}</div></div>`;
}

function logHtml(state) {
  const rows = state.log.slice(-26).map(l => `<div class="${l.kind}"><b>T${l.turn}</b> ${esc(l.text)}</div>`).join('');
  return `<div class="panel"><h3>Battle log</h3><div class="log" id="battle-log">${rows}</div></div>`;
}

export function battleHtml(state, ui) {
  const sel = state.units.find(u => u.uid === ui.selectedUid);
  const unacted = heroes(state).filter(h => !h.acted).length;
  return `
  <header class="top">
    <div class="logo"><span class="flame">♨</span> EMBERLINE COMMAND<small>TELEGRAPHED-INTENT TACTICS</small></div>
    <div class="objective-banner"><b>${esc(state.map.name)}</b><br>${objectiveText(state)}</div>
    <div class="turn-badge ${state.phase === 'enemy' ? 'enemy' : ''}"><small>${state.over ? 'BATTLE OVER' : state.phase === 'player' ? 'YOUR TURN' : 'ENEMY TURN'}</small>Turn ${state.turn}</div>
    <button class="btn ghost" data-action="campaign">✦ Campaign</button>
    <button class="btn ghost" data-action="help">? Help</button>
    <button class="btn ghost" data-action="mute">${ui.muted ? '♪̸ Muted' : '♪ Sound'}</button>
  </header>
  <div class="layout">
    <div>${orderStrip(state, ui)}${unitCard(state, sel, ui)}</div>
    <div>
      ${boardHtml(state, ui)}
      <div class="controls">
        <span class="hint-line">${esc(ui.hint || '')}</span><span class="spacer"></span>
        <button class="btn ghost" data-action="undo" ${ui.canUndo ? '' : 'disabled'}>↩ Undo move <span class="kbd">U</span></button>
        <button class="btn ghost" data-action="wait" ${sel && sel.side === 'hero' && !sel.acted ? '' : 'disabled'}>Wait</button>
        <button class="btn primary" data-action="end-turn" ${state.over || state.phase !== 'player' ? 'disabled' : ''}>End turn ${unacted ? `(${unacted} ready)` : ''} <span class="kbd">E</span></button>
      </div>
      <div class="legend">
        <span><b>♣ Pinewood</b> cover −20</span><span><b>▲ Highland</b> +12 hit/+2 dmg</span>
        <span><b>✦ Redoubt</b> cover −25, heals 4</span><span><b>≈ River</b> impassable</span>
        <span><b>≋ Emberflow</b> burns 4</span><span><b>▦ Rampart</b> blocks sight</span>
        <span><b>⚠</b> foe's planned tile</span><span><b>Red dashed</b> foe's target</span>
      </div>
    </div>
    <div>${forecastHtml(state, ui)}${intentHtml(state)}${logHtml(state)}</div>
  </div>`;
}

export function campaignHtml(campaign, ui) {
  const nodes = MAPS.map((m, i) => {
    const done = i < campaign.ranks.length, now = i === campaign.mapIndex && !ui.campaignDone;
    return `<div class="map-node ${done ? 'done' : ''} ${now ? 'now' : ''} ${!done && !now ? 'locked' : ''}">
      <span class="rank">${done ? campaign.ranks[i] : now ? '⚔' : '🔒'}</span>${esc(m.name)}<br><small>${m.objective.toUpperCase()} · par ${m.par}</small></div>`;
  }).join('');
  const roster = HEROES.map(h => `<div class="roster-card"><span class="glyph">${h.glyph}</span><b>${h.name}</b> · ${h.title}<br>
    HP ${h.hp} · ATK ${h.atk} · MOV ${h.mov} · RNG ${h.range[0]}–${h.range[1]}<br>
    <i>${esc(h.blurb)}</i><br>✦ ${h.abilities.map(a => esc(a.name)).join(' · ')}
    ${campaign.scars[h.id] ? `<br><span class="tag bad">scar ×${campaign.scars[h.id]} (−${campaign.scars[h.id] * 3} max HP)</span>` : ''}</div>`).join('');
  return `<div class="overlay"><div class="sheet">
    <h1><span class="flame">♨</span> EMBERLINE COMMAND</h1>
    <div class="sub">5 MAPS · 6 HEROES · 12 ABILITIES · EVERY ENEMY MOVE TELEGRAPHED</div>
    <p>Command six heroes across five hand-drawn maps on the cartographer's war-table. Every foe
    <b style="color:var(--rust)">publishes its intent</b> — where it will move, who it will hit, for how much — before you act.
    Out-position it: pinewood cover, highland shots, bridge shoves into emberflow, pinning arrows and smoke veils.
    Fallen heroes survive with a <b>scar</b> (−3 max HP); between maps you draft one of three upgrades. Chase the S-rank.</p>
    <div class="map-track">${nodes}</div>
    <div class="roster-grid">${roster}</div>
    <p><b>Score so far: ${campaign.score}</b>${campaign.upgrades.length ? ' · Upgrades: ' + campaign.upgrades.join(', ') : ''}</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn primary" data-action="close-overlay" style="font-size:17px;padding:11px 22px">⚔ ${ui.campaignDone ? 'View results' : 'To battle — ' + esc(MAPS[campaign.mapIndex].name)}</button>
      <button class="btn" data-action="new-campaign">↻ New campaign (seed ${campaign.seed})</button>
      <button class="btn ghost" data-action="help">? How to play</button>
    </div>
  </div></div>`;
}

export function draftHtml(state, ui) {
  const r = ui.lastResult;
  return `<div class="overlay"><div class="sheet">
    <div class="rank-hero"><div class="letter">${r.rank}</div>
    <div class="score">${esc(state.map.name)} cleared in ${state.turn} turns · +${r.score} pts</div>
    <p>${state.stats.kos} KOs · ${state.stats.dealt} damage dealt · ${state.stats.taken} taken · ${state.stats.heroKos} heroes fallen${state.stats.heroKos ? ' (scarred, not dead)' : ''}</p></div>
    <h3 style="letter-spacing:.2em;color:var(--brass-dark)">DRAFT ONE UPGRADE FOR THE REST OF THE CAMPAIGN</h3>
    <div class="draft-grid">${ui.draftChoices.map(u =>
      `<button class="draft-card" data-action="draft" data-id="${u.id}"><b>✦ ${esc(u.name)}</b>${esc(u.desc)}</button>`).join('')}</div>
  </div></div>`;
}

export function resultsHtml(campaign, state, ui) {
  const total = campaign.score;
  const letter = total >= 5200 ? 'S' : total >= 4300 ? 'A' : total >= 3400 ? 'B' : 'C';
  const rows = MAPS.map((m, i) => `<tr><td>${esc(m.name)}</td><td>${m.objective}</td><td><b>${campaign.ranks[i] || '—'}</b></td></tr>`).join('');
  return `<div class="overlay"><div class="sheet">
    <div class="rank-hero"><div class="letter">${letter}</div>
    <div class="score">CAMPAIGN COMPLETE · ${total} pts</div>
    <p>The Ember Warden is cinders, the beacon burns, and the cartographer inks a new border.
    ${campaign.fallen.length ? 'Scarred but standing: ' + esc([...new Set(campaign.fallen)].join(', ')) + '.' : 'Not one hero fell. Flawless command.'}</p></div>
    <table class="results-table"><tr><th>MAP</th><th>OBJECTIVE</th><th>RANK</th></tr>${rows}</table>
    <p>Upgrades drafted: <b>${esc(campaign.upgrades.join(', ') || 'none')}</b> · Seed ${campaign.seed}</p>
    <div style="display:flex;gap:10px">
      <button class="btn primary" data-action="new-campaign" style="font-size:16px;padding:11px 22px">↻ New campaign — chase the S</button>
      <button class="btn ghost" data-action="close-overlay">Admire the final board</button>
    </div>
  </div></div>`;
}

export function defeatHtml(state) {
  return `<div class="overlay"><div class="sheet rank-hero">
    <div class="letter" style="color:var(--rust)">✕</div>
    <div class="score">DEFEAT — ${esc(state.map.name)}</div>
    <p>The intent was telegraphed in red; the war-table keeps its secrets no longer. Re-read the
    forecast, use cover and highland, and try the map again — scars only stick on victory.</p>
    <div style="display:flex;gap:10px;justify-content:center">
      <button class="btn primary" data-action="retry-map" style="font-size:16px;padding:11px 22px">↻ Retry this map</button>
      <button class="btn ghost" data-action="new-campaign">New campaign</button>
    </div>
  </div></div>`;
}

export function helpHtml() {
  return `<div class="overlay"><div class="sheet">
    <h1 style="font-size:32px">How to command</h1>
    <div class="sub">READ THE RED INTENT · TRUST THE FORECAST · MIND THE TERRAIN</div>
    <p><b>Your turn:</b> click a hero — blue tiles are where they can move (terrain costs movement:
    pinewood and highland cost 2). Click a blue tile to move, then click a foe in range: the
    <b>forecast</b> shows hit %, damage, crit and the counter, with every modifier itemised. Click again to strike.
    Each hero moves once and acts once; <b>Undo</b> refunds a move before they act.</p>
    <p><b>Enemy intent:</b> ⚠ marks the tile each foe plans to occupy; a red dashed ring marks its target;
    the intent panel lists exact damage. Move the target out of reach, break line of sight behind a
    rampart, pin or stun the attacker — the plan is honest, so spoil it.</p>
    <p><b>Terrain:</b> ♣ pinewood −20 hit · ▲ highland +12 hit/+2 dmg shooting down · ✦ redoubt −25 hit and heals 4 ·
    ≈ river blocks ground units (wraiths fly) · ≋ emberflow burns 4 — shove brutes in · ▦ rampart blocks sight.</p>
    <p><b>Abilities:</b> every hero has two, on cooldowns — Aegis Wall, Pinning Shot, Ember Nova, Mend,
    Chain Lightning, Smoke Veil and six more. <b>Campaign:</b> 5 maps (rout · seize · survive · rout · boss),
    an upgrade draft between maps, scars instead of permadeath, S/A/B/C ranks.</p>
    <p><span class="kbd">Tab</span> cycle hero · <span class="kbd">←↑↓→</span> cursor · <span class="kbd">Enter</span> confirm ·
    <span class="kbd">Esc</span> cancel · <span class="kbd">U</span> undo · <span class="kbd">E</span> end turn · <span class="kbd">M</span> mute</p>
    <button class="btn primary" data-action="close-overlay" style="font-size:16px;padding:11px 22px">Back to battle</button>
  </div></div>`;
}

export { forecast };
