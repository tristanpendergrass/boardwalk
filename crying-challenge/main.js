const AUDIO_BASE =
  "https://raw.githubusercontent.com/gveres/donateacry-corpus/master/donateacry_corpus_cleaned_and_updated_data/";
const ROUNDS = 6;

const svg = (paths) => `<svg viewBox="0 0 24 24" class="icon">${paths}</svg>`;
const CHECK = svg('<path d="M5 12.5l4.5 4.5L19 7"/>');
const CROSS = svg('<path d="M6 6l12 12M18 6L6 18"/>');
const PLAY = svg('<path d="M8 5l11 7-11 7z"/>');
const STOP = svg('<rect x="6" y="6" width="12" height="12" rx="1"/>');

// Cry types, with how often each comes up.
const TYPES = [
  {
    key: "hungry",
    name: "Hungry",
    weight: 40,
    icon: svg('<rect x="8" y="9" width="8" height="12" rx="2"/><path d="M7 9h10M10 9q0-6 2-6t2 6M8 13h3M8 16h3"/>'),
  },
  {
    key: "tired",
    name: "Tired",
    weight: 20,
    icon: svg('<path d="M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5z"/>'),
  },
  {
    key: "discomfort",
    name: "Discomfort",
    weight: 15,
    icon: svg('<circle cx="12" cy="12" r="9"/><path d="M9 10h.01M15 10h.01M8 16q1-1.5 2 0t2 0t2 0t2 0"/>'),
  },
  {
    key: "burping",
    name: "Needs burping",
    weight: 12,
    icon: svg('<circle cx="9" cy="15" r="5"/><circle cx="16.5" cy="7.5" r="3"/><circle cx="18.5" cy="15.5" r="1.8"/>'),
  },
  {
    key: "belly_pain",
    name: "Belly pain",
    weight: 13,
    icon: svg('<path d="M3 21q0-11 9-11t9 11"/><circle cx="12" cy="16" r=".8"/><path d="M14 2l-3 4h3l-2 3"/>'),
  },
];
const typeName = Object.fromEntries(TYPES.map((t) => [t.key, t.name]));

const AGE = {
  "04": "0–4 weeks",
  "48": "4–8 weeks",
  "26": "2–6 months",
  "72": "7 months – 2 years",
  "22": "Over 2 years",
};
const GENDER = { m: "Boy", f: "Girl" };

// Skin tones for the cartoon baby, light to dark.
const SKINS = ["#ffe3cf", "#f7cfae", "#eab890", "#d6a077", "#bf875c", "#a06c45", "#85563a", "#6e4530"];

const $ = (s) => document.querySelector(s);
const game = $("#game");
const baby = $("#baby");
const ring = $("#ring");
const playBtn = $("#play");
const answersEl = $("#answers");
const scoreEl = $("#score");
const summary = $("#summary");
const skipBtn = $("#skip");

const clips = await (await fetch("./clips.json")).json();
const byType = Object.groupBy(clips, (c) => c.category);

const audio = new Audio();
audio.preload = "auto";

let rounds; // [{ clip, guess }]
let current; // index of the round being played
let revealed; // answer buttons shown this round
let answering; // showing the result of a guess
let timers = [];

function later(ms, fn) {
  timers.push(setTimeout(fn, ms));
}

// Clips the player has asked to swap out as unclear. Remembered in this
// browser so they don't come up again.
const SKIPPED_KEY = "crying-challenge:skipped";
const skipped = new Set(JSON.parse(localStorage.getItem(SKIPPED_KEY) ?? "[]"));

let used; // clips already played or passed over this game

// A clip not yet used this game, of a weighted-random type. Clips the player
// swapped out are left out, and a type with none left simply isn't picked.
// Only if no other clip is left at all do swapped-out clips come back.
function pickClip() {
  const fresh = clips.filter((c) => !used.has(c));
  const clear = fresh.filter((c) => !skipped.has(c.path));
  const pool = clear.length ? clear : fresh;
  const types = TYPES.filter((t) => pool.some((c) => c.category === t.key));
  let r = Math.random() * types.reduce((n, t) => n + t.weight, 0);
  const type = types.find((t) => (r -= t.weight) < 0) ?? types.at(-1);
  const options = pool.filter((c) => c.category === type.key);
  const clip = options[Math.floor(Math.random() * options.length)];
  used.add(clip);
  return clip;
}

