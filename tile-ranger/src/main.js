import "./style.css";
import { roundedRect, ellipse, drawArt, SEEDS } from "./sketch.js";

// ---------------------------------------------------------------------------
// Content (only what's in the design file)
// ---------------------------------------------------------------------------

const ITEMS = {
  knife: { name: "Knife", art: "knife", handsArt: "knifeLarge" },
  pickaxe: { name: "Pickaxe", art: "pickaxe" },
};

const TILES = [
  { id: "fern", name: "Fern", art: "fern", shape: "wide", count: 4 },
  { id: "fernWithBerries", name: "Fern with Berries", art: "fernWithBerries", shape: "wide", count: 2 },
  { id: "gnarledTree", name: "Gnarled Tree", art: "gnarledTree", shape: "tall", count: 3 },
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const INVENTORY_SIZE = 10;
const HOTBAR_SIZE = 10; // 0-4 → keys 1-5, 5-9 → shift+1-5

const state = {
  inventory: ["knife", "pickaxe", ...Array(INVENTORY_SIZE - 2).fill(null)],
  hotbar: ["knife", "pickaxe", ...Array(HOTBAR_SIZE - 2).fill(null)],
  activeSlot: 0,
  inHands: "knife",
};

const hotkeyLabel = (i) => (i < 5 ? `${i + 1}` : `shift+${i - 4}`);

// ---------------------------------------------------------------------------
// Layout (stage units — the whole stage is scaled to fit the window)
// ---------------------------------------------------------------------------

const STAGE = { w: 1340, h: 820 };
const FRAME = { x: 20, y: 20, w: 1300, h: 780 };
const EXPLORE = { x: 90, y: 46, w: 211, h: 129 };
const TILE_AREA = { x: 61, y: 197, w: 1220, h: 290 };
const TILE_SIZE = { wide: { w: 237, h: 116 }, tall: { w: 153, h: 249 } };
const TILE_GAP = { x: 44, y: 17 };
const IN_HANDS = { x: 62, y: 533, w: 253, h: 224 };
const SLOT = { w: 103, h: 93, gap: 22, x0: 342, rowY: [664, 529] }; // [bottom row (1-5), top row (shift)]
const INVENTORY = { x: 987, y: 526, w: 293, h: 231 };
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

// Frame
const frame = el("div", "frame", place(FRAME), stage);
frame.appendChild(roundedRect(FRAME.w, FRAME.h, { seed: seedFor("frame") }));
el("div", "title", {}, frame).textContent = "The Valley";

// Explore button — prominent, different shape. Does nothing yet.
const explore = el("button", "explore", place(EXPLORE), stage);
explore.type = "button";
explore.appendChild(ellipse(EXPLORE.w, EXPLORE.h, { seed: seedFor("explore"), fill: BLUE }));
el("span", "label", {}, explore).textContent = "Explore";

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

const tileArea = el("div", "tile-area", place(TILE_AREA), stage);
const tileNodes = TILES.map((tile, i) => {
  const size = TILE_SIZE[tile.shape];
  const node = el("div", `tile ${tile.shape}`, { width: size.w, height: size.h }, tileArea);
  node.dataset.tooltip = tile.name;
  node.appendChild(roundedRect(size.w, size.h, { seed: seedFor(tile.shape === "wide" ? "tileWide" : "tileTall", i) }));
  node.appendChild(drawArt(tile.art, { width: size.w, height: size.h }));
  const badge = el("div", "badge", {}, node);
  badge.appendChild(roundedRect(45, 44, { seed: seedFor("badge", i), fill: "#ffffff" }));
  el("span", "", {}, badge).textContent = `x${tile.count}`;
  return { tile, node };
});

// Tiles flow into columns: a column is a stack of wide tiles, or tall tiles.
// Their screen position is unrelated to where they are in the world; when the
// list or the area changes they slide to their new spot (CSS transition).
function layoutTiles() {
  const rows = Math.max(1, Math.floor((TILE_AREA.h + TILE_GAP.y) / (TILE_SIZE.wide.h + TILE_GAP.y)));
  let x = 0, col = null;
  for (const { tile, node } of tileNodes) {
    const span = tile.shape === "tall" ? 2 : 1;
    if (!col || col.shape !== tile.shape || col.used + span > Math.max(rows, span)) {
      if (col) x += TILE_SIZE[col.shape].w + TILE_GAP.x;
      col = { shape: tile.shape, used: 0 };
    }
    const y = col.used * (TILE_SIZE.wide.h + TILE_GAP.y);
    col.used += span;
    node.style.transform = `translate(${x}px, ${y}px)`;
  }
}
layoutTiles();

// ---------------------------------------------------------------------------
// In Hands
// ---------------------------------------------------------------------------

el("div", "key-label", { left: IN_HANDS.x, top: IN_HANDS.y - 34, width: IN_HANDS.w }, stage).textContent = "'G'";
const inHands = el("div", "in-hands", place(IN_HANDS), stage);
inHands.appendChild(roundedRect(IN_HANDS.w, IN_HANDS.h, { seed: seedFor("inHands") }));
const inHandsArt = el("div", "in-hands-art", {}, inHands);
const inHandsLabel = el("div", "in-hands-label", {}, inHands);
inHandsLabel.appendChild(roundedRect(141, 39, { seed: seedFor("inHandsLabel"), fill: "#ffffff" }));
el("span", "", {}, inHandsLabel).textContent = "In Hands";

function renderInHands() {
  inHandsArt.replaceChildren();
  const item = ITEMS[state.inHands];
  if (!item) return;
  inHandsArt.appendChild(
    item.handsArt
      ? drawArt(item.handsArt)
      : // No big drawing for this item: fit the small one where the big knife sits.
        (() => {
          const box = el("div", "", { left: 46, top: 52, width: 161, height: 118 });
          box.appendChild(drawArt(item.art, { width: 161, height: 118, mode: "fit" }));
          return box;
        })(),
  );
  inHandsArt.classList.remove("pop");
  void inHandsArt.offsetWidth; // restart animation
  inHandsArt.classList.add("pop");
}

// ---------------------------------------------------------------------------
// Hotbar
// ---------------------------------------------------------------------------

const slotNodes = [];
for (let i = 0; i < HOTBAR_SIZE; i++) {
  const row = i < 5 ? 0 : 1;
  const x = SLOT.x0 + (i % 5) * (SLOT.w + SLOT.gap);
  const y = SLOT.rowY[row];
  el("div", "key-label", { left: x, top: y - 34, width: SLOT.w }, stage).textContent = hotkeyLabel(i);
  const node = el("div", "slot hotbar-slot", { left: x, top: y, width: SLOT.w, height: SLOT.h }, stage);
  node.dataset.index = i;
  const target = roundedRect(SLOT.w, SLOT.h, { seed: seedFor("slot", i + 20), stroke: "transparent", fill: BLUE, fillStyle: "hachure" });
  target.classList.add("drop-hint");
  node.appendChild(target);
  const normal = roundedRect(SLOT.w, SLOT.h, { seed: seedFor("slot", i) });
  normal.classList.add("frame-normal");
  node.appendChild(normal);
  const active = roundedRect(SLOT.w, SLOT.h, { seed: seedFor("slot", i), stroke: ORANGE, strokeWidth: 4 });
  active.classList.add("frame-active");
  node.appendChild(active);
  slotNodes.push({ node, content: el("div", "slot-content", {}, node) });
}

function renderHotbar() {
  slotNodes.forEach(({ node, content }, i) => {
    const id = state.hotbar[i];
    node.classList.toggle("active", state.activeSlot === i);
    node.classList.toggle("filled", !!id);
    if (content.dataset.item === (id ?? "")) return;
    content.dataset.item = id ?? "";
    content.replaceChildren();
    if (id) content.appendChild(drawArt(ITEMS[id].art));
    if (id) node.dataset.tooltip = ITEMS[id].name;
    else delete node.dataset.tooltip;
  });
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

const inventory = el("div", "inventory", place(INVENTORY), stage);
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
      node.dataset.tooltip = ITEMS[id].name;
    } else delete node.dataset.tooltip;
  });
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function selectSlot(i) {
  state.activeSlot = i;
  const prev = state.inHands;
  state.inHands = state.hotbar[i];
  renderHotbar();
  if (prev !== state.inHands) renderInHands();
}

