// EMBERLINE COMMAND — static design data: terrain, the six hero classes with
// twelve abilities between them, seven enemy kinds, and the five-map campaign.
// Everything the engine needs to know about "what exists" lives here; rules live
// in engine.js so this file reads like the game's design sheet.

// Terrain legend used by the map strings below. move = movement-point cost to
// enter (99 = impassable for ground units), cover = hit-chance penalty for a
// shot INTO the tile, def = flat damage soaked by a unit standing there.
export const TERRAIN = {
  '.': { id: 'plain',  name: 'Meadow',   move: 1,  cover: 0,  def: 0, glyph: '' },
  'f': { id: 'forest', name: 'Pinewood', move: 2,  cover: 20, def: 1, glyph: '♣' },
  'h': { id: 'hill',   name: 'Highland', move: 2,  cover: 10, def: 1, glyph: '▲', high: true },
  't': { id: 'fort',   name: 'Redoubt',  move: 1,  cover: 25, def: 2, glyph: '✦', heal: 4 },
  '~': { id: 'water',  name: 'River',    move: 99, cover: 0,  def: 0, glyph: '≈' },
  '=': { id: 'bridge', name: 'Bridge',   move: 1,  cover: 0,  def: 0, glyph: '═' },
  '#': { id: 'wall',   name: 'Rampart',  move: 99, cover: 0,  def: 0, glyph: '▦', blocksSight: true },
  'l': { id: 'lava',   name: 'Emberflow',move: 2,  cover: 0,  def: 0, glyph: '≋', hazard: 4 },
  'B': { id: 'beacon', name: 'Beacon',   move: 1,  cover: 15, def: 1, glyph: '☀', objective: true },
  'S': { id: 'shrine', name: 'Shrine',   move: 1,  cover: 15, def: 1, glyph: '✿', objective: true, heal: 3 },
};

// Six hero classes. range is [min, max] in Manhattan tiles for the basic attack.
// Each hero carries exactly two named abilities (12 total), on cooldowns.
export const HEROES = [
  { id: 'vanguard', name: 'Mara',   title: 'Vanguard',   glyph: '♞', hue: 205, hp: 34, atk: 11, def: 5, spd: 5, mov: 5, range: [1, 1], hit: 92, crit: 8,
    weapon: 'Oathblade', blurb: 'Front line. Holds ground, shoves brutes off bridges.',
    abilities: [
      { id: 'aegis', name: 'Aegis Wall', cd: 3, kind: 'self', desc: 'Gain a 12-point ward and +3 DEF until your next turn.' },
      { id: 'shove', name: 'Shield Shove', cd: 2, kind: 'enemy', range: [1, 1], desc: 'Push an adjacent foe 2 tiles. Into emberflow or a wall: +6 damage and stun.' },
    ] },
  { id: 'ranger', name: 'Tobin',  title: 'Ranger',     glyph: '➶', hue: 130, hp: 24, atk: 10, def: 2, spd: 8, mov: 6, range: [2, 3], hit: 94, crit: 18,
    weapon: 'Yew Longbow', blurb: 'Deadly from highland. Cannot shoot point-blank.',
    abilities: [
      { id: 'pin', name: 'Pinning Shot', cd: 3, kind: 'enemy', range: [2, 4], dmgMul: 0.7, desc: '70% damage and the target is pinned: it cannot move next turn.' },
      { id: 'volley', name: 'Sky Volley', cd: 4, kind: 'tile', range: [2, 4], radius: 1, dmgMul: 0.8, desc: 'Rain arrows on a 3×3 area for 80% damage to every foe inside.' },
    ] },
  { id: 'sage', name: 'Ilya',     title: 'Pyre Sage',  glyph: '♜', hue: 18,  hp: 22, atk: 13, def: 1, spd: 6, mov: 5, range: [1, 2], hit: 90, crit: 12,
    weapon: 'Cinder Staff', blurb: 'Burns clustered foes. Fragile — keep her behind Mara.',
    abilities: [
      { id: 'nova', name: 'Ember Nova', cd: 4, kind: 'tile', range: [1, 3], radius: 1, dmgMul: 1.0, desc: 'Detonate a 3×3 area at full power and set every foe burning.' },
      { id: 'ignite', name: 'Ignite', cd: 2, kind: 'enemy', range: [1, 3], dmgMul: 0.6, desc: '60% damage now, then burning for 5 a turn for 3 turns.' },
    ] },
  { id: 'medic', name: 'Sef',     title: 'Tide Medic', glyph: '✚', hue: 175, hp: 25, atk: 7,  def: 2, spd: 7, mov: 6, range: [1, 2], hit: 90, crit: 5,
    weapon: 'Tide Sceptre', blurb: 'Heals, cleanses, wards. The reason nobody stays down.',
    abilities: [
      { id: 'mend', name: 'Mend', cd: 1, kind: 'ally', range: [0, 3], heal: 14, desc: 'Restore 14 HP to an ally within 3 tiles (or Sef).' },
      { id: 'purify', name: 'Purifying Tide', cd: 3, kind: 'ally', range: [0, 3], heal: 6, desc: 'Cleanse burn/poison/pin, heal 6, grant an 8-point ward.' },
    ] },
  { id: 'lancer', name: 'Kael',   title: 'Storm Lancer', glyph: '♝', hue: 262, hp: 28, atk: 11, def: 3, spd: 9, mov: 7, range: [1, 1], hit: 93, crit: 15,
    weapon: 'Galepike', blurb: 'Fastest hero. Charges through gaps, chains lightning.',
    abilities: [
      { id: 'chain', name: 'Chain Lightning', cd: 3, kind: 'enemy', range: [1, 3], dmgMul: 0.9, desc: '90% damage that arcs to up to 2 more foes within 2 tiles at 60%.' },
      { id: 'surge', name: 'Surge Step', cd: 3, kind: 'self', desc: 'Move again: refresh movement and act once more this turn.' },
    ] },
  { id: 'shade', name: 'Nox',     title: 'Shade',      glyph: '♟', hue: 320, hp: 23, atk: 12, def: 2, spd: 10, mov: 7, range: [1, 1], hit: 95, crit: 28,
    weapon: 'Twin Fangs', blurb: 'Crit machine. Smoke makes Nox nearly untouchable.',
    abilities: [
      { id: 'smoke', name: 'Smoke Veil', cd: 3, kind: 'self', desc: 'Attackers suffer −45 hit against Nox until your next turn.' },
      { id: 'blink', name: 'Blink Strike', cd: 4, kind: 'enemy', range: [1, 4], dmgMul: 1.1, desc: 'Teleport beside a foe within 4 tiles and strike at 110% with +25 crit.' },
    ] },
];

