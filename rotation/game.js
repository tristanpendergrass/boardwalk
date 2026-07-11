// ---- Tuning constants ----
const GCD_DURATION = 1500;             // base global cooldown in ms, triggered by any ability
const HASTED_GCD_DURATION = 1000;      // GCD while the Frenzy buff is active
const HASTE_DURATION = 10000;          // Frenzy buff length in ms
const MAX_BUFFER_LEAD = 1000; // only buffer an input if its ability is within this many ms of being usable
const ENEMY_MAX_HP = 2000;
const ENEMY_COUNT = 3;

// Abilities. internalCd is in ms; 0 means it's only ever limited by the GCD.
// `aoe: true` hits every living enemy instead of just the target.
// `haste: true` marks a Frenzy-style buff ability (faster GCD while active —
// supported but currently unused).
// `charges` (default 1) is the max stock of uses: internalCd becomes the time
// to regain one charge, and the ability stays castable while any charge remains.
const ABILITIES = [
  { key: 'u', name: 'Chop',         damage: 75,  internalCd: 6000 },
  { key: 'i', name: 'Swipe',        damage: 25,  internalCd: 0,     aoe: true },
  { key: 'j', name: 'Thunderclap',  damage: 100, internalCd: 25000, aoe: true },
  { key: 'k', name: 'Charged Bash', damage: 65,  internalCd: 15000, aoe: true, charges: 2 },
  { key: 'l', name: 'Lightning!!!', damage: 125, internalCd: 25000 },
];

// Hotbar slots, one array per row. A key with no matching ability renders as an
// empty (inert) slot.
const HOTBAR_LAYOUT = [
  ['u', 'i', 'o', 'p'],
  ['j', 'k', 'l', ';'],
];

// ---- Runtime state ----
let state;

