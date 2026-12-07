import "./style.css";
import { roundedRect, ellipse, drawArt, stickFigure, STICK_HAND, SEEDS } from "./sketch.js";

// ---------------------------------------------------------------------------
// Content (only what's in the design file)
// ---------------------------------------------------------------------------

const ITEMS = {
  knife: { name: "Knife", art: "knife" },
  pickaxe: { name: "Pickaxe", art: "pickaxe" },
  axe: { name: "Axe", art: "axe" },
  bow: { name: "Bow", art: "bow" },
  arrow: { name: "Arrow", art: "arrow" },
  binoculars: { name: "Binoculars", art: "binoculars" },
  // resources stack in one inventory slot
  fiber: { name: "Fiber", art: "fiber", stacks: true },
  berry: { name: "Berry", art: "berry", stacks: true },
  wood: { name: "Wood", art: "log", stacks: true },
};

// gather: what one 3-second gather yields. bonus: a held tool that doubles it.
const TILES = [
  { id: "fern", name: "Fern", art: "fern", shape: "wide", count: 4, gather: { fiber: 1 } },
  { id: "fernWithBerries", name: "Fern with Berries", art: "fernWithBerries", shape: "wide", count: 2, gather: { fiber: 1, berry: 1 } },
  { id: "gnarledTree", name: "Gnarled Tree", art: "gnarledTree", shape: "tall", count: 3, gather: { wood: 1 }, bonus: "axe" },
  { id: "pond", name: "Pond", art: "pond", shape: "tall", count: 1 },
  { id: "cave", name: "Cave Entrance", art: "cave", shape: "tall", count: 1 },
  { id: "house", name: "Poorly-built House", art: "house", shape: "square", count: 1 },
];
const GATHER_MS = 3000;

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const INVENTORY_SIZE = 10;
const HOTBAR_SIZE = 10; // 0-4 → keys 1-5, 5-9 → shift+1-5

const STARTING_TOOLS = ["knife", "pickaxe", "axe", "bow", "arrow", "binoculars"];
const state = {
  inventory: [...STARTING_TOOLS, ...Array(INVENTORY_SIZE - STARTING_TOOLS.length).fill(null)],
  counts: {}, // stack sizes of stacking items
  hotbar: ["knife", "pickaxe", "axe", ...Array(HOTBAR_SIZE - 3).fill(null)],
  activeSlot: 0,
  inHands: "knife",
};

const hotkeyLabel = (i) => (i < 5 ? `${i + 1}` : `s-${i - 4}`);

// ---------------------------------------------------------------------------
// Layout (stage units — the whole stage is scaled to fit the window)
// ---------------------------------------------------------------------------

// The stage is the screen: it stretches to the window's shape (never smaller
// than MIN) and content sits EDGE stage units from the window's edges, in
// three sections:
//  - top: Explore and the title, pinned to the top edge
//  - middle: the tiles, filling the space between top and bottom
//  - bottom: In Hands, hotbar (left) and inventory (right), pinned to the bottom
const EDGE = 16;
const EXPLORE = { x: 23, y: EDGE, w: 106, h: 65 };
const TILE_SIZE = { wide: { w: 118, h: 58 }, tall: { w: 76, h: 124 }, square: { w: 124, h: 124 } };
const PLAYER_SIZE = TILE_SIZE.square.w;
const HELD_SIZE = 46; // the held item, drawn at the stick figure's hand
const TILE_GAP = { x: 22, y: 9 };
const TILE_AREA = { x: EDGE, y: 92, w: 0, h: 0 }; // w/h set by layout()
const TILES_TO_BOTTOM = 16; // min space between tiles and the bottom section (badges hang below tiles)
const KEY_LABEL_H = 26; // hotkey label above a slot
const SLOT = { size: 54, gap: 14 }; // hotbar slots are square
const IN_HANDS = { x: EDGE, size: SLOT.size * 2 + KEY_LABEL_H }; // square, as tall as both hotbar rows
const IN_HANDS_LABEL = { w: 106, h: 29 };
const HOTBAR_X = IN_HANDS.x + IN_HANDS.size + 20;
const HOTBAR_W = 5 * SLOT.size + 4 * SLOT.gap;
const INVENTORY = { w: 293, h: 231 };
// Bottom section: 'G' label, In Hands / hotbar (inventory beside them, bottoms
// aligned), then the hotbar's key labels hanging below the bottom row.
const BOTTOM_H = Math.max(INVENTORY.h, KEY_LABEL_H + IN_HANDS.size) + KEY_LABEL_H;
// The stage's minimum size, which also sets how far it's scaled. Fixed rather
// than derived from the sections, so the inventory keeps its on-screen size
// while everything else is drawn smaller.
const MIN = { w: 1004, h: 763 };
const GHOST = { w: 68, h: 60 }; // dragged item
const STAGE = { ...MIN }; // updated by fit()
const INV_SLOT = { w: 42, h: 36, x0: 18, y0: 45, dx: 58, dy: 53, perRow: 4 };

