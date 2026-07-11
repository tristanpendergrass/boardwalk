// ---- Dev harness ----
// Deterministic testing tools built on the simulated clock in game.js.
// `window.DEV` is always available (invisible) for driving the game from the console
// or automated evals. The on-screen panel only appears when the URL has ?dev.

const DEV_MODE = new URLSearchParams(location.search).has('dev');

// Soonest positive time (ms) until any on-cooldown ability becomes usable; 0 if all ready.
function nextReadyDelta() {
  let min = Infinity;
  for (const ab of state.abilities) {
    const r = timeUntilUsable(ab);
    if (r > 0 && r < min) min = r;
  }
  return min === Infinity ? 0 : min;
}

// Plain-data view of the whole sim — safe to log or assert against, no internals leak.
function devSnapshot() {
  return {
    simTime: Math.round(simTime),
    paused,
    gcd: Math.round(state.gcdRemaining),
    enemies: state.enemies.map(e => ({ hp: Math.round(e.hp), dead: e.dead })),
    target: state.targetIndex,
    totalDamage: state.totalDamage,
    over: state.over,
    buffer: state.buffer ? state.buffer.ability.key : null,
    abilities: state.abilities.map(a => ({
      key: a.key,
      cd: Math.round(a.cdRemaining),
      charges: a.charges,
      maxCharges: a.maxCharges,
      // Effective cooldown = time until actually usable (GCD vs. recharge,
      // where the recharge only blocks once the charges run out).
      effective: Math.round(timeUntilUsable(a)),
      // UNSAFE = the blue zone of the sweep is still visible: more than one GCD's
      // worth of internal cooldown left (mirrors the zone geometry in game.js render).
      unsafe: a.cdRemaining > GCD_DURATION,
    })),
  };
}

window.DEV = {
  // Fire an ability by key (respects GCD / internal CD / buffering, same as a keypress).
  press(key) { useAbility(key); render(); return devSnapshot(); },
  // Target an enemy by index (same as clicking it — dead enemies can't be targeted).
  target(i) { if (!state.enemies[i].dead) setTarget(i); render(); return devSnapshot(); },
  untarget() { setTarget(null); render(); return devSnapshot(); },
  // Tab-cycle to the next living enemy.
  cycle() { cycleTarget(); render(); return devSnapshot(); },
  // Step the simulated clock forward by `ms`.
  advance(ms) { advance(ms); render(); return devSnapshot(); },
  // Advance exactly to the moment the next on-cooldown ability becomes usable.
  nextReady() { const d = nextReadyDelta(); if (d > 0) advance(d); render(); return devSnapshot(); },
  // Freeze / unfreeze the real-time clock (step mode).
  pause() { paused = true; render(); return devSnapshot(); },
  resume() { paused = false; lastFrame = null; return devSnapshot(); },
  toggle() { paused = !paused; if (!paused) lastFrame = null; render(); return devSnapshot(); },
  isPaused() { return paused; },
  reset() { reset(); render(); return devSnapshot(); },
  snapshot() { return devSnapshot(); },
};

// ---- On-screen panel (only under ?dev) ----
let devPanelRefs = null;

function buildDevPanel() {
  const panel = document.createElement('div');
  panel.id = 'dev-panel';
  panel.innerHTML = `
    <div class="dev-title">DEV HARNESS</div>
    <div class="dev-row">
      <button id="dev-step-toggle">Step Mode: OFF</button>
      <button id="dev-reset">Reset</button>
    </div>
    <div class="dev-row">
      <button data-ms="100">+100ms</button>
      <button data-ms="250">+250ms</button>
      <button data-ms="1500">+1 GCD</button>
      <button id="dev-next-ready">&rarr; next ready</button>
    </div>
    <div class="dev-row">
      <input id="dev-ms-input" type="number" value="1000" min="0" step="50" />
      <button id="dev-advance">Advance ms</button>
    </div>
    <pre id="dev-readout"></pre>
  `;
  document.body.appendChild(panel);

  // Advancing by hand only makes sense while frozen — auto-enter step mode first.
  const stepBy = (ms) => { if (!paused) DEV.pause(); DEV.advance(ms); };

  panel.querySelector('#dev-step-toggle').addEventListener('click', () => DEV.toggle());
  panel.querySelector('#dev-reset').addEventListener('click', () => DEV.reset());
  panel.querySelector('#dev-next-ready').addEventListener('click', () => {
    if (!paused) DEV.pause();
    DEV.nextReady();
  });
  panel.querySelectorAll('button[data-ms]').forEach(b =>
    b.addEventListener('click', () => stepBy(Number(b.dataset.ms))));
  panel.querySelector('#dev-advance').addEventListener('click', () => {
    stepBy(Number(panel.querySelector('#dev-ms-input').value) || 0);
  });

  devPanelRefs = {
    toggle: panel.querySelector('#dev-step-toggle'),
    readout: panel.querySelector('#dev-readout'),
  };
}

// Called from game.js render() each frame; no-op unless the panel exists.
function updateDevPanel() {
  if (!devPanelRefs) return;
  devPanelRefs.toggle.textContent = 'Step Mode: ' + (paused ? 'ON' : 'OFF');
  devPanelRefs.toggle.classList.toggle('active', paused);

  const s = devSnapshot();
  const lines = [
    `simTime ${s.simTime}ms    ${s.paused ? '[STEP]' : '[LIVE]'}`,
    `gcd ${s.gcd}   dmg ${s.totalDamage}${s.over ? '   OVER' : ''}`,
    `hp ${s.enemies.map(e => e.dead ? 'X' : e.hp).join('/')}   tgt ${s.target ?? '—'}`,
    `buffer: ${s.buffer ?? '—'}`,
    ...s.abilities.map(a => `  ${a.key.toUpperCase()}   cd ${String(a.cd).padStart(5)}   eff ${String(a.effective).padStart(5)}${a.maxCharges > 1 ? `   ch ${a.charges}/${a.maxCharges}` : ''}`),
  ];
  devPanelRefs.readout.textContent = lines.join('\n');
}

if (DEV_MODE) buildDevPanel();