function pickRounds() {
  used = new Set();
  return Array.from({ length: ROUNDS }, () => ({ clip: pickClip(), guess: null }));
}

// ---- Baby ----

function setSkin() {
  const skin = SKINS[Math.floor(Math.random() * SKINS.length)];
  baby.style.setProperty("--skin", skin);
  baby.style.setProperty("--skin-line", `color-mix(in srgb, ${skin}, #000 18%)`);
}

function setCrying(crying) {
  baby.classList.toggle("crying", crying);
  baby.classList.toggle("sleeping", !crying);
}

// ---- Sound and progress ring ----

function setProgress(p) {
  ring.style.setProperty("--p", p);
}

function tick() {
  if (!audio.duration) return;
  setProgress(audio.ended ? 1 : audio.currentTime / audio.duration);
  if (!revealed && audio.currentTime >= audio.duration / 2) revealAnswers();
  if (!audio.paused) requestAnimationFrame(tick);
}

audio.addEventListener("playing", () => {
  if (game.hidden) return;
  setCrying(true);
  requestAnimationFrame(tick);
});
audio.addEventListener("pause", () => setCrying(false));
audio.addEventListener("ended", () => {
  setCrying(false);
  if (!game.hidden) {
    setProgress(1);
    revealAnswers();
  }
});
// If a clip won't load, let the player answer anyway rather than get stuck.
audio.addEventListener("error", () => {
  if (!game.hidden) revealAnswers();
});

playBtn.addEventListener("click", () => {
  if (answering) return;
  audio.currentTime = 0;
  audio.play();
});

// ---- Answers ----

function buildAnswers() {
  answersEl.className = "";
  answersEl.innerHTML = `<div class="types">${TYPES.map(
    (t) => `<button type="button" class="answer" data-key="${t.key}" aria-label="${t.name}">
      <span class="kind">${t.icon}</span><span class="mark"></span><span class="label">${t.name}</span>
    </button>`,
  ).join("")}</div>
  <button type="button" class="reroll">Unclear sound or no baby sound. Give me a new one :)</button>`;
}

function revealAnswers() {
  revealed = true;
  answersEl.classList.add("show");
}

answersEl.addEventListener("click", (e) => {
  if (e.target.closest(".reroll")) return reroll();
  const btn = e.target.closest(".answer");
  if (!btn || !revealed || answering) return;
  answering = true;
  audio.pause();
  playBtn.disabled = true;

  const round = rounds[current];
  round.guess = btn.dataset.key;
  const right = round.guess === round.clip.category;
  btn.querySelector(".mark").innerHTML = right ? CHECK : CROSS;
  btn.classList.add("chosen", right ? "right" : "wrong");
  btn.disabled = true;
  answersEl.classList.add("answered");

  later(2000, () => {
    answersEl.classList.remove("show");
    current++;
    renderScore();
    scoreEl.classList.add("show");
    slide(0, 1.5, "ease-in"); // this round's crib drops away...
  });
  later(2000 + SLIDE_MS, () => {
    if (current === ROUNDS) return showSummary();
    startRound();
    slide(-1.5, 0, "ease-out"); // ...and the next one drops in from above
  });
});

// Swap this round's clip for another without scoring it, using the same
// slide as between rounds.
function reroll() {
  if (!revealed || answering) return;
  answering = true;
  audio.pause();
  playBtn.disabled = true;
  skipped.add(rounds[current].clip.path);
  localStorage.setItem(SKIPPED_KEY, JSON.stringify([...skipped]));
  rounds[current].clip = pickClip();

  answersEl.classList.remove("show");
  slide(0, 1.5, "ease-in");
  later(SLIDE_MS, () => {
    startRound();
    slide(-1.5, 0, "ease-out");
  });
}