// Seven enemy kinds. intentStyle drives the telegraphed AI plan each round.
export const ENEMIES = {
  husk:    { name: 'Ash Husk',    glyph: '♟', hp: 24, atk: 10,  def: 1, spd: 4, mov: 4, range: [1, 1], hit: 85, crit: 5,  xp: 30 },
  spitter: { name: 'Bile Spitter',glyph: '♜', hp: 20, atk: 9,  def: 0, spd: 5, mov: 4, range: [2, 3], hit: 86, crit: 5,  xp: 40, poison: true },
  brute:   { name: 'Cinder Brute',glyph: '♞', hp: 46, atk: 13, def: 4, spd: 3, mov: 4, range: [1, 1], hit: 82, crit: 8,  xp: 60 },
  wraith:  { name: 'Gale Wraith', glyph: '♝', hp: 22, atk: 12, def: 1, spd: 9, mov: 7, range: [1, 1], hit: 90, crit: 15, xp: 55, flying: true },
  cultist: { name: 'Ember Cultist',glyph:'♜', hp: 21, atk: 13, def: 0, spd: 6, mov: 5, range: [1, 2], hit: 88, crit: 10, xp: 50, burn: true },
  lancer:  { name: 'Dusk Lancer', glyph: '♝', hp: 30, atk: 12, def: 3, spd: 8, mov: 6, range: [1, 1], hit: 90, crit: 12, xp: 55 },
  warden:  { name: 'THE EMBER WARDEN', glyph: '♚', hp: 72, atk: 14, def: 5, spd: 6, mov: 5, range: [1, 2], hit: 90, crit: 12, xp: 300, boss: true, burn: true },
};

// Between-map upgrade draft: pick 1 of 3, they stack for the whole campaign.
export const UPGRADES = [
  { id: 'plating', name: 'Brass Plating', desc: 'Every hero +4 max HP and heals 4.' },
  { id: 'whetstone', name: 'Ember Whetstone', desc: 'Every hero +1 ATK.' },
  { id: 'boots', name: 'Cartographer Boots', desc: 'Every hero +1 movement.' },
  { id: 'lenses', name: 'Surveyor Lenses', desc: 'Every hero +6 hit and +4 crit.' },
  { id: 'aegisweave', name: 'Aegis Weave', desc: 'Heroes start each map with a 6-point ward.' },
  { id: 'secondwind', name: 'Second Wind', desc: 'A hero who would fall instead survives at 1 HP, once per map.' },
  { id: 'fieldkit', name: 'Field Kit', desc: 'Mend and Purifying Tide heal +6 more.' },
  { id: 'deepcooldown', name: 'Deep Breath', desc: 'All ability cooldowns are 1 shorter (min 1).' },
];

