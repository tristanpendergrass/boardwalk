// ---- Tuning constants ----
const GCD_DURATION = 1500;             // base global cooldown in ms, triggered by any ability
const HASTED_GCD_DURATION = 1000;      // GCD while the Frenzy buff is active
const HASTE_DURATION = 10000;          // Frenzy buff length in ms
const MAX_BUFFER_LEAD = 1000; // only buffer an input if its ability is within this many ms of being usable
// Enemy types. `art` picks the portrait (CSS class on the card); `attackDamage`
// is what each of its landed attacks does to the player. A `healer` turns every
// HEAL_EVERY-th action into a channeled Group Heal instead of an attack: it
// channels HEAL_CHANNEL ms, then heals every living enemy by HEAL_AMOUNT.
// Stunning the healer mid-channel interrupts it.
const ENEMY_TYPES = {
  orc:    { name: 'Orc',      art: 'orc',    maxHp: 1000, attackDamage: 20 },
  shaman: { name: 'Shaman',   art: 'shaman', maxHp: 1000, attackDamage: 15, healer: true },
  berserker: { name: 'Berserker', art: 'berserker', maxHp: 500, attackDamage: 30 },
  boss:   {
    name: 'Warchief', art: 'boss', maxHp: 5000, attackDamage: 20,
    specials: ['bladeStorm', 'groundSlam'],
    // Below this HP fraction: time between actions x cdMultiplier, attack
    // windups (time from target to hit) x windupMultiplier, and every attack
    // (regular or special) does bonusDamage more; a regular attack targets
    // attackSquares squares instead of one (never craters).
    enrage: { atHpFraction: 0.5, cdMultiplier: 0.8, windupMultiplier: 0.8, bonusDamage: 5, attackSquares: 3 },
  },
};

// The fight sequence: enemy line-up (left to right) and the player's max HP.
// Win a fight to unlock the next; losing retries the same fight. Optional
// `tutorial` text is shown above the battlefield for that fight; optional
// `tutorialTarget` (an enemy index) puts a bouncing arrow over that enemy
// until the player first targets it. Optional `reinforcements` is a wave of
// enemy types that joins the fight the first time any enemy dies. Optional
// `waves` spawn when enemy `of` falls to `atHpFraction` of its HP (see checkHpWaves).
// Optional `tutorialAbility` (a key) makes that hotbar button pulse until used.
const FIGHTS = [
  { playerHp: 70,  enemies: ['orc'] },
  { playerHp: 70,  enemies: ['shaman'], tutorial: 'Use the Stun ability (O) to stop the heal effect.', tutorialAbility: 'o' },
  { playerHp: 85,  enemies: ['orc', 'berserker'], tutorial: 'Click on this orc to target it.', tutorialTarget: 1 },
  { playerHp: 100, enemies: ['orc', 'shaman'] },
  { playerHp: 115, enemies: ['orc', 'berserker', 'shaman'], tutorial: 'Press N to block.', tutorialAbility: 'n' },
  { playerHp: 120, enemies: ['berserker', 'shaman'], reinforcements: ['orc', 'orc'] },
  {
    playerHp: 135, enemies: ['boss'],
    waves: [
      { of: 0, atHpFraction: 0.75, enemies: ['orc'] },
      { of: 0, atHpFraction: 0.50, enemies: ['orc', 'shaman', 'berserker'] },
      { of: 0, atHpFraction: 0.25, enemies: ['berserker', 'berserker', 'berserker', 'berserker', 'berserker'] },
    ],
  },
];

const REINFORCEMENT_HP_MULTIPLIER = 0.5;   // spawned waves (reinforcements & boss waves) have half HP
const HEAL_EVERY = 2;          // shaman pattern: attack, heal, attack, heal, ...

// Special moves. An enemy type with `specials` makes every SPECIAL_EVERY-th
// action a special instead of a regular attack, cycling through its list in
// order (selection rules TBD). Each special places its own attacks; `windup`
// is how long they take to land, and the enemy's cast bar shows the name and
// countdown meanwhile (not interruptible — the targets are already down).
// Optional `damage` overrides the enemy's attackDamage; optional `effect` is
// extra behavior applied when the attack lands (see landAttack).
const SPECIAL_EVERY = 2;       // boss pattern: attack, special, attack, special, ...
const SPECIALS = {
  // Every square but one random safe square (never a crater).
  bladeStorm: {
    name: 'Blade Storm',
    windup: 2000,
    cells() {
      const all = allCells();
      const walkable = all.filter(p => !isBlocked(p.row, p.col));
      // Prefer a safe square that isn't already targeted by something else.
      const open = walkable.filter(p => !isTargeted(p.row, p.col));
      const safe = pickRandom(open.length ? open : walkable);
      return all.filter(p => p !== safe);
    },
  },
  // One heavy hit on the player's square: big damage, knocks the player to a
  // random square, and leaves a crater nobody can walk onto for CRATER_DURATION.
  groundSlam: {
    name: 'Ground Slam',
    windup: 1000,
    damage: 40,
    effect: 'slam',
    cells() {
      return [{ row: state.player.row, col: state.player.col }];
    },
  },
};
// Slams land every 4th boss action, i.e. 12–20s apart (4 gaps of ATTACK_CD_MIN..
// MAX; stuns only lengthen that). 22s outlasts the longest gap, so the previous
// crater is always still open when the next forms (2 at once), but is shorter
// than the 24s minimum span of two gaps, so a third never overlaps. MAX_CRATERS
// enforces the cap regardless, should the timings change.
const CRATER_DURATION = 22000;
const MAX_CRATERS = 2;
const HEAL_CHANNEL = 5000;
const HEAL_AMOUNT = 100;
const STUN_DURATION = 3000;    // a stunned enemy's attack timer is paused for this long
const BLOCK_DURATION = 4000;   // Block's shield absorbs the next hit within this window, then fades

// Counterattack: step off a targeted square within COUNTER_WINDOW ms of it
// landing (a perfect dodge) and a level-1 Counterattack appears in the
// COUNTER_KEY hotbar slot. Each further perfect dodge in a row levels it up,
// to a cap of COUNTER_DAMAGE.length; a non-perfect dodge or getting hit loses
// it. It doesn't expire — hold it to build, or spend it. Off the GCD; hits
// the enemy whose attack was last dodged for COUNTER_DAMAGE[level - 1].
const COUNTER_WINDOW = 125;
const COUNTER_DAMAGE = [25, 75, 150];   // by level 1, 2, 3
const COUNTER_KEY = 'p';
const INTERRUPT_FLASH = 1000;  // how long "Interrupted!" shows on the cast bar

// Enemy attacks & player positioning. The player stands on a GRID_SIZE x
// GRID_SIZE grid. Each living enemy rolls an attack every ATTACK_CD_MIN..MAX ms
// (re-rolled after each attack); an attack marks a square with a target and
// lands ATTACK_WINDUP ms later, hitting the player if they're still on it.
const GRID_SIZE = 3;
const ATTACK_CD_MIN = 3000;
const ATTACK_CD_MAX = 5000;
const ATTACK_WINDUP = 1000;