// ---- Round transition: the stage slides down and fades, in a white void ----

const SLIDE_MS = 350; // each half of the transition

// Moves the stage from one offset to another, in multiples of its own height,
// fading out when it ends off-centre and in when it ends centred.
function slide(from, to, easing) {
  stopSlide();
  const h = game.offsetHeight;
  // No scrollbar flicker while the stage is pushed past the bottom edge.
  document.body.style.overflow = "hidden";
  const anim = game.animate(
    [
      { transform: `translateY(${from * h}px)`, opacity: from ? 0 : 1 },
      { transform: `translateY(${to * h}px)`, opacity: to ? 0 : 1 },
    ],
    { duration: SLIDE_MS, easing, fill: "forwards" },
  );
  anim.onfinish = () => (document.body.style.overflow = "");
}

function stopSlide() {
  game.getAnimations().forEach((a) => a.cancel());
  document.body.style.overflow = "";
}

// ---- Score ----

function renderScore() {
  scoreEl.querySelector("ol").innerHTML = rounds
    .map((r, i) => {
      const state = r.guess == null ? "todo" : r.guess === r.clip.category ? "right" : "wrong";
      const mark = state === "right" ? CHECK : state === "wrong" ? CROSS : "";
      return `<li class="${state}${i === current ? " current" : ""}">${mark}</li>`;
    })
    .join("");
}

// ---- Flow ----

function startRound() {
  revealed = false;
  answering = false;
  playBtn.disabled = false;
  setProgress(0);
  setSkin();
  setCrying(false);
  buildAnswers();
  audio.src = AUDIO_BASE + rounds[current].clip.path;
  audio.load();
}

function newGame() {
  timers.forEach(clearTimeout);
  timers = [];
  stopSlide();
  rounds = pickRounds();
  current = 0;
  summary.hidden = true;
  game.hidden = false;
  skipBtn.hidden = false;
  scoreEl.classList.remove("show");
  renderScore();
  startRound();
}

function showSummary() {
  timers.forEach(clearTimeout);
  timers = [];
  stopSlide();
  game.hidden = true;
  skipBtn.hidden = true;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  current = -1;
  renderScore();

  summary.querySelector("tbody").innerHTML = rounds
    .map((r, i) => {
      const c = r.clip;
      const guess =
        r.guess == null
          ? "n/a"
          : `<span class="${r.guess === c.category ? "right" : "wrong"}">${typeName[r.guess]}</span>`;
      const date = new Date(c.recorded + "T12:00:00").toLocaleDateString(undefined, { dateStyle: "medium" });
      return `<tr>
        <td>${i + 1}</td>
        <td><button type="button" class="replay" data-i="${i}" aria-label="Play round ${i + 1}">${PLAY}</button></td>
        <td>${guess}</td>
        <td>${typeName[c.category]}</td>
        <td>${GENDER[c.gender] ?? c.gender}</td>
        <td>${AGE[c.age] ?? c.age}</td>
        <td>${date}</td>
      </tr>`;
    })
    .join("");
  summary.hidden = false;
}

// Replay buttons on the summary: one plays at a time; click again to stop.
let replaying = null;
function stopReplay() {
  if (replaying) replaying.innerHTML = PLAY;
  replaying = null;
}
summary.addEventListener("click", (e) => {
  const btn = e.target.closest(".replay");
  if (!btn) return;
  const wasThis = replaying === btn;
  audio.pause();
  stopReplay();
  if (wasThis) return;
  audio.src = AUDIO_BASE + rounds[btn.dataset.i].clip.path;
  audio.play();
  btn.innerHTML = STOP;
  replaying = btn;
});
audio.addEventListener("ended", () => game.hidden && stopReplay());

$("#again").addEventListener("click", () => {
  stopReplay();
  newGame();
});
skipBtn.addEventListener("click", showSummary);

newGame();