const ORANGE = "#f08c00";
const BLUE = "#a5d8ff";

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el(tag, className, style = {}, parent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  for (const [k, v] of Object.entries(style)) node.style[k] = typeof v === "number" ? `${v}px` : v;
  if (parent) parent.appendChild(node);
  return node;
}

const place = (r) => ({ left: r.x, top: r.y, width: r.w, height: r.h });

// Small deterministic seed variation so repeated boxes don't wobble identically.
const seedFor = (name, i = 0) => SEEDS[name] + i * 7919;

const stage = el("div", "stage", { width: STAGE.w, height: STAGE.h }, document.getElementById("app"));

// Title (the design's outer rectangle is the screen edge, so it isn't drawn)
el("div", "title", {}, stage).textContent = "The Valley";

// Explore button — prominent, different shape. Does nothing yet.
const explore = el("button", "explore", place(EXPLORE), stage);
explore.type = "button";
explore.appendChild(ellipse(EXPLORE.w, EXPLORE.h, { seed: seedFor("explore"), fill: BLUE }));
el("span", "label", {}, explore).textContent = "Explore";

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

const tileArea = el("div", "tile-area", { left: TILE_AREA.x, top: TILE_AREA.y }, stage);

// The player: a stick figure in a square at the middle of the tiles, holding
// whatever is In Hands.
const player = el("div", "tile player", { width: PLAYER_SIZE, height: PLAYER_SIZE }, tileArea);
player.dataset.tooltip = "You";
player.appendChild(roundedRect(PLAYER_SIZE, PLAYER_SIZE, { seed: seedFor("inHands", 3) }));
player.appendChild(stickFigure(PLAYER_SIZE, { seed: seedFor("inHands", 5) }));
const playerHeld = el(
  "div",
  "player-held",
  {
    left: STICK_HAND.x * PLAYER_SIZE - HELD_SIZE * 0.35,
    top: STICK_HAND.y * PLAYER_SIZE - HELD_SIZE * 0.55,
    width: HELD_SIZE,
    height: HELD_SIZE,
  },
  player,
);
const tileNodes = TILES.map((tile, i) => {
  const size = TILE_SIZE[tile.shape];
  const node = el("div", `tile ${tile.shape}`, { width: size.w, height: size.h }, tileArea);
  node.dataset.tooltip = tile.name;
  node.appendChild(roundedRect(size.w, size.h, { seed: seedFor(tile.shape === "wide" ? "tileWide" : "tileTall", i) }));
  // Gather progress: a translucent fill rising from the bottom, clipped to the tile's corners.
  const progress = el("div", "progress", { width: size.w, height: size.h, borderRadius: Math.min(Math.min(size.w, size.h) * 0.25, 32) }, node);
  node.appendChild(drawArt(tile.art, { width: size.w, height: size.h }));
  const badge = el("div", "badge", {}, node);
  badge.appendChild(roundedRect(23, 22, { seed: seedFor("badge", i), fill: "#ffffff" }));
  const countText = el("span", "", {}, badge);
  countText.textContent = `x${tile.count}`;
  const entry = { tile, node, count: tile.count, countText, progress };
  if (tile.gather) {
    node.classList.add("gatherable");
    node.addEventListener("click", () => {
      const was = busyWith;
      cancelGather();
      if (was !== entry) startGather(entry);
    });
  }
  return entry;
});