// Abilities. internalCd is in ms; 0 means it's only ever limited by the GCD.
// `aoe: true` hits every living enemy instead of just the target.
// `haste: true` marks a Frenzy-style buff ability (faster GCD while active —
// supported but currently unused).
// `charges` (default 1) is the max stock of uses: internalCd becomes the time
// to regain one charge, and the ability stays castable while any charge remains.
// `hits` (default 1) with `hitInterval` makes the ability land that many
// discrete hits of `damage`, hitInterval ms apart — the first hit lands after
// half an interval. Normally all hits land on the enemy targeted at cast time;
// `randomTarget: true` instead re-rolls a random living enemy for each hit
// (the player's actual target selection is untouched by this — it only moves
// via the normal death/retarget rule).
// `stun: true` stuns the target for STUN_DURATION (no damage).
// `block: true` shields the player from the next attack that would hit them.
// `offGcd: true` neither needs nor triggers the GCD. `unlockFight` (1-based) hides
// the ability (empty slot, key ignored) in fights before that one.
const ABILITIES = [
  { key: 'o', name: 'Stun',         damage: 0,   internalCd: 8000,  stun: true, unlockFight: 2 },
  { key: 'n', name: 'Block',        damage: 0,   internalCd: 30000, block: true, offGcd: true, unlockFight: 5 },
  { key: 'u', name: 'Chop',         damage: 75,  internalCd: 6000 },
  { key: 'i', name: 'Swipe',        damage: 25,  internalCd: 0,     aoe: true },
  { key: 'j', name: 'Thunderclap',  damage: 100, internalCd: 25000, aoe: true },
  { key: 'k', name: 'Charged Bash', damage: 65,  internalCd: 15000, aoe: true, charges: 2 },
  { key: 'l', name: 'Lightning', damage: 65,  internalCd: 25000, hits: 3, hitInterval: 250, randomTarget: true },
];

// Hotbar slots, one array per row. A key with no matching ability renders as an
// empty (inert) slot.
const HOTBAR_LAYOUT = [
  ['u', 'i', 'o', 'p'],
  ['j', 'k', 'l', 'n'],
];

// ---- Runtime state ----
let state;
let fightIndex = 0;   // which entry of FIGHTS is being played (survives initState)

// Display names for a line-up: a type that appears more than once gets
// letter suffixes ("Orc A", "Orc B"); a lone one keeps its plain name.
function enemyNames(types) {
  const seen = {};
  return types.map(t => {
    const total = types.filter(x => x === t).length;
    seen[t] = (seen[t] ?? 0) + 1;
    return total > 1 ? `${ENEMY_TYPES[t].name} ${String.fromCharCode(64 + seen[t])}` : ENEMY_TYPES[t].name;
  });
}

// A fresh enemy of `type` with display name `name`.
function makeEnemy(type, name) {
  return {
    ...ENEMY_TYPES[type],
    type,
    name,
    hp: ENEMY_TYPES[type].maxHp,
    dead: false,
    nextAttackAt: null,     // sim time of this enemy's next action; set when combat starts
    actionCount: 0,         // actions taken so far (drives the healer's attack/heal pattern)
    channel: null,          // Group Heal in progress: { startedAt, endsAt }
    stunnedUntil: 0,        // sim time the current stun wears off
    interruptedAt: null,    // sim time a channel was last interrupted (for the cast-bar flash)
    special: null,          // special move winding up (display only): { name, startedAt, endsAt }
    specialCount: 0,        // specials used so far (picks the next one from `specials`)
    enraged: false,         // past the type's enrage HP threshold (types with `enrage` only)
  };
}

function initState() {
  const fight = FIGHTS[fightIndex];
  const names = enemyNames(fight.enemies);
  state = {
    enemies: fight.enemies.map((type, i) => makeEnemy(type, names[i])),
    reinforced: false,        // has the fight's `reinforcements` wave arrived yet
    wavesSpawned: [],         // indices of the fight's HP-threshold `waves` already spawned
    lastKilled: null,         // index of the most recently killed enemy (kept on screen after a win)
    player: {
      maxHp: fight.playerHp,
      hp: fight.playerHp,
      row: 1,                 // grid position, starts in the center
      col: 1,
      dead: false,
      shieldUntil: 0,         // sim time Block's shield expires (absorbs the next hit until then)
    },
    attacks: [],              // pending enemy attacks: { row, col, landsAt, damage, effect? }
    craters: [],              // unwalkable squares left by Ground Slam: { row, col, until }
    outcome: null,            // null while fighting, then 'victory' | 'defeat'
    tutorialTargeted: false,  // has the fight's tutorialTarget been targeted yet (hides its arrow)
    tutorialAbilityUsed: false, // has the fight's tutorialAbility been used yet (stops its highlight)
    targetIndex: null,        // which enemy damaging abilities hit; null = nothing targeted
    effects: [],              // in-flight multi-hit effects: { targetIndex, damage, hitsLeft, interval, nextHitAt }
    gcdRemaining: 0,
    combatStart: null,        // timestamp of first ability used
    combatElapsed: 0,         // frozen elapsed time once combat ends
    totalDamage: 0,
    over: false,              // combat over: all enemies dead, or the player is
    buffer: null,             // { ability, expires } — at most one queued input
    counter: null,            // available Counterattack: { level, sourceIndex }
    hasteRemaining: 0,        // ms left on the Frenzy buff
    gcdDuration: GCD_DURATION, // duration of the GCD currently in flight (for the sweep display)
    // cdRemaining is the recharge timer: it runs whenever the ability is below
    // max charges. A classic cooldown ability is just the 1-charge case, where
    // "recharging" and "unusable" coincide.
    abilities: ABILITIES.map(a => ({
      ...a,
      cdRemaining: 0,
      maxCharges: a.charges ?? 1,
      charges: a.charges ?? 1,
    })),
  };
}

// ---- DOM refs ----
const hotbarEl = document.getElementById('hotbar');
const enemiesEl = document.getElementById('enemies');
const statTimeEl = document.getElementById('stat-time');
const buffEl = document.getElementById('buff-display');
const gridEl = document.getElementById('grid');
const playerFigureEl = document.getElementById('player-figure');
const playerHpFillEl = document.getElementById('player-health-fill');
const playerHpTextEl = document.getElementById('player-health-text');
const outcomeEl = document.getElementById('outcome');
const outcomeTextEl = document.getElementById('outcome-text');
const outcomeBtnEl = document.getElementById('outcome-btn');
const fightLabelEl = document.getElementById('stat-fight');
const bossBtnEl = document.getElementById('boss-btn');
const tutorialEl = document.getElementById('tutorial');

// Build the position grid once: GRID_SIZE x GRID_SIZE cells, each holding a
// (normally hidden) target indicator. render() moves the player figure into
// the current cell and lights up indicators for pending attacks.
const cellRefs = [];   // cellRefs[row][col] = { el, indicator }
function buildGrid() {
  gridEl.innerHTML = '';
  cellRefs.length = 0;
  for (let r = 0; r < GRID_SIZE; r++) {
    cellRefs.push([]);
    for (let c = 0; c < GRID_SIZE; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.innerHTML = `<div class="target-indicator"><div class="target-ring"></div></div>`;
      gridEl.appendChild(cell);
      cellRefs[r].push({
        el: cell,
        indicator: cell.querySelector('.target-indicator'),
      });
    }
  }
}

// ---- Knight movement animation ----
// Purely cosmetic: the player's grid position changes instantly in the sim
// (dodge timing is unaffected); this just makes the figure *look* like it
// travelled. FLIP-style: move the figure into its new cell, then animate it
// from where it was — motion-blurred and stretched along the direction of
// travel — while a fading afterimage lingers on the square it left. Longer
// jumps (Ground Slam knockback) take a little longer.
const MOVE_ANIM_BASE_MS = 70;
const MOVE_ANIM_PER_CELL_MS = 45;
let skipNextMoveAnim = true;   // the first placement (and fight resets) just snap

function movePlayerFigure(cell) {
  const canAnimate = !skipNextMoveAnim && playerFigureEl.parentElement
    && typeof playerFigureEl.animate === 'function';
  skipNextMoveAnim = false;
  if (!canAnimate) { cell.prepend(playerFigureEl); return; }

  const from = playerFigureEl.getBoundingClientRect();
  cell.prepend(playerFigureEl);
  // Cosmetic only — never let an animation hiccup break the render loop.
  try { animateFigureMove(from); } catch (err) { console.warn('move animation failed', err); }
}

