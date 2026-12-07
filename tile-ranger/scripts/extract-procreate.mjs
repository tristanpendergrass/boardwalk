// Pulls the hand-drawn art out of the Procreate design file into one PNG per
// drawing in src/art/ (src/sketch.js picks up every PNG there by file name).
//
//   npm run extract-procreate [-- path/to/file.procreate] [-- --sheet]
//
// Defaults to design/tileranger_1.procreate. --sheet also writes
// design/procreate-canvas.png (the whole canvas, quarter scale, on white) to
// help find crop boxes for new drawings.
//
// A .procreate file is a zip: Document.archive (a binary plist describing the
// canvas and layers) plus, per layer, a folder of 256px tiles named
// "col~row.lz4". Each tile is Apple's chunked LZ4 ("bv41" blocks that may refer
// back into earlier blocks) holding premultiplied RGBA. Visible layers are
// composited, then the canvas is turned to the orientation it was drawn in.
//
// Each drawing is found by a rough search box (CROPS, in canvas pixels of the
// turned canvas); its ink is trimmed to the tight bounds, padded, and scaled
// down so its long side is at most `max` px. Keep each box clear of the
// drawing's handwritten label. A warning means ink touches the box edge: the
// box is cutting the drawing off or reaching into a label.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import bplist from "bplist-parser";
import lz4 from "lz4js";
import { PNG } from "pngjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");
const args = process.argv.slice(2);
const SOURCE = args.find((a) => !a.startsWith("--")) ?? path.join(ROOT, "design", "tileranger_1.procreate");
const OUT = path.join(ROOT, "src", "art");

// name -> [[x0, y0, x1, y1] search box on the turned canvas, max output size,
// straighten]. straighten (degrees, optional) turns a drawing that was drawn
// leaning: positive turns it anticlockwise, about the box's centre, before
// cropping.
const ICON = 160, SCENE = 360;
const CROPS = {
  fiber: [[360, 240, 480, 390], ICON],
  berry: [[525, 246, 648, 378], ICON],
  log: [[684, 234, 804, 399], ICON],
  pickaxe: [[870, 270, 1005, 393], ICON],
  knife: [[1050, 255, 1140, 399], ICON],
  axe: [[1155, 246, 1248, 387], ICON],
  bow: [[1305, 234, 1410, 399], ICON],
  arrow: [[1449, 255, 1560, 390], ICON],
  binoculars: [[1656, 210, 1818, 381], ICON],
  cave: [[270, 480, 600, 798], SCENE, 3],
  pond: [[630, 600, 905, 842], SCENE, 8],
  house: [[990, 500, 1356, 860], SCENE, 4.5],
};

// --- read the document ---

const zip = new AdmZip(SOURCE);
const [root] = bplist.parseBuffer(zip.readFile("Document.archive"));
const objs = root.$objects;
const deref = (v) => (v && v.UID !== undefined ? objs[v.UID] : v);
const doc = deref(root.$top.root);
const [W, H] = deref(doc.size).match(/\d+/g).map(Number);
const T = doc.tileSize;
const orientation = doc.orientation;
const layers = deref(doc.layers)["NS.objects"].map(deref).filter((l) => !l.hidden);

// --- decode and composite the layers (bottom layer is last in the list) ---

function inflate(raw) {
  const dst = new Uint8Array(T * T * 4 + 65536);
  let i = 0, o = 0;
  while (i < raw.length) {
    const magic = raw.toString("latin1", i, i + 4);
    if (magic === "bv4$") break;
    if (magic === "bv4-") { // stored uncompressed
      const n = raw.readUInt32LE(i + 4);
      dst.set(raw.subarray(i + 8, i + 8 + n), o);
      o += n; i += 8 + n;
      continue;
    }
    if (magic !== "bv41") throw new Error(`unexpected LZ4 block "${magic}"`);
    const dsz = raw.readUInt32LE(i + 4), csz = raw.readUInt32LE(i + 8);
    lz4.decompressBlock(raw, dst, i + 12, csz, o);
    o += dsz; i += 12 + csz;
  }
  return dst.subarray(0, o);
}

const cols = Math.ceil(W / T), rows = Math.ceil(H / T);
const canvas = new Float32Array(W * H * 4); // straight RGBA, 0-1
for (const layer of [...layers].reverse()) {
  const uuid = deref(layer.UUID);
  const opacity = layer.opacity ?? 1;
  for (const entry of zip.getEntries().filter((e) => e.entryName.startsWith(`${uuid}/`) && e.entryName.endsWith(".lz4"))) {
    const [c, r] = path.basename(entry.entryName, ".lz4").split("~").map(Number);
    const px = inflate(entry.getData());
    const tw = c === cols - 1 && W % T ? W % T : T;
    const th = r === rows - 1 && H % T ? H % T : T;
    const stride = px.length / 4 === T * T ? T : tw;
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const si = (y * stride + x) * 4;
        const a = (px[si + 3] / 255) * opacity;
        if (!a) continue;
        const di = ((r * T + y) * W + c * T + x) * 4;
        const da = canvas[di + 3], oa = a + da * (1 - a);
        for (let k = 0; k < 3; k++) {
          const src = px[si + k] / 255 / (px[si + 3] / 255); // un-premultiply
          canvas[di + k] = (src * a + canvas[di + k] * da * (1 - a)) / oa;
        }
        canvas[di + 3] = oa;
      }
  }
}