// Clicking a gatherable tile gathers from it again and again until it's used
// up: each gather fills the tile over GATHER_MS, yields its resources and
// consumes one instance. The tool held as each gather starts decides its bonus.
// When none are left the tile fades out and the others close the gap.
// Only one tile can be worked at a time. Clicking the busy tile cancels the
// gather in progress (nothing gained, nothing consumed); clicking another
// gatherable tile cancels it the same way and starts on the new one.
let busyWith = null;
function startGather(entry) {
  const { tile, node, progress } = entry;
  if ((busyWith && busyWith !== entry) || node.classList.contains("gathering") || entry.count <= 0) return;
  busyWith = entry;
  document.body.classList.add("busy");
  const mult = tile.bonus && state.inHands === tile.bonus ? 2 : 1;
  node.classList.add("gathering");
  const fill = el("div", "progress-fill", { animationDuration: `${GATHER_MS}ms` }, progress);
  entry.fill = fill;
  fill.addEventListener("animationend", () => {
    fill.remove();
    entry.fill = null;
    node.classList.remove("gathering");
    const got = Object.entries(tile.gather).map(([id, n]) => [id, n * mult]);
    for (const [id, n] of got) addItem(id, n);
    renderInventory();
    floatText(node, got.map(([id, n]) => `+${n} ${ITEMS[id].name}`).join("  "));
    entry.count--;
    entry.countText.textContent = `x${entry.count}`;
    if (entry.count > 0) return startGather(entry);
    busyWith = null;
    document.body.classList.remove("busy");
    removeTile(entry);
  });
}

function cancelGather() {
  const entry = busyWith;
  if (!entry) return;
  entry.fill?.remove(); // removing it mid-animation means animationend never fires
  entry.fill = null;
  entry.node.classList.remove("gathering");
  busyWith = null;
  document.body.classList.remove("busy");
}

function removeTile(entry) {
  tileNodes.splice(tileNodes.indexOf(entry), 1);
  if (tooltipFor === entry.node) hideTooltip();
  entry.node.classList.add("gone");
  entry.node.addEventListener("transitionend", () => entry.node.remove(), { once: true });
  layoutTiles();
}

// A short "+1 Fiber" note that rises off the tile and fades.
function floatText(node, text) {
  const note = el("div", "float-text", {}, node);
  note.textContent = text;
  note.addEventListener("animationend", () => note.remove());
}

// Tiles grow outward from the player at the centre: the player is placed
// first, then each tile (biggest first) takes the free spot nearest the
// centre. Candidate spots are those that line a tile up against an edge of
// one already placed (beside it, or flush with one of its sides), which keeps
// the cluster tight. Vertical offset counts a little more, by the area's
// aspect ratio, so the cluster spreads to the area's shape. Screen position is
// unrelated to where things are in the world; when the list or the area
// changes everything is re-packed and slides to its new spot (CSS transition).
function layoutTiles() {
  const items = [
    { node: player, w: PLAYER_SIZE, h: PLAYER_SIZE },
    ...tileNodes
      .map(({ tile, node }, i) => ({ node, i, ...TILE_SIZE[tile.shape] }))
      .sort((a, b) => b.w * b.h - a.w * a.h || a.i - b.i),
  ];
  const A = TILE_AREA;
  const cx = A.w / 2, cy = A.h / 2;
  const k = Math.max(1, A.w / Math.max(A.h, 1)); // vertical distance weight
  const { x: gx, y: gy } = TILE_GAP;
  const placed = [];
  const hits = (r) =>
    placed.some((p) => r.x < p.x + p.w + gx - 0.5 && p.x < r.x + r.w + gx - 0.5 && r.y < p.y + p.h + gy - 0.5 && p.y < r.y + r.h + gy - 0.5);
  for (const item of items) {
    const { w, h } = item;
    let best = { x: cx - w / 2, y: cy - h / 2 }; // the first item: dead centre
    if (placed.length) {
      const xs = new Set(), ys = new Set();
      for (const p of placed) {
        [p.x - gx - w, p.x + p.w + gx, p.x, p.x + p.w - w, p.x + (p.w - w) / 2].forEach((v) => xs.add(v));
        [p.y - gy - h, p.y + p.h + gy, p.y, p.y + p.h - h, p.y + (p.h - h) / 2].forEach((v) => ys.add(v));
      }
      let bestScore = Infinity;
      for (const x of xs)
        for (const y of ys) {
          const r = { x, y, w, h };
          if (hits(r)) continue;
          const dx = x + w / 2 - cx, dy = y + h / 2 - cy;
          const outside = x < 0 || y < 0 || x + w > A.w || y + h > A.h;
          const score = dx * dx + k * dy * dy + (outside ? 1e9 : 0); // spill out only if nothing fits
          if (score < bestScore) (bestScore = score), (best = r);
        }
    }
    placed.push({ x: best.x, y: best.y, w, h });
    item.node.style.transform = `translate(${best.x}px, ${best.y}px)`;
  }
}