function animateFigureMove(from) {
  const to = playerFigureEl.getBoundingClientRect();
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return;

  // Cells are ~80px wide / ~108px tall; scale duration with squares travelled.
  const cellsTravelled = Math.max(Math.abs(dx) / 80, Math.abs(dy) / 108);
  const duration = MOVE_ANIM_BASE_MS + MOVE_ANIM_PER_CELL_MS * cellsTravelled;
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const stretch = horizontal ? 'scale(1.18, 0.92)' : 'scale(0.92, 1.14)';

  playerFigureEl.animate([
    { transform: `translate(${dx}px, ${dy}px) ${stretch}`, filter: 'blur(4px)', opacity: 0.75 },
    { transform: `translate(${dx * 0.35}px, ${dy * 0.35}px) ${stretch}`, filter: 'blur(2.5px)', opacity: 0.95, offset: 0.55 },
    { transform: 'none', filter: 'blur(0)', opacity: 1 },
  ], { duration, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });

  // Afterimage on the square just left: a blurred copy that fades out.
  const gridRect = gridEl.getBoundingClientRect();
  const ghost = document.createElement('div');
  ghost.className = 'player-ghost';
  ghost.style.left = from.left - gridRect.left - gridEl.clientLeft + 'px';
  ghost.style.top = from.top - gridRect.top - gridEl.clientTop + 'px';
  ghost.style.width = from.width + 'px';
  ghost.style.height = from.height + 'px';
  gridEl.appendChild(ghost);
  ghost.animate([
    { opacity: 0.45, filter: 'blur(1px)', transform: 'none' },
    { opacity: 0, filter: 'blur(5px)', transform: `translate(${-dx * 0.25}px, ${-dy * 0.25}px)` },
  ], { duration: duration * 1.6, easing: 'ease-out' }).onfinish = () => ghost.remove();
}

// Build the hotbar buttons once, one flex row per HOTBAR_LAYOUT entry. Keys
// without an ability get an inert empty slot. Populates buttonRefs: key ->
// { el, overlays, cd text, charge pips }.
const buttonRefs = {};
let counterRef = null;   // the Counterattack slot: { el, name, dmg, pips }
function buildHotbar() {
  hotbarEl.innerHTML = '';
  for (const rowKeys of HOTBAR_LAYOUT) {
    const row = document.createElement('div');
    row.className = 'hotbar-row';
    hotbarEl.appendChild(row);
    for (const key of rowKeys) {
      if (key === COUNTER_KEY) {
        // Looks like an empty slot until a perfect dodge lights it up; then
        // its color, label, damage and level pips track the streak level.
        const btn = document.createElement('div');
        btn.className = 'ability counter';
        btn.innerHTML = `
          <div class="key">${COUNTER_KEY.toUpperCase()}</div>
          <div class="name"></div>
          <div class="dmg"></div>
          <div class="charges">${'<span class="dot"></span>'.repeat(COUNTER_DAMAGE.length)}</div>
        `;
        btn.addEventListener('pointerdown', useCounter);
        row.appendChild(btn);
        counterRef = {
          el: btn,
          name: btn.querySelector('.name'),
          dmg: btn.querySelector('.dmg'),
          pips: Array.from(btn.querySelectorAll('.dot')),
        };
        continue;
      }
      const ab = ABILITIES.find(a => a.key === key);
      if (!ab) {
        const slot = document.createElement('div');
        slot.className = 'ability empty';
        row.appendChild(slot);
        continue;
      }
      const btn = document.createElement('div');
      btn.className = 'ability';
      btn.dataset.key = ab.key;
      btn.innerHTML = `
        <div class="cd-overlay cd-gcd"></div>
        <div class="cd-overlay cd-internal"></div>
        <div class="key">${ab.key.toUpperCase()}</div>
        <div class="charges"></div>
        <div class="name">${ab.name}</div>
        <div class="dmg">${ab.haste ? 'Faster GCD' : ab.stun ? `Stun ${STUN_DURATION / 1000}s` : ab.block ? 'Block 1 hit' : `${ab.damage}${(ab.hits ?? 1) > 1 ? `×${ab.hits}` : ''} dmg${ab.aoe ? ' all' : ''}`}</div>
        <div class="cd-text"></div>
      `;
      btn.addEventListener('pointerdown', () => useAbility(ab.key));
      row.appendChild(btn);
      // Multi-charge abilities get one pip per charge slot along the bottom edge;
      // render() fills/empties them as charges come and go.
      const chargesEl = btn.querySelector('.charges');
      const maxCharges = ab.charges ?? 1;
      if (maxCharges > 1) {
        for (let i = 0; i < maxCharges; i++) {
          const dot = document.createElement('span');
          dot.className = 'dot';
          chargesEl.appendChild(dot);
        }
      }
      buttonRefs[ab.key] = {
        el: btn,
        overlayGcd: btn.querySelector('.cd-overlay.cd-gcd'),
        overlayInternal: btn.querySelector('.cd-overlay.cd-internal'),
        cdText: btn.querySelector('.cd-text'),
        chargeDots: Array.from(chargesEl.children),
      };
    }
  }
}

// Build one card per enemy in the battlefield row. Cards are permanent DOM;
// render() drives their health bars and targeted/dead looks off state.enemies.
const enemyRefs = [];
function buildEnemies() {
  enemiesEl.innerHTML = '';
  enemyRefs.length = 0;
  for (let i = 0; i < state.enemies.length; i++) buildEnemyCard(i);
}

// Append the card for state.enemies[i] (also used when reinforcements arrive).
function buildEnemyCard(i) {
  {
    const card = document.createElement('div');
    card.className = `enemy ${state.enemies[i].art}`;
    card.innerHTML = `
      <div class="enemy-figure-wrap">
        <div class="enemy-figure"></div>
        <div class="fx-layer"></div>
        ${FIGHTS[fightIndex].tutorialTarget === i ? '<div class="tutorial-arrow">▼</div>' : ''}
      </div>
      <div class="enemy-cast-bar">
        <div class="enemy-cast-fill"></div>
        <div class="enemy-cast-text"></div>
      </div>
      <div class="enemy-health-bar">
        <div class="enemy-health-fill"></div>
        <div class="enemy-health-text"></div>
      </div>
      <div class="enemy-label">${state.enemies[i].name}</div>
    `;
    card.addEventListener('pointerdown', () => {
      if (!state.enemies[i].dead) setTarget(i);
    });
    enemiesEl.appendChild(card);
    enemyRefs.push({
      el: card,
      fill: card.querySelector('.enemy-health-fill'),
      text: card.querySelector('.enemy-health-text'),
      castBar: card.querySelector('.enemy-cast-bar'),
      castFill: card.querySelector('.enemy-cast-fill'),
      castText: card.querySelector('.enemy-cast-text'),
      fxLayer: card.querySelector('.fx-layer'),
      label: card.querySelector('.enemy-label'),
      tutorialArrow: card.querySelector('.tutorial-arrow'),
    });
  }
  // 4+ cards don't fit beside the grid at full width — tighten the row.
  enemiesEl.classList.toggle('crowded', state.enemies.length > 3);
}

// Reinforcements: a fight with `reinforcements` spawns that wave (once) the
// moment any of its starting enemies dies. New enemies join at the right end
// (so existing targets keep their indices) and, if combat is under way, roll
// their first action from now like everyone else did at the start.
function checkReinforcements() {
  const wave = FIGHTS[fightIndex].reinforcements;
  if (!wave || state.reinforced) return;
  state.reinforced = true;
  spawnWave(wave);
}

// HP-threshold waves: a fight's `waves` entries each spawn once when enemy
// `of` drops to `atHpFraction` of its max HP or below — but only while it's
// still alive (the killing blow brings no one). One big hit crossing several
// thresholds brings every wave it crossed.
function checkHpWaves(i) {
  const waves = FIGHTS[fightIndex].waves;
  const enemy = state.enemies[i];
  if (!waves || enemy.dead) return;
  waves.forEach((wave, w) => {
    if (wave.of !== i || state.wavesSpawned.includes(w)) return;
    if (enemy.hp > enemy.maxHp * wave.atHpFraction) return;
    state.wavesSpawned.push(w);
    spawnWave(wave.enemies);
  });
}