function initState() {
  state = {
    enemies: Array.from({ length: ENEMY_COUNT }, () => ({
      hp: ENEMY_MAX_HP,
      dead: false,
    })),
    targetIndex: null,        // which enemy damaging abilities hit; null = nothing targeted
    gcdRemaining: 0,
    combatStart: null,        // timestamp of first ability used
    combatElapsed: 0,         // frozen elapsed time once every enemy is dead
    totalDamage: 0,
    over: false,              // combat over: all enemies dead
    buffer: null,             // { ability, expires } — at most one queued input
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
const statDamageEl = document.getElementById('stat-damage');
const statDpsEl = document.getElementById('stat-dps');
const buffEl = document.getElementById('buff-display');

// Build the hotbar buttons once, one flex row per HOTBAR_LAYOUT entry. Keys
// without an ability get an inert empty slot. Populates buttonRefs: key ->
// { el, overlays, cd text, charge pips }.
const buttonRefs = {};
function buildHotbar() {
  hotbarEl.innerHTML = '';
  for (const rowKeys of HOTBAR_LAYOUT) {
    const row = document.createElement('div');
    row.className = 'hotbar-row';
    hotbarEl.appendChild(row);
    for (const key of rowKeys) {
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
        <div class="dmg">${ab.haste ? 'Faster GCD' : `${ab.damage} dmg${ab.aoe ? ' all' : ''}`}</div>
        <div class="cd-text"></div>
      `;
      btn.addEventListener('mousedown', () => useAbility(ab.key));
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
  for (let i = 0; i < ENEMY_COUNT; i++) {
    const card = document.createElement('div');
    card.className = 'enemy';
    card.innerHTML = `
      <div class="enemy-figure"></div>
      <div class="enemy-health-bar">
        <div class="enemy-health-fill"></div>
        <div class="enemy-health-text"></div>
      </div>
      <div class="enemy-label">Dummy ${String.fromCharCode(65 + i)}</div>
    `;
    card.addEventListener('mousedown', () => {
      if (!state.enemies[i].dead) setTarget(i);
    });
    enemiesEl.appendChild(card);
    enemyRefs.push({
      el: card,
      fill: card.querySelector('.enemy-health-fill'),
      text: card.querySelector('.enemy-health-text'),
    });
  }
}

// ---- Targeting ----

function setTarget(i) {
  state.targetIndex = i;
}

// Index of the first living enemy at or right of `start`, scanning left-to-right
// and wrapping; null when none are alive.
function nextLivingFrom(start) {
  for (let step = 0; step < ENEMY_COUNT; step++) {
    const i = (start + step) % ENEMY_COUNT;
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
function canFire(ab) {
  return !state.over && state.gcdRemaining <= 0 && ab.charges > 0;
}

// How long (ms) until this ability would be usable: whichever blocker lasts longer.
// With a charge in stock the recharge timer doesn't block, only the GCD does.
function timeUntilUsable(ab) {
  return ab.charges > 0 ? state.gcdRemaining : Math.max(state.gcdRemaining, ab.cdRemaining);
}

function fire(ab) {
  if (state.combatStart === null) state.combatStart = simTime;
  // Apply the buff before starting the GCD so Frenzy's own cast already rolls a fast GCD.
  if (ab.haste) state.hasteRemaining = HASTE_DURATION;
  state.gcdDuration = state.hasteRemaining > 0 ? HASTED_GCD_DURATION : GCD_DURATION;
  state.gcdRemaining = state.gcdDuration;
  // Spend a charge; start the recharge timer only if one isn't already running
  // (casting mid-recharge must not reset the progress toward the next charge).
  if (ab.internalCd > 0) {
    ab.charges--;
    if (ab.cdRemaining <= 0) ab.cdRemaining = ab.internalCd;
  }
  if (ab.damage > 0) {
    // Untargeted cast: auto-target the first enemy in Tab order, then hit.
    // Combat not being over (checked in canFire) guarantees one exists.
    if (currentTarget() === null) setTarget(nextLivingFrom(0));
    dealDamage(ab);
  }
}

// Player input. Fires immediately if able. Otherwise queues the intent — but only
// if the ability is within MAX_BUFFER_LEAD of being usable; further-off presses are
// ignored and leave any existing buffer untouched. Once set, the buffer never clears
// itself on a timer: it persists until it fires or a fresh qualifying input replaces it.
function useAbility(key) {
  if (state.over) return;
  const ab = state.abilities.find(a => a.key === key);
  if (!ab) return;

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

// One hit on one enemy: hp, damage meter, shake feedback, death flag.
function damageEnemy(i, amount) {
  const enemy = state.enemies[i];
  enemy.hp = Math.max(0, enemy.hp - amount);
  state.totalDamage += amount;

  const el = enemyRefs[i].el;
  el.classList.remove('hit');
  void el.offsetWidth; // force reflow to restart animation
  el.classList.add('hit');

  if (enemy.hp <= 0) enemy.dead = true;
}

// Apply an ability's damage: every living enemy for AoE, otherwise the current
// target (fire() already guaranteed one exists). Retargeting happens after all
// hits land, since an AoE can drop several enemies — including the target — at once.
function dealDamage(ab) {
  const targetIndex = state.targetIndex;
  if (ab.aoe) {
    state.enemies.forEach((enemy, i) => {
      if (!enemy.dead) damageEnemy(i, ab.damage);
    });
  } else {
    damageEnemy(targetIndex, ab.damage);
  }

  if (state.enemies[targetIndex].dead) {
    // Auto-target the next living enemy so the rotation keeps flowing;
    // null (via nextLivingFrom) once everything is down.
    setTarget(nextLivingFrom(targetIndex + 1));
    if (state.targetIndex === null) {
      state.over = true;
      state.combatElapsed = simTime - state.combatStart;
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
    ref.fill.style.width = (enemy.hp / ENEMY_MAX_HP) * 100 + '%';
    ref.text.textContent = `${Math.ceil(enemy.hp)} / ${ENEMY_MAX_HP}`;
    ref.el.classList.toggle('targeted', state.targetIndex === i && !enemy.dead);
    ref.el.classList.toggle('dead', enemy.dead);
  });

  // Stats
  let elapsed = state.combatElapsed;
  if (!state.over && state.combatStart !== null) elapsed = simTime - state.combatStart;
  const secs = elapsed / 1000;
  statTimeEl.textContent = secs.toFixed(1);
  statDamageEl.textContent = state.totalDamage;
  statDpsEl.textContent = secs > 0 ? Math.round(state.totalDamage / secs) : 0;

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
    const gcdTicking = !state.over && state.gcdRemaining > 0;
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

    const onCd = internalTicking || (!state.over && state.gcdRemaining > 0);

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
  }

  // Active buff readout (replaces the key hint below the hotbar).
  buffEl.textContent = state.hasteRemaining > 0
    ? `Frenzy — faster GCD — ${(state.hasteRemaining / 1000).toFixed(1)}s`
    : '';

  // Let the dev harness (if loaded) refresh its readout in step with the game.
  if (typeof updateDevPanel === 'function') updateDevPanel();
}

// ---- Input ----
const KEYS = new Set(ABILITIES.map(a => a.key));
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key === 'Tab') {
    e.preventDefault();
    cycleTarget();
    return;
  }
  const k = e.key.toLowerCase();
  if (KEYS.has(k)) {
    e.preventDefault();
    useAbility(k);
  }
});

// Clicking anywhere that isn't an enemy clears the target — except interactive
// UI (hotbar, stats/reset, dev panel), where untargeting mid-click would be hostile.
document.addEventListener('mousedown', (e) => {
  if (e.target.closest('.enemy, #hotbar, #stats, #dev-panel')) return;
  setTarget(null);
});

document.getElementById('reset-btn').addEventListener('click', reset);

function reset() {
  initState();
  simTime = 0;
  for (const ref of enemyRefs) ref.el.classList.remove('dead', 'hit', 'targeted');
}

// ---- Boot ----
buildHotbar();
buildEnemies();
initState();
requestAnimationFrame(tick);