// ---------------------------------------------------------------------------
// In Hands
// ---------------------------------------------------------------------------

// In Hands and the hotbar share one box (positioned by layout()); hovering
// anywhere in it shows every hotbar slot's key label, as during a drag.
// Everything inside is placed relative to the box's top-left.
const handsGroup = el(
  "div",
  "hands-hotbar",
  { left: IN_HANDS.x, width: HOTBAR_X - IN_HANDS.x + HOTBAR_W, height: KEY_LABEL_H * 2 + IN_HANDS.size },
  stage,
);
const inHandsKey = el("div", "key-label", { left: 0, top: 0, width: IN_HANDS.size }, handsGroup);
inHandsKey.textContent = "'G'";
const inHands = el("div", "in-hands", { left: 0, top: KEY_LABEL_H, width: IN_HANDS.size, height: IN_HANDS.size }, handsGroup);
inHands.appendChild(roundedRect(IN_HANDS.size, IN_HANDS.size, { seed: seedFor("inHands") }));
const inHandsArt = el("div", "in-hands-art", {}, inHands);
const inHandsPreview = el("div", "in-hands-preview", {}, inHands); // dragged hotbar item, shown while hovering In Hands
const inHandsLabel = el(
  "div",
  "in-hands-label",
  { left: (IN_HANDS.size - IN_HANDS_LABEL.w) / 2, top: IN_HANDS.size - IN_HANDS_LABEL.h, width: IN_HANDS_LABEL.w, height: IN_HANDS_LABEL.h },
  inHands,
);
inHandsLabel.appendChild(roundedRect(IN_HANDS_LABEL.w, IN_HANDS_LABEL.h, { seed: seedFor("inHandsLabel"), fill: "#ffffff" }));
el("span", "", {}, inHandsLabel).textContent = "In Hands";

function renderInHands() {
  inHandsArt.replaceChildren();
  playerHeld.replaceChildren();
  const item = ITEMS[state.inHands];
  if (!item) return;
  // Fit the item's big drawing (or its small one if it has none) above the label.
  const w = IN_HANDS.size;
  const h = IN_HANDS.size - IN_HANDS_LABEL.h;
  inHandsArt.appendChild(drawArt(item.handsArt ?? item.art, { width: w, height: h, mode: "fit", pad: 10 }));
  inHandsArt.classList.remove("pop");
  void inHandsArt.offsetWidth; // restart animation
  inHandsArt.classList.add("pop");
  playerHeld.appendChild(drawArt(item.art, { width: HELD_SIZE, height: HELD_SIZE, mode: "fit", pad: 4 }));
  playerHeld.classList.remove("pop");
  void playerHeld.offsetWidth; // restart animation
  playerHeld.classList.add("pop");
}

// ---------------------------------------------------------------------------
// Hotbar
// ---------------------------------------------------------------------------