function spawnWave(types) {
  for (const type of types) {
    const enemy = makeEnemy(type, ENEMY_TYPES[type].name);
    // Reinforcements come in at a fraction of their type's normal health.
    enemy.maxHp = enemy.hp = Math.round(enemy.maxHp * REINFORCEMENT_HP_MULTIPLIER);
    if (state.combatStart !== null) enemy.nextAttackAt = simTime + actionCd(enemy);
    state.enemies.push(enemy);
    buildEnemyCard(state.enemies.length - 1);
    enemyRefs[state.enemies.length - 1].el.classList.add('spawned');
  }
  // Re-letter across the whole fight so names stay unique: a lone "Orc"
  // becomes "Orc A" once a second orc shows up (labels re-render each frame).
  const names = enemyNames(state.enemies.map(e => e.type));
  state.enemies.forEach((e, i) => { e.name = names[i]; });
}

// ---- Hit marks ----
// Purely cosmetic one-shot elements over an enemy's portrait, removed when
// their CSS animation ends. They run on the real clock (like the hit shake),
// not simTime. Kinds:
//   slash   — single-target hit: one diagonal streak at a slightly random angle
//   shock   — AoE hit: an expanding ring
//   counter — Counterattack: an X of two streaks in the level's color (fx.level 1..3)
// Every mark scales in proportion to the hit's damage: FX_BASE_SCALE at
// FX_BASE_DAMAGE, so 4x the damage draws a mark 4x the size. Capped at
// FX_MAX_DAMAGE's size so dev "Win round" kills (thousands of damage) stay sane.
const COUNTER_FX_COLORS = ['#ffd166', '#ffa53a', '#ff4a3a'];
const FX_BASE_DAMAGE = 25;
const FX_BASE_SCALE = 1.5;
const FX_MAX_DAMAGE = 200;

function spawnHitFx(i, fx, amount) {
  const layer = enemyRefs[i]?.fxLayer;
  if (!layer) return;
  const scale = FX_BASE_SCALE * Math.min(amount, FX_MAX_DAMAGE) / FX_BASE_DAMAGE;
  const add = (cls, styles) => {
    const el = document.createElement('div');
    el.className = cls;
    el.style.setProperty('--fx-scale', scale);
    for (const [k, v] of Object.entries(styles)) el.style.setProperty(k, v);
    el.addEventListener('animationend', () => el.remove());
    layer.appendChild(el);
  };
  const jitter = () => Math.random() * 24 - 12;   // degrees
  if (fx.kind === 'shock') {
    add('fx-shock', {});
  } else if (fx.kind === 'counter') {
    const color = { '--fx-color': COUNTER_FX_COLORS[fx.level - 1] };
    add('fx-slash', { ...color, '--fx-angle': -40 + jitter() / 2 + 'deg' });
    add('fx-slash late', { ...color, '--fx-angle': 40 + jitter() / 2 + 'deg' });
  } else {
    add('fx-slash', { '--fx-angle': -35 + jitter() + 'deg' });
  }
}

// ---- Targeting ----

function setTarget(i) {
  state.targetIndex = i;
}

// Index of the first living enemy at or right of `start`, scanning left-to-right
// and wrapping; null when none are alive.
function nextLivingFrom(start) {
  const n = state.enemies.length;
  for (let step = 0; step < n; step++) {
    const i = (start + step) % n;
    if (!state.enemies[i].dead) return i;
  }
  return null;
}

// The enemy damaging abilities would hit right now, or null.
function currentTarget() {
  if (state.targetIndex === null) return null;
  const enemy = state.enemies[state.targetIndex];
  return enemy.dead ? null : enemy;
}

// Tab: nothing targeted → leftmost living enemy; otherwise the next living enemy
// to the right, wrapping past the end. Dead enemies are skipped.
function cycleTarget() {
  const start = state.targetIndex === null ? 0 : state.targetIndex + 1;
  setTarget(nextLivingFrom(start));
}

// ---- Core action ----

// Is this ability usable right now? Blocked by combat being over, the global
// cooldown, or having no charges left (for 1-charge abilities that's just "on
// cooldown"). No target needed: firing untargeted auto-targets in fire().
// Has this ability been unlocked yet (see `unlockFight`)?
const isUnlocked = ab => fightIndex + 1 >= (ab.unlockFight ?? 1);
// Is Block's shield up right now?
const isShielded = () => state.player.shieldUntil > simTime;

// Off-GCD abilities (`offGcd: true`) ignore the GCD entirely; locked ones never fire.
function canFire(ab) {
  return !state.over && isUnlocked(ab) && (ab.offGcd || state.gcdRemaining <= 0) && ab.charges > 0;
}

// How long (ms) until this ability would be usable: whichever blocker lasts longer.
// With a charge in stock the recharge timer doesn't block, only the GCD does.
function timeUntilUsable(ab) {
  const gcd = ab.offGcd ? 0 : state.gcdRemaining;
  return ab.charges > 0 ? gcd : Math.max(gcd, ab.cdRemaining);
}

function fire(ab) {
  if (state.combatStart === null) startCombat();
  // Apply the buff before starting the GCD so Frenzy's own cast already rolls a fast GCD.
  if (ab.haste) state.hasteRemaining = HASTE_DURATION;
  if (!ab.offGcd) {
    state.gcdDuration = state.hasteRemaining > 0 ? HASTED_GCD_DURATION : GCD_DURATION;
    state.gcdRemaining = state.gcdDuration;
  }
  if (ab.block) state.player.shieldUntil = simTime + BLOCK_DURATION;
  if (ab.key === FIGHTS[fightIndex].tutorialAbility) state.tutorialAbilityUsed = true;
  // Spend a charge; start the recharge timer only if one isn't already running
  // (casting mid-recharge must not reset the progress toward the next charge).
  if (ab.internalCd > 0) {
    ab.charges--;
    if (ab.cdRemaining <= 0) ab.cdRemaining = ab.internalCd;
  }
  if (ab.damage > 0 || ab.stun) {
    // Untargeted cast: auto-target the first enemy in Tab order, then hit.
    // Combat not being over (checked in canFire) guarantees one exists.
    if (currentTarget() === null) setTarget(nextLivingFrom(0));
    if (ab.stun) {
      stunEnemy(state.targetIndex);
    } else if ((ab.hits ?? 1) > 1) {
      // Multi-hit: schedule the hits. A bound effect always lands on the
      // enemy targeted right now (retargeting later doesn't redirect it); a
      // random effect re-picks a living enemy at each hit instead.
      state.effects.push({
        targetIndex: ab.randomTarget ? null : state.targetIndex,
        random: !!ab.randomTarget,
        damage: ab.damage,
        hitsLeft: ab.hits,
        interval: ab.hitInterval,
        nextHitAt: simTime + ab.hitInterval / 2,
      });
    } else {
      dealDamage(ab);
    }
  }
}

// Player input. Fires immediately if able. Otherwise queues the intent — but only
// if the ability is within MAX_BUFFER_LEAD of being usable; further-off presses are
// ignored and leave any existing buffer untouched. Once set, the buffer never clears
// itself on a timer: it persists until it fires or a fresh qualifying input replaces it.
function useAbility(key) {
  if (state.over) return;
  const ab = state.abilities.find(a => a.key === key);
  if (!ab || !isUnlocked(ab)) return;   // locked: the key does nothing (not even buffering)

  if (canFire(ab)) {
    fire(ab);
    // Pressing the buffered ability live satisfies that queued intent, so clear it.
    if (state.buffer && state.buffer.ability === ab) state.buffer = null;
    return;
  }

  // Blocked: only queue it if it's about to come up (one slot, last qualifying input wins).
  if (timeUntilUsable(ab) < MAX_BUFFER_LEAD) {
    state.buffer = { ability: ab };
  }
}

// Run each frame: fire the buffered input the moment its ability is usable.
function processBuffer() {
  if (!state.buffer) return;
  if (canFire(state.buffer.ability)) {
    fire(state.buffer.ability);
    state.buffer = null;
  }
}