// --- turn to the orientation it was drawn in ---
// Orientation 4 (landscape) is a transpose of the stored canvas. Other
// orientations haven't been seen yet: check the --sheet output if they come up.

let CW = W, CH = H, at = (x, y) => (y * W + x) * 4;
if (orientation === 4) {
  CW = H; CH = W;
  at = (x, y) => (x * W + y) * 4;
} else if (orientation !== 1) {
  console.warn(`orientation ${orientation} is untested: check the output (run with --sheet)`);
}
const alpha = (x, y) => (x >= 0 && y >= 0 && x < CW && y < CH ? canvas[at(x, y) + 3] : 0);

// alpha of the canvas turned anticlockwise by `deg` about (cx, cy), bilinear
function turned(deg, cx, cy) {
  const t = (deg * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  return (x, y) => {
    const dx = x - cx, dy = y - cy;
    const sx = cx + dx * cos - dy * sin, sy = cy + dx * sin + dy * cos;
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    return (
      alpha(x0, y0) * (1 - fx) * (1 - fy) + alpha(x0 + 1, y0) * fx * (1 - fy) +
      alpha(x0, y0 + 1) * (1 - fx) * fy + alpha(x0 + 1, y0 + 1) * fx * fy
    );
  };
}

if (args.includes("--sheet")) {
  const s = 4, w = Math.floor(CW / s), h = Math.floor(CH / s), png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) a = Math.max(a, alpha(x * s + i, y * s + j));
      const d = (y * w + x) * 4;
      png.data[d] = png.data[d + 1] = png.data[d + 2] = Math.round(255 * (1 - a));
      png.data[d + 3] = 255;
    }
  const sheet = path.join(ROOT, "design", "procreate-canvas.png");
  fs.writeFileSync(sheet, PNG.sync.write(png));
  console.log(`wrote ${path.relative(ROOT, sheet)} (${CW}x${CH} canvas at 1/${s} scale: multiply by ${s} for CROPS)`);
}

// --- crop ---

fs.mkdirSync(OUT, { recursive: true });
const INK = 0x1e;
for (const [name, [[x0, y0, x1, y1], max, straighten = 0]] of Object.entries(CROPS)) {
  const ink = straighten ? turned(straighten, (x0 + x1) / 2, (y0 + y1) / 2) : alpha;
  let mx = Infinity, my = Infinity, Mx = -1, My = -1;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++)
      if (ink(x, y) > 20 / 255) {
        mx = Math.min(mx, x); my = Math.min(my, y);
        Mx = Math.max(Mx, x); My = Math.max(My, y);
      }
  if (Mx < 0) throw new Error(`no ink found for ${name}`);
  if (mx === x0 || my === y0 || Mx === x1 - 1 || My === y1 - 1) console.warn(`  ${name}: ink touches the search box edge`);
  const pad = 6;
  mx = Math.max(0, mx - pad); my = Math.max(0, my - pad);
  Mx = Math.min(CW - 1, Mx + pad); My = Math.min(CH - 1, My + pad);
  const w = Mx - mx + 1, h = My - my + 1;
  const s = Math.min(1, max / Math.max(w, h));
  const ow = Math.round(w * s), oh = Math.round(h * s);
  const png = new PNG({ width: ow, height: oh });
  for (let y = 0; y < oh; y++)
    for (let x = 0; x < ow; x++) {
      // box filter: average alpha over the source pixels this one covers
      const sx0 = Math.floor(x / s) + mx, sy0 = Math.floor(y / s) + my;
      const sx1 = Math.max(sx0 + 1, Math.floor((x + 1) / s) + mx), sy1 = Math.max(sy0 + 1, Math.floor((y + 1) / s) + my);
      let a = 0, n = 0;
      for (let yy = sy0; yy < sy1; yy++) for (let xx = sx0; xx < sx1; xx++) { a += ink(xx, yy); n++; }
      const d = (y * ow + x) * 4;
      png.data[d] = png.data[d + 1] = png.data[d + 2] = INK;
      png.data[d + 3] = Math.round((a / n) * 255);
    }
  fs.writeFileSync(path.join(OUT, `${name}.png`), PNG.sync.write(png));
  console.log(`${name}: ${ow}x${oh}`);
}