const slotNodes = [];
for (let i = 0; i < HOTBAR_SIZE; i++) {
  const S = SLOT.size;
  const left = HOTBAR_X - IN_HANDS.x + (i % 5) * (S + SLOT.gap);
  // Keys 1-5 on the bottom row, s-1..s-5 on the row above, each labelled
  // underneath; the two rows together are as tall as In Hands.
  const top = i < 5 ? KEY_LABEL_H + IN_HANDS.size - S : KEY_LABEL_H;
  const label = el("div", "key-label hotbar-label", { left, top: top + S + 3, width: S }, handsGroup);
  label.textContent = hotkeyLabel(i);
  const node = el("div", "slot hotbar-slot", { left, top, width: S, height: S }, handsGroup);
  node.dataset.index = i;
  const normal = roundedRect(S, S, { seed: seedFor("slot", i) });
  normal.classList.add("frame-normal");
  node.appendChild(normal);
  const empty = roundedRect(S, S, { seed: seedFor("slot", i), dashed: true });
  empty.classList.add("frame-empty");
  node.appendChild(empty);
  const active = roundedRect(S, S, { seed: seedFor("slot", i), stroke: ORANGE, strokeWidth: 4 });
  active.classList.add("frame-active");
  node.appendChild(active);
  const content = el("div", "slot-content", {}, node);
  const preview = el("div", "slot-preview", {}, node); // dragged item, shown while hovering this slot
  slotNodes.push({ node, label, content, preview });
}

// Every slot shows (empty ones dashed), but only filled slots show their key
// label; the rest appear while dragging.
function renderHotbar() {
  slotNodes.forEach(({ node, label, content }, i) => {
    const id = state.hotbar[i];
    node.classList.toggle("active", state.activeSlot === i);
    node.classList.toggle("filled", !!id);
    label.classList.toggle("shown", !!id);
    if (content.dataset.item === (id ?? "")) return;
    content.dataset.item = id ?? "";
    content.replaceChildren();
    if (id) content.appendChild(drawArt(ITEMS[id].art, { width: SLOT.size, height: SLOT.size }));
    if (id) node.dataset.tooltip = ITEMS[id].name;
    else delete node.dataset.tooltip;
  });
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

const inventory = el("div", "inventory", { width: INVENTORY.w, height: INVENTORY.h }, stage);
inventory.appendChild(roundedRect(INVENTORY.w, INVENTORY.h, { seed: seedFor("inventory") }));
el("div", "panel-label", {}, inventory).textContent = "Inventory";
const invNodes = [];
for (let i = 0; i < INVENTORY_SIZE; i++) {
  const node = el(
    "div",
    "slot inventory-slot",
    {
      left: INV_SLOT.x0 + (i % INV_SLOT.perRow) * INV_SLOT.dx,
      top: INV_SLOT.y0 + Math.floor(i / INV_SLOT.perRow) * INV_SLOT.dy,
      width: INV_SLOT.w,
      height: INV_SLOT.h,
    },
    inventory,
  );
  node.dataset.index = i;
  node.appendChild(roundedRect(INV_SLOT.w, INV_SLOT.h, { seed: seedFor("inventorySlot", i) }));
  invNodes.push({ node, content: el("div", "slot-content", {}, node) });
}

function renderInventory() {
  invNodes.forEach(({ node, content }, i) => {
    const id = state.inventory[i];
    node.classList.toggle("filled", !!id);
    content.replaceChildren();
    if (id) {
      content.appendChild(drawArt(ITEMS[id].art, { width: INV_SLOT.w, height: INV_SLOT.h, mode: "fit", pad: 5 }));
      if (ITEMS[id].stacks) el("span", "stack-count", {}, content).textContent = state.counts[id];
      node.dataset.tooltip = ITEMS[id].name;
    } else delete node.dataset.tooltip;
  });
}

// Adds to the item's stack, or puts it in the first empty slot. Returns false
// if the inventory is full.
function addItem(id, n = 1) {
  if (ITEMS[id].stacks && state.inventory.includes(id)) {
    state.counts[id] += n;
    return true;
  }
  const slot = state.inventory.indexOf(null);
  if (slot === -1) return false;
  state.inventory[slot] = id;
  if (ITEMS[id].stacks) state.counts[id] = n;
  return true;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function selectSlot(i) {
  if (!state.hotbar[i]) return; // empty slot: ignore
  state.activeSlot = i;
  const prev = state.inHands;
  state.inHands = state.hotbar[i];
  renderHotbar();
  if (prev !== state.inHands) renderInHands();
}

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drag) {
    e.preventDefault();
    endDrag(e, true);
    return;
  }
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const m = /^Digit([1-5])$/.exec(e.code);
  if (!m) return;
  e.preventDefault();
  selectSlot(Number(m[1]) - 1 + (e.shiftKey ? 5 : 0));
});