// One hit on one enemy: hp, damage meter, shake + hit-mark feedback, death flag.
// `fx` picks the hit mark (see spawnHitFx); omit it for a plain slash.
function damageEnemy(i, amount, fx = { kind: 'slash' }) {
  const enemy = state.enemies[i];
  enemy.hp = Math.max(0, enemy.hp - amount);
  state.totalDamage += amount;

  const el = enemyRefs[i].el;
  el.classList.remove('hit');
  void el.offsetWidth; // force reflow to restart animation
  el.classList.add('hit');
  spawnHitFx(i, fx, amount);

  if (enemy.hp <= 0) {
    enemy.dead = true;
    enemy.channel = null;   // a dead healer's channel never completes
    state.lastKilled = i;
    checkReinforcements();
  } else {
    if (enemy.enrage && !enemy.enraged && enemy.hp <= enemy.maxHp * enemy.enrage.atHpFraction) {
      enemy.enraged = true;   // permanent for the rest of the fight
    }
    checkHpWaves(i);
  }
}

// Stun an enemy for STUN_DURATION. Interrupts a channel in progress (its next
// action is then rolled from when the stun ends); otherwise the enemy's action
// timer is paused — pushed back by however much new stun time this adds, so
// re-stunning a stunned enemy only extends by the overlap.
function stunEnemy(i) {
  const e = state.enemies[i];
  const prevEnd = Math.max(e.stunnedUntil, simTime);
  const newEnd = simTime + STUN_DURATION;
  if (e.channel) {
    e.channel = null;
    e.interruptedAt = simTime;
    e.nextAttackAt = newEnd + actionCd(e);
  } else if (newEnd > prevEnd) {
    e.nextAttackAt += newEnd - prevEnd;
  }
  e.stunnedUntil = Math.max(e.stunnedUntil, newEnd);
}

// Group Heal completes: every living enemy regains HEAL_AMOUNT, capped at max.
function completeHeal() {
  state.enemies.forEach((enemy, i) => {
    if (enemy.dead) return;
    enemy.hp = Math.min(enemy.maxHp, enemy.hp + HEAL_AMOUNT);
    const el = enemyRefs[i].el;
    el.classList.remove('healed');
    void el.offsetWidth;
    el.classList.add('healed');
  });
}

// Apply an ability's damage: every living enemy for AoE, otherwise the current
// target (fire() already guaranteed one exists).
function dealDamage(ab) {
  if (ab.aoe) {
    state.enemies.forEach((enemy, i) => {
      if (!enemy.dead) damageEnemy(i, ab.damage, { kind: 'shock' });
    });
  } else {
    damageEnemy(state.targetIndex, ab.damage);
  }
  resolveDeaths();
}

// Run after any batch of hits (direct cast, AoE, or effect tick): a hit can kill
// the current target — or, for effect ticks, some other enemy — so re-point the
// target and detect the end of combat here rather than per damage source.
function resolveDeaths() {
  if (state.targetIndex !== null && state.enemies[state.targetIndex].dead) {
    // Auto-target the next living enemy so the rotation keeps flowing;
    // null (via nextLivingFrom) once everything is down.
    setTarget(nextLivingFrom(state.targetIndex + 1));
  }
  if (state.targetIndex === null && state.enemies.every(e => e.dead) && !state.over) {
    endCombat('victory');
  }
}

// First ability press: start the clock and roll every enemy's first action.
function startCombat() {
  state.combatStart = simTime;
  for (const e of state.enemies) e.nextAttackAt = simTime + actionCd(e);
}

function endCombat(outcome) {
  state.over = true;
  state.outcome = outcome;
  state.combatElapsed = simTime - state.combatStart;
  state.attacks = [];   // nothing left to land once the fight is decided
  state.buffer = null;
}

// ---- Player movement ----

const DIRECTIONS = {
  up:    [-1, 0],
  down:  [1, 0],
  left:  [0, -1],
  right: [0, 1],
};

const inGrid = (r, c) => r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;

// Step one square; moves that would leave the grid are ignored. Not on the GCD.
function movePlayer(dir) {
  if (state.over) return;
  const [dr, dc] = DIRECTIONS[dir];
  const r = state.player.row + dr;
  const c = state.player.col + dc;
  if (!inGrid(r, c) || isBlocked(r, c)) return;
  // Leaving a targeted square: within the last COUNTER_WINDOW ms before it
  // lands is a perfect dodge, any earlier is a plain dodge. Only flagged here —
  // resolved when the attack lands, and only if it actually misses (stepping
  // back in and eating it counts as a hit instead).
  for (const a of state.attacks) {
    if (a.row !== state.player.row || a.col !== state.player.col) continue;
    if (a.landsAt - simTime <= COUNTER_WINDOW) a.perfectDodge = true;
    else a.plainDodge = true;
  }
  state.player.row = r;
  state.player.col = c;
}

// ---- Counterattack ----

// Fire the Counterattack if one is available: its level's damage to the enemy
// whose attack was last perfectly dodged, or the current target (auto-picked
// if none) if that enemy has died since. Off the GCD. Spends the streak.
function useCounter() {
  const counter = state.counter;
  if (state.over || !counter) return;
  state.counter = null;
  let i = counter.sourceIndex;
  if (state.enemies[i].dead) {
    if (currentTarget() === null) setTarget(nextLivingFrom(0));
    i = state.targetIndex;
  }
  damageEnemy(i, COUNTER_DAMAGE[counter.level - 1], { kind: 'counter', level: counter.level });
  resolveDeaths();
}

// ---- Enemy attacks ----

const randomAttackCd = () => ATTACK_CD_MIN + Math.random() * (ATTACK_CD_MAX - ATTACK_CD_MIN);
// Time until an enemy's next action: the random cooldown, sped up once enraged.
const actionCd = e => randomAttackCd() * (e.enraged ? e.enrage.cdMultiplier : 1);
// How long an enemy's attack takes to land after its target appears, sped up once enraged.
const windupFor = (e, base) => base * (e.enraged ? e.enrage.windupMultiplier : 1);
const isTargeted = (r, c) => state.attacks.some(a => a.row === r && a.col === c);
const pickRandom = arr => arr[Math.floor(Math.random() * arr.length)];

// Where a new attack goes: the player's square, unless that already has a
// pending target — then a random untargeted orthogonally-adjacent square.
// Falls back to any untargeted square, or null if the whole grid is covered.
// Craters aren't valid fallback squares (the player can't be standing there).
function pickAttackCell() {
  const { row, col } = state.player;
  if (!isTargeted(row, col)) return { row, col };
  const open = p => inGrid(p.row, p.col) && !isTargeted(p.row, p.col) && !isBlocked(p.row, p.col);
  const adjacent = Object.values(DIRECTIONS)
    .map(([dr, dc]) => ({ row: row + dr, col: col + dc }))
    .filter(open);
  if (adjacent.length) return pickRandom(adjacent);
  const free = allCells().filter(open);
  return free.length ? pickRandom(free) : null;
}

const allCells = () => {
  const cells = [];
  for (let r = 0; r < GRID_SIZE; r++) for (let c = 0; c < GRID_SIZE; c++) cells.push({ row: r, col: c });
  return cells;
};
const isBlocked = (r, c) => state.craters.some(k => k.row === r && k.col === c);

// Queue an attack from `actor` on one square, landing at `landsAt`.
// `extra` can override the base damage and attach a landing `effect`; an
// enraged actor adds its bonus damage on top of whichever base applies.
function placeAttack(actor, cell, landsAt, windup = ATTACK_WINDUP, extra = {}) {
  const baseDamage = extra.damage ?? actor.attackDamage;
  state.attacks.push({
    row: cell.row,
    col: cell.col,
    landsAt,
    windup,                 // for the indicator's countdown visuals
    sourceIndex: state.enemies.indexOf(actor),
    perfectDodge: false,
    ...extra,
    damage: baseDamage + (actor.enraged ? actor.enrage.bonusDamage : 0),
  });
}

