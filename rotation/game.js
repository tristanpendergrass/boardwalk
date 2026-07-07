// ---- Tuning constants ----
const GCD_DURATION = 1500;    // global cooldown in ms, triggered by any ability
const MAX_BUFFER_LEAD = 1000; // only buffer an input if its ability is within this many ms of being usable
const ENEMY_MAX_HP = 1000;

// Four abilities of increasing damage + internal cooldown.
// internalCd is in ms; 0 means it's only ever limited by the GCD.
const ABILITIES = [
  { key: 'j', name: 'Jab',   damage: 5,  internalCd: 0 },
  { key: 'k', name: 'Slash', damage: 12, internalCd: 3000 },
  { key: 'l', name: 'Heavy', damage: 28, internalCd: 6000 },
  { key: ';', name: 'Smash', damage: 60, internalCd: 12000 },
];

// ---- Runtime state ----
let state;

function initState() {
  state = {
    enemyHp: ENEMY_MAX_HP,
    gcdRemaining: 0,
    combatStart: null,        // timestamp of first ability used
    combatElapsed: 0,         // frozen elapsed time once dead
    totalDamage: 0,
    dead: false,
    buffer: null,             // { ability, expires } — at most one queued input
    abilities: ABILITIES.map(a => ({ ...a, cdRemaining: 0 })),
  };
}

// ---- DOM refs ----
const hotbarEl = document.getElementById('hotbar');
const enemyEl = document.getElementById('enemy');
const healthFillEl = document.getElementById('enemy-health-fill');
const healthTextEl = document.getElementById('enemy-health-text');
const statTimeEl = document.getElementById('stat-time');
const statDamageEl = document.getElementById('stat-damage');
const statDpsEl = document.getElementById('stat-dps');

// Build the hotbar buttons once. Returns a map key -> { el, overlay, text }.
const buttonRefs = {};
function buildHotbar() {
  hotbarEl.innerHTML = '';
  for (const ab of ABILITIES) {
    const btn = document.createElement('div');
    btn.className = 'ability';
    btn.dataset.key = ab.key;
    btn.innerHTML = `
      <div class="cd-overlay"></div>
      <div class="key">${ab.key.toUpperCase()}</div>
      <div class="name">${ab.name}</div>
      <div class="dmg">${ab.damage} dmg</div>
      <div class="cd-text"></div>
    `;
    btn.addEventListener('mousedown', () => useAbility(ab.key));
    hotbarEl.appendChild(btn);
    buttonRefs[ab.key] = {
      el: btn,
      overlay: btn.querySelector('.cd-overlay'),
      cdText: btn.querySelector('.cd-text'),
    };
  }
}

// ---- Core action ----

// Is this ability usable right now? Blocked by death, the global cooldown,
// or the ability's own internal cooldown.
function canFire(ab) {
  return !state.dead && state.gcdRemaining <= 0 && ab.cdRemaining <= 0;
}

// How long (ms) until this ability would be usable: whichever blocker lasts longer.
function timeUntilUsable(ab) {
  return Math.max(state.gcdRemaining, ab.cdRemaining);
}

function fire(ab) {
  if (state.combatStart === null) state.combatStart = simTime;
  state.gcdRemaining = GCD_DURATION;
  ab.cdRemaining = ab.internalCd;
  dealDamage(ab.damage);
}