// ---------------------------------------------------------------------------
// Drag and drop (hotbar ⇄ hotbar swaps, hotbar → In Hands selects that slot,
// inventory → hotbar places a reference, hotbar → anywhere else removes it from
// the bar; Escape cancels)
// ---------------------------------------------------------------------------

const toStage = (clientX, clientY) => {
  const r = stage.getBoundingClientRect();
  const s = r.width / STAGE.w;
  return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
};

let drag = null;

// Where a drop would land: a hotbar slot index, "hands" (hotbar drags only), or null.
function dropTargetAt(clientX, clientY, from) {
  const hit = document.elementFromPoint(clientX, clientY)?.closest(".hotbar-slot, .in-hands");
  if (!hit) return null;
  if (hit === inHands) return from === "hotbar" ? "hands" : null;
  return Number(hit.dataset.index);
}

stage.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  const slot = e.target.closest(".hotbar-slot, .inventory-slot");
  if (!slot) return;
  const from = slot.classList.contains("hotbar-slot") ? "hotbar" : "inventory";
  const index = Number(slot.dataset.index);
  const item = from === "hotbar" ? state.hotbar[index] : state.inventory[index];
  drag = { from, index, item, slot, startX: e.clientX, startY: e.clientY, active: false };
  slot.setPointerCapture(e.pointerId);
});

stage.addEventListener("pointermove", (e) => {
  if (!drag) return;
  if (!drag.active) {
    if (!drag.item || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5) return;
    drag.active = true;
    hideTooltip();
    drag.slot.classList.add("dragging-source");
    drag.ghost = el("div", "ghost", {}, stage);
    drag.ghost.appendChild(drawArt(ITEMS[drag.item].art, { width: GHOST.w, height: GHOST.h, mode: "fit", pad: 6 }));
    // Each slot gets a translucent "as if placed" copy; CSS shows it on the hovered slot.
    for (const { preview } of slotNodes) preview.replaceChildren(drawArt(ITEMS[drag.item].art, { width: SLOT.size, height: SLOT.size }));
    if (drag.from === "hotbar") {
      const item = ITEMS[drag.item];
      inHandsPreview.replaceChildren(
        drawArt(item.handsArt ?? item.art, { width: IN_HANDS.size, height: IN_HANDS.size - IN_HANDS_LABEL.h, mode: "fit", pad: 10 }),
      );
    }
    document.body.classList.add("is-dragging");
  }
  const p = toStage(e.clientX, e.clientY);
  drag.ghost.style.transform = `translate(${p.x - GHOST.w / 2}px, ${p.y - GHOST.h / 2}px) rotate(-6deg)`;
  const over = dropTargetAt(e.clientX, e.clientY, drag.from);
  slotNodes.forEach(({ node }, i) => node.classList.toggle("drop-target", i === over));
  inHands.classList.toggle("drop-target", over === "hands");
  // A slot that just became the drop target gives a quick rotational jiggle
  // (not the slot the item is being dragged from: dropping there does nothing).
  const isOwnSlot = drag.from === "hotbar" && over === drag.index;
  if (over !== drag.over && typeof over === "number" && !isOwnSlot) {
    const node = slotNodes[over].node;
    node.classList.remove("jiggle");
    void node.offsetWidth; // restart animation
    node.classList.add("jiggle");
  }
  drag.over = over;
});