// Use the actor's next special move: place all its attacks at once and show
// the windup on the actor's cast bar.
function performSpecial(actor, actAt) {
  const sp = SPECIALS[actor.specials[actor.specialCount % actor.specials.length]];
  actor.specialCount++;
  const windup = windupFor(actor, sp.windup);
  const landsAt = actAt + windup;
  const extra = {};
  if (sp.damage !== undefined) extra.damage = sp.damage;
  if (sp.effect) extra.effect = sp.effect;
  for (const cell of sp.cells()) placeAttack(actor, cell, landsAt, windup, extra);
  actor.special = { name: sp.name, startedAt: actAt, endsAt: landsAt };
}

// Ground Slam knockback: move the player to a random walkable square other
// than the one they're on, preferring squares no attack is aimed at.
function knockPlayer() {
  const p = state.player;
  const walkable = allCells().filter(c => !isBlocked(c.row, c.col) && !(c.row === p.row && c.col === p.col));
  const safe = walkable.filter(c => !isTargeted(c.row, c.col));
  const dest = pickRandom(safe.length ? safe : walkable);
  if (dest) { p.row = dest.row; p.col = dest.col; }
}

// An attack lands: flash its square, and hit the player if they're on it.
function landAttack(attack) {
  const cell = cellRefs[attack.row][attack.col].el;
  cell.classList.remove('impact');
  void cell.offsetWidth; // restart the flash animation
  cell.classList.add('impact');

  const p = state.player;
  const hitPlayer = p.row === attack.row && p.col === attack.col;
  const lethal = !isShielded() && attack.damage >= p.hp;
  if (attack.effect === 'slam') {
    // The square cracks open whether or not the player was on it; a caught
    // player is thrown clear first (they can't stand in a crater) — even
    // when Block soaks the damage.
    if (hitPlayer && !lethal) knockPlayer();
    state.craters = state.craters.filter(k => k.row !== attack.row || k.col !== attack.col);
    state.craters.push({ row: attack.row, col: attack.col, until: attack.landsAt + CRATER_DURATION });
    // Oldest craters fill back in first if the cap is exceeded.
    while (state.craters.length > MAX_CRATERS) state.craters.shift();
  }
  if (!hitPlayer) {
    if (attack.perfectDodge) {
      // Perfect dodge: grant the counter or level it up (capped).
      const level = Math.min(COUNTER_DAMAGE.length, (state.counter?.level ?? 0) + 1);
      state.counter = { level, sourceIndex: attack.sourceIndex };
    } else if (attack.plainDodge) {
      state.counter = null;   // a non-perfect dodge breaks the streak
    }
    return;
  }
  if (isShielded()) {
    // Block soaks the whole hit and is used up. Neither breaks nor builds
    // the counter streak.
    p.shieldUntil = 0;
    playerFigureEl.classList.remove('block-flash');
    void playerFigureEl.offsetWidth;
    playerFigureEl.classList.add('block-flash');
    return;
  }
  state.counter = null;       // getting hit breaks the streak too
  p.hp = Math.max(0, p.hp - attack.damage);
  playerFigureEl.classList.remove('hit');
  void playerFigureEl.offsetWidth;
  playerFigureEl.classList.add('hit');
  if (p.hp <= 0) {
    p.dead = true;
    endCombat('defeat');
  }
}

// When an enemy's next event happens: its channel finishing, else its next action.
const nextEnemyEventAt = e => (e.channel ? e.channel.endsAt : e.nextAttackAt);

// Per-tick enemy AI. Once combat has started, each living enemy acts whenever
// its timer comes up — an attack (target placed on the grid) or, for a healer
// on its heal turn, starting a Group Heal channel. Channels complete, and
// pending attacks land, at their own times. All events due this tick are
// processed in exact sim-time order, so a big dev-harness step plays out the
// same as many frames.
function updateEnemyAttacks() {
  if (state.combatStart === null || state.over) return;
  while (!state.over) {
    let actor = null;
    for (const e of state.enemies) {
      if (!e.dead && (!actor || nextEnemyEventAt(e) < nextEnemyEventAt(actor))) actor = e;
    }
    let landing = null;
    for (const a of state.attacks) {
      if (!landing || a.landsAt < landing.landsAt) landing = a;
    }
    const actAt = actor ? nextEnemyEventAt(actor) : Infinity;
    const landAt = landing ? landing.landsAt : Infinity;
    if (Math.min(actAt, landAt) > simTime) break;

    if (landAt <= actAt) {
      state.attacks.splice(state.attacks.indexOf(landing), 1);
      landAttack(landing);
    } else if (actor.channel) {
      actor.channel = null;
      completeHeal();
      actor.nextAttackAt = actAt + actionCd(actor);
    } else {
      actor.actionCount++;
      if (actor.healer && actor.actionCount % HEAL_EVERY === 0) {
        actor.channel = { startedAt: actAt, endsAt: actAt + HEAL_CHANNEL };
      } else if (actor.specials && actor.actionCount % SPECIAL_EVERY === 0) {
        performSpecial(actor, actAt);
        actor.nextAttackAt = actAt + actionCd(actor);
      } else {
        // A regular attack targets one square (see pickAttackCell); an enraged
        // enemy with `attackSquares` adds extra targets on random open squares.
        const windup = windupFor(actor, ATTACK_WINDUP);
        const cell = pickAttackCell();
        if (cell) placeAttack(actor, cell, actAt + windup, windup);
        const extra = actor.enraged ? (actor.enrage.attackSquares ?? 1) - 1 : 0;
        for (let n = 0; n < extra; n++) {
          const open = allCells().filter(p => !isTargeted(p.row, p.col) && !isBlocked(p.row, p.col));
          if (!open.length) break;
          placeAttack(actor, pickRandom(open), actAt + windup, windup);
        }
        actor.nextAttackAt = actAt + actionCd(actor);
      }
    }
  }
}

// ---- Game loop ----
// All timing runs off `simTime`, a simulated clock advanced by advance(). In live play
// it's fed real frame deltas; the dev harness can freeze it and step it by hand.
let simTime = 0;
let paused = false;      // when true, the rAF loop renders but does not advance time
let lastFrame = null;

// Advance the simulation by dt milliseconds: age cooldowns, then resolve the buffer.
function advance(dt) {
  simTime += dt;
  if (state.hasteRemaining > 0) state.hasteRemaining = Math.max(0, state.hasteRemaining - dt);
  if (state.gcdRemaining > 0) state.gcdRemaining = Math.max(0, state.gcdRemaining - dt);
  for (const ab of state.abilities) {
    if (ab.cdRemaining > 0) {
      // Age the recharge timer; each time it elapses, grant a charge and roll the
      // overshoot into the next recharge (keeps charge grants exactly one
      // internalCd apart instead of drifting by a frame per charge). Timer
      // stops at max charges.
      let remaining = ab.cdRemaining - dt;
      while (remaining <= 0 && ab.charges < ab.maxCharges) {
        ab.charges++;
        remaining = ab.charges < ab.maxCharges ? remaining + ab.internalCd : 0;
      }
      ab.cdRemaining = Math.max(0, remaining);
    }
  }
  // Land any multi-hit effect hits whose time has come. The while-loop delivers
  // every hit at its exact sim time even when stepped past several at once
  // (same overshoot pattern as charge recharging). A bound effect fizzles
  // (remaining hits discarded) once its enemy is dead; a random effect fizzles
  // only once no enemy is left alive to pick from.
  if (state.effects.length > 0) {
    for (const fx of state.effects) {
      while (fx.hitsLeft > 0 && fx.nextHitAt <= simTime) {
        let idx;
        if (fx.random) {
          const living = state.enemies.reduce((acc, e, i) => (e.dead ? acc : (acc.push(i), acc)), []);
          if (living.length === 0) { fx.hitsLeft = 0; break; }
          idx = living[Math.floor(Math.random() * living.length)];
        } else {
          if (state.enemies[fx.targetIndex].dead) { fx.hitsLeft = 0; break; }
          idx = fx.targetIndex;
        }
        damageEnemy(idx, fx.damage);
        fx.hitsLeft--;
        fx.nextHitAt += fx.interval;
      }
    }
    state.effects = state.effects.filter(fx => fx.hitsLeft > 0);
    resolveDeaths();
  }
  updateEnemyAttacks();
  if (state.craters.length) state.craters = state.craters.filter(k => k.until > simTime);
  // Cooldowns just advanced — give the buffered input a chance to fire.
  processBuffer();
}