window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const m = /^Digit([1-5])$/.exec(e.code);
  if (!m) return;
  e.preventDefault();
  selectSlot(Number(m[1]) - 1 + (e.shiftKey ? 5 : 0));
});

// ---------------------------------------------------------------------------
// Drag and drop (hotbar ⇄ hotbar swaps, inventory → hotbar places a reference,
// hotbar → anywhere else removes it from the bar)
// ---------------------------------------------------------------------------

const toStage = (clientX, clientY) => {
  const r = stage.getBoundingClientRect();
  const s = r.width / STAGE.w;
  return { x: (clientX - r.left) / s, y: (clientY - r.top) / s };
};

let drag = null;

function hotbarSlotAt(clientX, clientY) {
  const hit = document.elementFromPoint(clientX, clientY)?.closest(".hotbar-slot");
  return hit ? Number(hit.dataset.index) : null;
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
    drag.ghost.appendChild(drawArt(ITEMS[drag.item].art, { width: 90, height: 80, mode: "fit", pad: 8 }));
    document.body.classList.add("is-dragging");
  }
  const p = toStage(e.clientX, e.clientY);
  drag.ghost.style.transform = `translate(${p.x - 45}px, ${p.y - 40}px) rotate(-6deg)`;
  const over = hotbarSlotAt(e.clientX, e.clientY);
  slotNodes.forEach(({ node }, i) => node.classList.toggle("drop-target", i === over));
});

function endDrag(e, cancelled = false) {
  if (!drag) return;
  const d = drag;
  drag = null;
  slotNodes.forEach(({ node }) => node.classList.remove("drop-target"));
  document.body.classList.remove("is-dragging");
  d.slot.classList.remove("dragging-source");

  if (!d.active) {
    if (!cancelled && d.from === "hotbar") selectSlot(d.index); // plain click on a hotbar slot
    return;
  }

  const to = cancelled ? null : hotbarSlotAt(e.clientX, e.clientY);
  let outcome = "drop";
  if (d.from === "hotbar") {
    if (to === null) {
      // Dragged off the bar: remove it from the hotbar (it stays in the inventory).
      state.hotbar[d.index] = null;
      if (state.activeSlot === d.index) state.activeSlot = null;
      outcome = "remove";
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
  } else {
    outcome = "return";
  }
  renderHotbar();

  const ghost = d.ghost;
  ghost.classList.add(outcome);
  ghost.addEventListener("animationend", () => ghost.remove(), { once: true });
  setTimeout(() => ghost.remove(), 400);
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
  tooltip.style.left = `${Math.min(p.x, FRAME.x + FRAME.w - w - 6)}px`;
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

function fit() {
  const s = Math.min(window.innerWidth / STAGE.w, window.innerHeight / STAGE.h, 1.5);
  stage.style.transform = `translate(-50%, -50%) scale(${s})`;
}
window.addEventListener("resize", fit);
fit();

renderHotbar();
renderInventory();
renderInHands();
document.fonts.ready.then(() => document.body.classList.add("ready"));