// The five-map campaign. heroes/enemies are [kindOrIndex, x, y] spawn lists.
export const MAPS = [
  { id: 'ford', name: '1 · The Sunlit Ford', objective: 'rout', par: 5,
    brief: 'Ash husks hold the river crossing. Rout them all — try the bridge, or wade the shallows by the pines.',
    rows: [
      '....ff....',
      '.hh....ff.',
      '....~~....',
      '.f..==..f.',
      '....~~..h.',
      '..f.~~....',
      '.hh.==..ff',
      '....~~....',
    ],
    heroes: [[0,1,6],[1,0,7],[2,2,7],[3,1,7],[4,3,6],[5,0,5]],
    reinforcements: { turn: 4, spawns: [['wraith',9,0],['husk',9,7]] },
    enemies: [['husk',7,1],['husk',8,3],['spitter',9,2],['husk',6,5],['cultist',8,6],['husk',9,5],['husk',6,0],['cultist',9,7]] },
  { id: 'beacon', name: '2 · Beacon of First Light', objective: 'seize', par: 6, turnLimit: 9,
    brief: 'Seize the Beacon (☀) before turn 9 ends. Rush the bridge and a turn-3 wraith lands behind your line — smoke, ward or a rescue shove each cost a different cooldown.',
    rows: [
      'ff......B.',
      '.f..hh..f.',
      '....~~....',
      '..f.==.ff.',
      '....~~....',
      '.hh.==..h.',
      '....~~.ff.',
      '..f....f..',
    ],
    heroes: [[0,1,7],[1,0,6],[2,2,7],[3,0,7],[4,3,6],[5,1,5]],
    reinforcements: { turn: 3, spawns: [['wraith',0,7],['lancer',9,7]] },
    enemies: [['wraith',8,3],['husk',7,1],['spitter',9,4],['lancer',6,2],['wraith',5,5],['cultist',8,0],['husk',9,6],['brute',7,5],['husk',5,1]] },
  { id: 'shrine', name: '3 · Shrine of the Cartographer', objective: 'survive', par: 6, turnLimit: 6,
    brief: 'Hold the Shrine (✿) for 6 turns. If a foe ends its turn on the shrine, the rite breaks and you lose.',
    rows: [
      '....ff....',
      '.hh....hh.',
      '..f.##.f..',
      '....#S....',
      '.f..##..f.',
      '....tt....',
      '.ff....ff.',
      '....hh....',
    ],
    heroes: [[0,4,5],[1,3,6],[2,6,6],[3,5,5],[4,2,5],[5,7,5]],
    reinforcements: { turn: 4, spawns: [['husk',9,7],['wraith',0,7]] },
    enemies: [['husk',0,0],['lancer',9,0],['spitter',0,3],['husk',9,3],['wraith',5,0],['cultist',9,7],['brute',0,7],['husk',4,0],['lancer',0,5],['spitter',9,5]] },
  { id: 'caldera', name: '4 · The Emberflow Caldera', objective: 'rout', par: 7,
    brief: 'Emberflow burns for 4 a turn — shove brutes in. Turn 3: a two-front crisis, wraith behind your line while lancers press the front. Rout the cult.',
    rows: [
      '..f....f..',
      '.hh.##.hh.',
      '....ll....',
      '.f.llll.f.',
      '...l..l...',
      '.hh.llll..',
      '..f....ff.',
      '....tt....',
    ],
    heroes: [[0,4,7],[1,2,7],[2,6,7],[3,5,6],[4,3,6],[5,7,6]],
    reinforcements: { turn: 3, spawns: [['wraith',0,7],['lancer',9,0]] },
    enemies: [['brute',4,2],['cultist',2,1],['cultist',7,1],['spitter',0,3],['lancer',9,3],['brute',5,4],['wraith',5,0],['husk',1,5],['husk',0,6],['wraith',9,6]] },
  { id: 'warden', name: '5 · Throne of the Ember Warden', objective: 'boss', par: 8,
    brief: 'Break the Ember Warden. At half health it enrages (+3 ATK) and calls two husks. End it.',
    rows: [
      'f...##...f',
      '..h....h..',
      '....tt....',
      '.f......f.',
      '...llll...',
      '.hh....hh.',
      '..f.tt.f..',
      '....ff....',
    ],
    heroes: [[0,4,6],[1,2,7],[2,7,7],[3,5,7],[4,3,6],[5,6,6]],
    reinforcements: { turn: 5, spawns: [['husk',0,7],['husk',9,7]] },
    enemies: [['warden',5,1],['lancer',3,2],['lancer',7,2],['cultist',1,3],['cultist',8,3],['spitter',0,1],['spitter',9,1],['brute',5,3],['husk',2,0]] },
];