function tick(now) {
  if (lastFrame === null) lastFrame = now;
  const dt = now - lastFrame;
  lastFrame = now;

  if (!paused) advance(dt);

  render();
  requestAnimationFrame(tick);
}

// Remaining cooldown as display text: seconds with no decimal part when 3s or
// more remain (e.g. "4 s"), tenths below that (e.g. "2.7 s").
function formatCdText(ms) {
  const secs = ms / 1000;
  return secs >= 3 ? `${Math.floor(secs)} s` : `${secs.toFixed(1)} s`;
}

function render() {
  // Enemy cards: health bars plus targeted/dead looks
  state.enemies.forEach((enemy, i) => {
    const ref = enemyRefs[i];
    ref.fill.style.width = (enemy.hp / enemy.maxHp) * 100 + '%';
    ref.text.textContent = `${Math.ceil(enemy.hp)} / ${enemy.maxHp}`;
    ref.el.classList.toggle('targeted', state.targetIndex === i && !enemy.dead);
    ref.el.classList.toggle('dead', enemy.dead);
    // Crowded fights hide dead cards, except the final kill once the fight is won.
    ref.el.classList.toggle('final-kill', state.outcome === 'victory' && state.lastKilled === i);
    const enraged = enemy.enraged && !enemy.dead;
    ref.el.classList.toggle('enraged', enraged);
    ref.label.textContent = enraged ? `${enemy.name} (Enraged)` : enemy.name;
    // Tutorial arrow: shown over the fight's tutorialTarget until it's first
    // targeted (or dies).
    if (i === FIGHTS[fightIndex].tutorialTarget && ref.tutorialArrow) {
      if (state.targetIndex === i) state.tutorialTargeted = true;
      ref.tutorialArrow.hidden = state.tutorialTargeted || enemy.dead;
    }

    // Cast bar: Group Heal progress while channeling; "Interrupted!" briefly
    // after a stun breaks a channel; then the stun countdown. Hidden (but
    // still taking space, so cards don't jump) otherwise.
    const stunLeft = enemy.dead ? 0 : enemy.stunnedUntil - simTime;
    let castMode = '';
    if (!enemy.dead && !state.over) {
      if (enemy.channel) {
        const frac = (simTime - enemy.channel.startedAt) / HEAL_CHANNEL;
        castMode = 'channeling';
        ref.castFill.style.width = Math.min(1, frac) * 100 + '%';
        ref.castText.textContent = `Group Heal ${((enemy.channel.endsAt - simTime) / 1000).toFixed(1)}s`;
      } else if (enemy.special && simTime < enemy.special.endsAt) {
        const sp = enemy.special;
        castMode = 'special';
        ref.castFill.style.width = Math.min(1, (simTime - sp.startedAt) / (sp.endsAt - sp.startedAt)) * 100 + '%';
        ref.castText.textContent = `${sp.name} ${((sp.endsAt - simTime) / 1000).toFixed(1)}s`;
      } else if (enemy.interruptedAt !== null && simTime - enemy.interruptedAt < INTERRUPT_FLASH) {
        castMode = 'interrupted';
        ref.castFill.style.width = '100%';
        ref.castText.textContent = 'Interrupted!';
      } else if (stunLeft > 0) {
        castMode = 'stunned';
        ref.castFill.style.width = (stunLeft / STUN_DURATION) * 100 + '%';
        ref.castText.textContent = `Stunned ${(stunLeft / 1000).toFixed(1)}s`;
      }
    }
    ref.castBar.className = `enemy-cast-bar ${castMode}`;
    ref.el.classList.toggle('channeling', castMode === 'channeling');
    ref.el.classList.toggle('stunned', !enemy.dead && !state.over && stunLeft > 0);
  });

  // Player: figure in its grid cell, health bar, defeated look
  const p = state.player;
  const playerCell = cellRefs[p.row][p.col].el;
  if (playerFigureEl.parentElement !== playerCell) movePlayerFigure(playerCell);
  playerFigureEl.classList.toggle('dead', p.dead);
  playerFigureEl.classList.toggle('shielded', isShielded() && !state.over);
  playerHpFillEl.style.width = (p.hp / p.maxHp) * 100 + '%';
  playerHpTextEl.textContent = `${p.hp} / ${p.maxHp}`;

  // Craters: dark cracked-pit look on unwalkable squares.
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const crater = state.craters.find(k => k.row === r && k.col === c);
      cellRefs[r][c].el.classList.toggle('crater', !!crater);
    }
  }

  // Target indicators: one per pending attack. --remaining runs 1 → 0 over the
  // windup and drives the closing ring / reddening square in CSS.
  for (const row of cellRefs) {
    for (const ref of row) ref.indicator.classList.remove('active', 'heavy');
  }
  for (const a of state.attacks) {
    const ind = cellRefs[a.row][a.col].indicator;
    ind.classList.add('active');
    if (a.effect === 'slam') ind.classList.add('heavy');
    ind.style.setProperty('--remaining', Math.max(0, (a.landsAt - simTime) / a.windup));
  }

  // Outcome banner + the button that moves on: next fight, retry, or (after the
  // last fight) start over. Only touch the DOM when the mode changes so the
  // button isn't rebuilt under the player's finger every frame.
  const isLast = fightIndex === FIGHTS.length - 1;
  const mode = state.outcome === 'victory' ? (isLast ? 'complete' : 'victory') : state.outcome ?? '';
  if (outcomeEl.dataset.mode !== mode) {
    outcomeEl.dataset.mode = mode;
    outcomeEl.className = state.outcome ?? '';
    outcomeTextEl.textContent = { victory: 'Victory!', complete: 'All fights cleared!', defeat: 'Defeated' }[mode] ?? '';
    outcomeBtnEl.textContent = { victory: 'Next fight →', complete: 'Play again', defeat: 'Retry fight' }[mode] ?? '';
    outcomeBtnEl.hidden = !mode;
  }
  fightLabelEl.textContent = `${fightIndex + 1} / ${FIGHTS.length}`;

  // Dev button: "Skip to boss" elsewhere, "Skip to half health" on the boss
  // fight until there's no un-enraged boss left to skip.
  const canSkipToHalf = !state.over && state.enemies.some(e => e.enrage && !e.dead && !e.enraged);
  bossBtnEl.textContent = onBossFight() ? 'Skip to half health' : 'Skip to boss';
  bossBtnEl.hidden = onBossFight() && !canSkipToHalf;

  // Stats
  let elapsed = state.combatElapsed;
  if (!state.over && state.combatStart !== null) elapsed = simTime - state.combatStart;
  const secs = elapsed / 1000;
  statTimeEl.textContent = secs.toFixed(1);

  // Fraction of the GCD still remaining — shared sweep state for every button's GCD layer.
  const gcdFrac = !state.over && state.gcdRemaining > 0 && state.gcdDuration > 0
    ? state.gcdRemaining / state.gcdDuration : 0;

  // Abilities
  for (const ab of state.abilities) {
    const ref = buttonRefs[ab.key];

    // Two semi-transparent sweep layers. Sweep angle: 0deg = fully shaded, grows
    // clockwise as the cooldown elapses; finished (or hidden) = fully revealed
    // (360deg). A charged ability (>1 max charges) always shows both layers
    // whenever each is ticking. A plain ability shows at most one at a time:
    // whichever cooldown has MORE time left — the one actually governing when
    // the button comes back. Casting a long-cd ability thus shows its internal
    // cd from the first frame; the GCD only appears alone or when it outlasts
    // a nearly-finished internal cd (e.g. a fresh cast of another ability).
    const gcdTicking = !state.over && state.gcdRemaining > 0 && !ab.offGcd;
    const internalTicking = !state.over && ab.internalCd > 0 && ab.cdRemaining > 0;
    let showGcd = gcdTicking;
    let showInternal = internalTicking;
    if (ab.maxCharges === 1 && gcdTicking && internalTicking) {
      showGcd = state.gcdRemaining > ab.cdRemaining;
      showInternal = !showGcd;
    }
    const internalFrac = internalTicking ? ab.cdRemaining / ab.internalCd : 0;
    ref.overlayGcd.style.setProperty('--cd-angle', (showGcd ? (1 - gcdFrac) * 360 : 360) + 'deg');
    ref.overlayInternal.style.setProperty('--cd-angle', (showInternal ? (1 - internalFrac) * 360 : 360) + 'deg');

    const onCd = internalTicking || gcdTicking;

    // Countdown label: the internal cooldown's remaining time, shown whenever
    // that cooldown is ticking — regardless of GCD status. Whole seconds at
    // >= 3s left, tenths below that; red far off, yellow (.soon) near ready.
    ref.cdText.textContent = internalTicking ? formatCdText(ab.cdRemaining) : '';
    ref.cdText.classList.toggle('soon', ab.cdRemaining < 2 * GCD_DURATION);

    ref.el.classList.toggle('on-cooldown', onCd);

    // Charge pips along the bottom edge — filled for each charge in stock,
    // hollow for each still recharging. Empty list on single-charge abilities.
    ref.chargeDots.forEach((dot, i) => dot.classList.toggle('filled', i < ab.charges));

    // Disabled look when not usable right now (a blocking cooldown, no charges, or dead).
    const usable = canFire(ab);
    ref.el.classList.toggle('disabled', !usable);
    ref.el.classList.toggle('ready', usable);

    // Highlight the currently buffered (queued) ability.
    const isBuffered = state.buffer != null && state.buffer.ability.key === ab.key;
    ref.el.classList.toggle('buffered', isBuffered);

    // Affordance: thin outline when pressing this key right now WOULD buffer it — i.e. it's
    // blocked but within MAX_BUFFER_LEAD of ready (mirrors the gate in useAbility).
    const untilUsable = timeUntilUsable(ab);
    const bufferable = !state.over && !isBuffered && untilUsable > 0 && untilUsable < MAX_BUFFER_LEAD;
    ref.el.classList.toggle('bufferable', bufferable);

    // Locked until its unlockFight; the fight's tutorialAbility pulses until used.
    ref.el.classList.toggle('locked', !isUnlocked(ab));
    ref.el.classList.toggle('tutorial-highlight',
      ab.key === FIGHTS[fightIndex].tutorialAbility && !state.tutorialAbilityUsed && !state.over);
  }

  // Counterattack slot: lit while a counter is available, colored by level
  // (yellow → orange → red), with one filled pip per level.
  const counterLevel = !state.over && state.counter ? state.counter.level : 0;
  counterRef.el.classList.toggle('available', counterLevel > 0);
  for (let lv = 1; lv <= COUNTER_DAMAGE.length; lv++) {
    counterRef.el.classList.toggle(`level-${lv}`, counterLevel === lv);
  }
  if (counterLevel > 0) {
    counterRef.name.textContent = `Counter ${counterLevel}`;
    counterRef.dmg.textContent = `${COUNTER_DAMAGE[counterLevel - 1]} dmg`;
  }
  counterRef.pips.forEach((pip, i) => pip.classList.toggle('filled', i < counterLevel));

  // Active buff readout (replaces the key hint below the hotbar).
  buffEl.textContent = state.hasteRemaining > 0
    ? `Frenzy — faster GCD — ${(state.hasteRemaining / 1000).toFixed(1)}s`
    : '';

  // Let the dev harness (if loaded) refresh its readout in step with the game.
  if (typeof updateDevPanel === 'function') updateDevPanel();
}