function endDrag(e, cancelled = false) {
  if (!drag) return;
  const d = drag;
  drag = null;
  // Hit-test before leaving drag mode, while empty slots are still visible.
  const to = cancelled || !d.active ? null : dropTargetAt(e.clientX, e.clientY, d.from);
  slotNodes.forEach(({ node, preview }) => {
    node.classList.remove("drop-target");
    preview.replaceChildren();
  });
  inHands.classList.remove("drop-target");
  inHandsPreview.replaceChildren();
  document.body.classList.remove("is-dragging");
  d.slot.classList.remove("dragging-source");

  if (!d.active) {
    if (!cancelled && d.from === "hotbar") selectSlot(d.index); // plain click on a hotbar slot
    return;
  }
  if (cancelled) {
    d.ghost.remove(); // cancelled (Escape): nothing changes
    return;
  }

  if (d.from === "hotbar") {
    if (to === "hands") {
      selectSlot(d.index); // same as pressing that slot's hotkey
    } else if (to === null) {
      // Dragged off the bar: remove it from the hotbar (it stays in the inventory).
      state.hotbar[d.index] = null;
      if (state.activeSlot === d.index) state.activeSlot = null;
    } else if (to !== d.index) {
      [state.hotbar[d.index], state.hotbar[to]] = [state.hotbar[to], state.hotbar[d.index]];
      if (state.activeSlot === d.index) state.activeSlot = to;
      else if (state.activeSlot === to) state.activeSlot = d.index;
    }
  } else if (to !== null) {
    state.hotbar[to] = d.item;
    if (state.activeSlot === to && state.inHands !== d.item) {
      state.inHands = d.item;
      renderInHands();
    }
  }
  renderHotbar();
  d.ghost.remove(); // released: the dragged image just disappears
}

stage.addEventListener("pointerup", (e) => endDrag(e));
stage.addEventListener("pointercancel", (e) => endDrag(e, true));

// ---------------------------------------------------------------------------
// Tooltip (mini name label on hover)
// ---------------------------------------------------------------------------

const tooltip = el("div", "tooltip", {}, stage);
const tooltipText = el("span", "", {}, tooltip);
let tooltipFor = null;

function showTooltip(target) {
  if (tooltipFor === target) return;
  tooltipFor = target;
  tooltipText.textContent = target.dataset.tooltip;
  tooltip.querySelector("svg")?.remove();
  tooltip.style.display = "block";
  const w = Math.ceil(tooltipText.offsetWidth + 30);
  const h = 25;
  tooltip.style.width = `${w}px`;
  tooltip.style.height = `${h}px`;
  tooltip.prepend(roundedRect(w, h, { seed: seedFor("tooltip"), fill: "#ffffff" }));
  // Anchor like the drawing: hanging off the top edge, toward the right.
  const r = target.getBoundingClientRect();
  const p = toStage(r.left + r.width * 0.57, r.top);
  tooltip.style.left = `${Math.min(p.x, STAGE.w - w - 6)}px`;
  tooltip.style.top = `${p.y - 10}px`;
}

function hideTooltip() {
  tooltipFor = null;
  tooltip.style.display = "none";
}

stage.addEventListener("pointerover", (e) => {
  if (drag?.active) return;
  const target = e.target.closest("[data-tooltip]");
  if (target) showTooltip(target);
  else hideTooltip();
});
stage.addEventListener("pointerleave", hideTooltip);

// ---------------------------------------------------------------------------
// Fit the stage to the window
// ---------------------------------------------------------------------------

// Position the sections for the current stage size.
function layout() {
  const bottom = STAGE.h - EDGE - KEY_LABEL_H; // bottom of the slots; their labels hang below
  const handsTop = bottom - IN_HANDS.size;
  const pos = (node, left, top) => Object.assign(node.style, { left: `${left}px`, top: `${top}px` });

  pos(handsGroup, IN_HANDS.x, handsTop - KEY_LABEL_H);
  pos(inventory, STAGE.w - EDGE - INVENTORY.w, bottom - INVENTORY.h);

  TILE_AREA.w = STAGE.w - EDGE * 2;
  TILE_AREA.h = STAGE.h - EDGE - BOTTOM_H - TILES_TO_BOTTOM - TILE_AREA.y;
  Object.assign(tileArea.style, { width: `${TILE_AREA.w}px`, height: `${TILE_AREA.h}px` });
  layoutTiles();
}

function fit() {
  const s = Math.min(window.innerWidth / MIN.w, window.innerHeight / MIN.h, 1.5);
  STAGE.w = Math.max(MIN.w, window.innerWidth / s);
  STAGE.h = Math.max(MIN.h, window.innerHeight / s);
  Object.assign(stage.style, { width: `${STAGE.w}px`, height: `${STAGE.h}px` });
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
  layout();
}
window.addEventListener("resize", fit);
fit();

renderHotbar();
renderInventory();
renderInHands();
document.fonts.ready.then(() => document.body.classList.add("ready"));