// Player input. Fires immediately if able. Otherwise queues the intent — but only
// if the ability is within MAX_BUFFER_LEAD of being usable; further-off presses are
// ignored and leave any existing buffer untouched. Once set, the buffer never clears
// itself on a timer: it persists until it fires or a fresh qualifying input replaces it.
function useAbility(key) {
  if (state.dead) return;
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

function dealDamage(amount) {
  state.enemyHp = Math.max(0, state.enemyHp - amount);
  state.totalDamage += amount;

  // Shake feedback
  enemyEl.classList.remove('hit');
  void enemyEl.offsetWidth; // force reflow to restart animation
  enemyEl.classList.add('hit');

  if (state.enemyHp <= 0 && !state.dead) {
    state.dead = true;
    state.combatElapsed = simTime - state.combatStart;
    enemyEl.classList.add('dead');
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
  if (state.gcdRemaining > 0) state.gcdRemaining = Math.max(0, state.gcdRemaining - dt);
  for (const ab of state.abilities) {
    if (ab.cdRemaining > 0) ab.cdRemaining = Math.max(0, ab.cdRemaining - dt);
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
  // Health bar
  const hpPct = (state.enemyHp / ENEMY_MAX_HP) * 100;
  healthFillEl.style.width = hpPct + '%';
  healthTextEl.textContent = `${Math.ceil(state.enemyHp)} / ${ENEMY_MAX_HP}`;

  // Stats
  let elapsed = state.combatElapsed;
  if (!state.dead && state.combatStart !== null) elapsed = simTime - state.combatStart;
  const secs = elapsed / 1000;
  statTimeEl.textContent = secs.toFixed(1);
  statDamageEl.textContent = state.totalDamage;
  statDpsEl.textContent = secs > 0 ? Math.round(state.totalDamage / secs) : 0;

  // Abilities
  for (const ab of state.abilities) {
    const ref = buttonRefs[ab.key];

    // The internal cooldown governs the display only while it outlasts the active
    // GCD; otherwise (no internal CD, or one shorter than the GCD's remainder)
    // this is a plain GCD display.
    const internalGoverns = ab.cdRemaining > state.gcdRemaining;
    const remaining = internalGoverns ? ab.cdRemaining : state.gcdRemaining;
    const duration = internalGoverns ? ab.internalCd : GCD_DURATION;
    const onCd = !state.dead && remaining > 0;

    // Fraction of the shown cooldown still remaining (1 at cast, 0 when ready).
    const frac = onCd && duration > 0 ? remaining / duration : 0;
    // Revealed sweep angle: 0deg = fully shaded, grows clockwise as the cooldown elapses.
    const cdAngle = (1 - frac) * 360;
    ref.overlay.style.setProperty('--cd-angle', cdAngle + 'deg');

    // Countdown label: only for the internal cooldown — a plain GCD sweep shows
    // no text. Whole seconds at >= 3s left, tenths below that. Red by default,
    // yellow once the internal CD is within two GCDs of ready.
    ref.cdText.textContent = onCd && internalGoverns ? formatCdText(remaining) : '';
    ref.cdText.classList.toggle('soon', remaining < 2 * GCD_DURATION);

    ref.el.classList.toggle('on-cooldown', onCd);

    // Disabled look when not usable right now (any cooldown active, or dead).
    const usable = !state.dead && state.gcdRemaining <= 0 && ab.cdRemaining <= 0;
    ref.el.classList.toggle('disabled', !usable);
    ref.el.classList.toggle('ready', usable);

    // Highlight the currently buffered (queued) ability.
    const isBuffered = state.buffer != null && state.buffer.ability.key === ab.key;
    ref.el.classList.toggle('buffered', isBuffered);

    // Affordance: thin outline when pressing this key right now WOULD buffer it — i.e. it's
    // blocked but within MAX_BUFFER_LEAD of ready (mirrors the gate in useAbility).
    const untilUsable = timeUntilUsable(ab);
    const bufferable = !state.dead && !isBuffered && untilUsable > 0 && untilUsable < MAX_BUFFER_LEAD;
    ref.el.classList.toggle('bufferable', bufferable);
  }

  // Let the dev harness (if loaded) refresh its readout in step with the game.
  if (typeof updateDevPanel === 'function') updateDevPanel();
}

// ---- Input ----
const KEYS = new Set(ABILITIES.map(a => a.key));
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (KEYS.has(k)) {
    e.preventDefault();
    useAbility(k);
  }
});

document.getElementById('reset-btn').addEventListener('click', reset);

function reset() {
  initState();
  simTime = 0;
  enemyEl.classList.remove('dead', 'hit');
}

// ---- Boot ----
buildHotbar();
initState();
requestAnimationFrame(tick);