// ---- Input ----
const KEYS = new Set(ABILITIES.map(a => a.key));
const MOVE_KEYS = {
  w: 'up', a: 'left', s: 'down', d: 'right',
  ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right',
};
document.querySelectorAll('.move-btn').forEach(btn =>
  btn.addEventListener('pointerdown', () => movePlayer(btn.dataset.dir)));

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    cycleTarget();
    return;
  }
  const dir = MOVE_KEYS[e.key] ?? MOVE_KEYS[e.key.toLowerCase()];
  if (dir) {
    e.preventDefault();
    movePlayer(dir);
    return;
  }
  const k = e.key.toLowerCase();
  if (k === COUNTER_KEY) {
    e.preventDefault();
    useCounter();
    return;
  }
  if (KEYS.has(k)) {
    e.preventDefault();
    useAbility(k);
  }
});

// Clicking anywhere that isn't an enemy clears the target — except interactive
// UI and the whole player side (grid, health bar, d-pad), where a slightly-missed
// tap on a touch screen would otherwise silently drop the target.
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.enemy, #player, #hotbar, #stats, #dev-panel')) return;
  setTarget(null);
});

// Reset restarts the current fight.
document.getElementById('reset-btn').addEventListener('click', reset);

// Dev: "Win round" kills every living enemy through the normal damage path —
// a hit for exactly their remaining HP — so death handling (and any future
// death animations) runs exactly as if the player had landed the killing blows.
function winRound() {
  if (state.over) return;
  if (state.combatStart === null) startCombat();
  // Loop until nobody's left: a death can bring in reinforcements mid-sweep.
  while (state.enemies.some(e => !e.dead)) {
    state.enemies.forEach((enemy, i) => {
      if (!enemy.dead) damageEnemy(i, enemy.hp);
    });
  }
  resolveDeaths();
}
document.getElementById('win-btn').addEventListener('click', winRound);

// Dev: one button, two jobs. Before the boss fight it jumps straight there;
// during the boss fight it becomes "Skip to half health", knocking the boss
// down to its enrage threshold with a normal hit (so enrage triggers exactly
// as it would in play). Combat isn't started — the clock begins on your first
// ability press as usual. render() sets the label and hides it once enraged.
const onBossFight = () => fightIndex === FIGHTS.length - 1;
function skipToHalfHealth() {
  state.enemies.forEach((e, i) => {
    if (!e.enrage || e.dead || e.enraged) return;
    damageEnemy(i, e.hp - e.maxHp * e.enrage.atHpFraction);
  });
}
bossBtnEl.addEventListener('click', () => {
  if (onBossFight()) skipToHalfHealth();
  else startFight(FIGHTS.length - 1);
});

// Outcome button: next fight after a win, the same fight after a loss, and
// back to fight 1 after clearing the last one.
outcomeBtnEl.addEventListener('click', () => {
  if (state.outcome === 'victory') startFight((fightIndex + 1) % FIGHTS.length);
  else reset();
});

// Load fight `i` fresh: new line-up and player HP, cooldowns and clock reset.
function startFight(i) {
  fightIndex = i;
  initState();
  simTime = 0;
  buildEnemies();   // the line-up differs per fight, so cards are rebuilt
  const tutorial = FIGHTS[i].tutorial ?? '';
  tutorialEl.textContent = tutorial;
  tutorialEl.hidden = !tutorial;
  playerFigureEl.classList.remove('hit', 'dead', 'block-flash');
  skipNextMoveAnim = true;   // snapping back to the start square isn't a move
  for (const row of cellRefs) for (const ref of row) ref.el.classList.remove('impact');
}

function reset() {
  startFight(fightIndex);
}

// ---- Boot ----
buildGrid();
buildHotbar();
startFight(0);
requestAnimationFrame(tick);
