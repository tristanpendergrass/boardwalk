const MAX_HP = 6000;
const DAMAGE_SCALE = 0.75; // 25% slower health loss; hit timing unchanged
const SMITE_DMG = 1400;

const startBtn = document.getElementById("start");
const smiteBtn = document.getElementById("smite");
const fill = document.getElementById("bar-fill");
const hpText = document.getElementById("hp");
const result = document.getElementById("result");

let hp, started, running, smiteUsed, nextHitAt, thresholdFrameTime, rafId;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

// One "hit" from the team: mostly autos, some abilities, occasional big burst.
function rollDamage() {
  const r = Math.random();
  if (r < 0.65) return Math.round(rand(60, 250));
  if (r < 0.93) return Math.round(rand(250, 600));
  return Math.round(rand(600, 1100));
}

function rollGap() {
  // Erratic spacing, with the occasional lull.
  return Math.random() < 0.1 ? rand(500, 1000) : rand(60, 400);
}

function render() {
  fill.style.width = `${(hp / MAX_HP) * 100}%`;
  hpText.textContent = `${Math.ceil(hp)} / ${MAX_HP}`;
}

function reset() {
  cancelAnimationFrame(rafId);
  hp = MAX_HP;
  running = false;
  smiteUsed = false;
  thresholdFrameTime = null;
  started = false;
  startBtn.textContent = "Start (Space)";
  smiteBtn.disabled = false;
  result.textContent = "";
  render();
}

function start() {
  running = true;
  started = true;
  startBtn.textContent = "Reset (Space)";
  nextHitAt = performance.now() + rollGap();
  rafId = requestAnimationFrame(frame);
}

function frame(now) {
  if (!running) return;
  while (hp > 0 && now >= nextHitAt) {
    hp = Math.max(0, hp - rollDamage() * DAMAGE_SCALE);
    nextHitAt += rollGap();
  }
  render();
  // First frame in which the bar visibly shows <= 1400.
  if (thresholdFrameTime === null && hp <= SMITE_DMG) thresholdFrameTime = now;
  if (hp <= 0) {
    running = false;
    if (!smiteUsed) {
      result.textContent = "Baron died. No smite.";
      smiteBtn.disabled = true;
    }
    return;
  }
  rafId = requestAnimationFrame(frame);
}

function smite(eventTime) {
  if (!running || smiteUsed) return;
  smiteUsed = true;
  smiteBtn.disabled = true;
  const hpAtSmite = Math.ceil(hp);
  if (hp > SMITE_DMG) {
    hp -= SMITE_DMG;
    render();
    result.innerHTML = `Early smite<br><strong>Smited at ${hpAtSmite} health</strong>`;
  } else {
    hp = 0;
    running = false;
    cancelAnimationFrame(rafId);
    render();
    const ms = Math.round(eventTime - thresholdFrameTime);
    result.innerHTML = `Successful smite<br><strong>${ms} ms</strong>`;
  }
}

function toggleStart() {
  if (!started) start();
  else reset();
}

startBtn.addEventListener("click", () => {
  startBtn.blur();
  toggleStart();
});

smiteBtn.addEventListener("click", (e) => {
  smiteBtn.blur();
  smite(e.timeStamp);
});

// Space acts like the Start/Reset button (on key up). Swallow keydown too so
// the page doesn't scroll and a focused button doesn't also get "clicked".
document.addEventListener("keydown", (e) => {
  if (e.code === "Space") e.preventDefault();
});

document.addEventListener("keyup", (e) => {
  if (e.code === "Space") {
    e.preventDefault();
    toggleStart();
    return;
  }
  const k = e.key.toLowerCase();
  if (k === "d" || k === "f") smite(e.timeStamp);
});

reset();
