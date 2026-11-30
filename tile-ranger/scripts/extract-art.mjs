// Pulls the hand-drawn art out of the Excalidraw design file into src/art.json,
// so the game draws the exact strokes from the drawing.
//
//   node scripts/extract-art.mjs
//
// Each art piece is named after an element in the drawing (usually the tile or
// slot box it was drawn in). Every freedraw stroke whose bounding-box centre
// falls inside that box is collected, with points made relative to the box, so
// the art keeps the same placement inside the box as in the drawing.
//
// Rough boxes (tiles, slots, panels) are re-drawn at runtime with rough.js; we
// copy their seeds here so they get the same wobble as in the drawing.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DESIGN = path.join(HERE, "..", "design", "tileranger_v1.excalidraw");
const OUT = path.join(HERE, "..", "src", "art.json");

// art name -> id (prefix) of the box it was drawn inside
const ART_SOURCES = {
  fern: "fIGw_O",
  fernWithBerries: "W6A9AG",
  gnarledTree: "Jav7pI",
  knife: "2NPFjz",
  knifeLarge: "p3XakJ",
  pickaxe: "a9PF8t",
};

// rough-shape template name -> id (prefix) of the element whose seed it borrows
const SEED_SOURCES = {
  frame: "d0Btit",
  explore: "K05odS",
  tileWide: "fIGw_O",
  tileTall: "Jav7pI",
  badge: "8vg4OH",
  tooltip: "W9s4Kz",
  inHands: "p3XakJ",
  inHandsLabel: "DNVxMj",
  slot: "a9PF8t",
  inventory: "aa_swC",
  inventorySlot: "1-6sHw",
};

const scene = JSON.parse(fs.readFileSync(DESIGN, "utf8"));
const elements = scene.elements.filter((e) => !e.isDeleted);
const byPrefix = (prefix) => {
  const matches = elements.filter((e) => e.id.startsWith(prefix));
  if (matches.length !== 1) throw new Error(`expected one element with id ${prefix}, found ${matches.length}`);
  return matches[0];
};

const round = (n) => Math.round(n * 100) / 100;

function strokeBounds(el) {
  const xs = el.points.map((p) => p[0] + el.x);
  const ys = el.points.map((p) => p[1] + el.y);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

const art = {};
for (const [name, prefix] of Object.entries(ART_SOURCES)) {
  const box = byPrefix(prefix);
  const strokes = elements
    .filter((e) => e.type === "freedraw")
    .filter((e) => {
      const b = strokeBounds(e);
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      return cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height;
    })
    .map((e) => ({
      strokeWidth: e.strokeWidth,
      points: e.points.map(([x, y]) => [round(x + e.x - box.x), round(y + e.y - box.y)]),
    }));
  if (!strokes.length) throw new Error(`no strokes found for ${name}`);
  art[name] = { width: round(box.width), height: round(box.height), strokes };
}

const seeds = {};
for (const [name, prefix] of Object.entries(SEED_SOURCES)) seeds[name] = byPrefix(prefix).seed;

fs.writeFileSync(OUT, JSON.stringify({ art, seeds }) + "\n");
for (const [name, a] of Object.entries(art)) console.log(`${name}: ${a.strokes.length} strokes`);
