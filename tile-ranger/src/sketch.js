// Hand-drawn rendering that mirrors how Excalidraw draws its elements, so the
// game looks like the design file:
//  - boxes/ellipses: rough.js with Excalidraw's option mapping (seeded, so the
//    wobble is stable across redraws)
//  - freedraw art: perfect-freehand with Excalidraw's stroke options
import rough from "roughjs";
import { getStroke } from "perfect-freehand";
import data from "./art.json";

export const INK = "#1e1e1e";
export const SEEDS = data.seeds;
const ART = data.art;
const SVG_NS = "http://www.w3.org/2000/svg";
const generator = rough.generator();

function svgEl(width, height) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.classList.add("sketch");
  return svg;
}

// Excalidraw's adjustRoughness(): small shapes get calmer lines.
function adjustRoughness(roughness, w, h, rounded) {
  const max = Math.max(w, h);
  const min = Math.min(w, h);
  if ((min >= 20 && max >= 50) || (min >= 15 && rounded)) return roughness;
  return Math.min(roughness / (max < 10 ? 3 : 2), 2.5);
}

function roughOptions({ w, h, seed, stroke = INK, strokeWidth = 2, fill, fillStyle = "solid", roughness = 1, rounded }) {
  return {
    seed,
    strokeWidth,
    fillWeight: strokeWidth / 2,
    hachureGap: strokeWidth * 4,
    roughness: adjustRoughness(roughness, w, h, rounded),
    stroke,
    preserveVertices: true,
    fill,
    fillStyle,
  };
}

function appendDrawable(svg, drawable) {
  for (const p of generator.toPaths(drawable)) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", p.d);
    path.setAttribute("stroke", p.stroke);
    path.setAttribute("stroke-width", p.strokeWidth);
    path.setAttribute("fill", p.fill || "none");
    svg.appendChild(path);
  }
}

// Excalidraw's "round" rectangle (adaptive radius, 32px max).
export function roundedRect(w, h, opts = {}) {
  const x = Math.min(w, h);
  const r = x <= 128 ? x * 0.25 : 32;
  const d = `M ${r} 0 L ${w - r} 0 Q ${w} 0, ${w} ${r} L ${w} ${h - r} Q ${w} ${h}, ${w - r} ${h} L ${r} ${h} Q 0 ${h}, 0 ${h - r} L 0 ${r} Q 0 0, ${r} 0`;
  const svg = svgEl(w, h);
  appendDrawable(svg, generator.path(d, roughOptions({ w, h, rounded: true, ...opts })));
  return svg;
}

export function ellipse(w, h, opts = {}) {
  const svg = svgEl(w, h);
  appendDrawable(svg, generator.ellipse(w / 2, h / 2, w, h, { ...roughOptions({ w, h, ...opts }), curveFitting: 1 }));
  return svg;
}

// --- freedraw ---

const med = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// Excalidraw's getSvgPathFromStroke()
function pathFromStroke(points) {
  if (!points.length) return "";
  const max = points.length - 1;
  return points
    .reduce(
      (acc, point, i, arr) => {
        if (i === max) acc.push(point, med(point, arr[0]), "L", arr[0], "Z");
        else acc.push(point, med(point, arr[i + 1]));
        return acc;
      },
      ["M", points[0], "Q"],
    )
    .join(" ")
    .replace(/(\s?[A-Z]?,?-?[0-9]*\.[0-9]{0,2})(([0-9]|e|-)*)/g, "$1");
}

function freedrawPath(points, strokeWidth, sizeScale) {
  return pathFromStroke(
    getStroke(points, {
      simulatePressure: true,
      size: strokeWidth * 4.25 * sizeScale,
      thinning: 0.6,
      smoothing: 0.5,
      streamline: 0.5,
      easing: (t) => Math.sin((t * Math.PI) / 2),
      last: false,
    }),
  );
}

function artBounds(art) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of art.strokes)
    for (const [x, y] of s.points) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
  return { minX, minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Draws a named piece of art from the design file.
 *
 * mode "native": the art keeps its placement inside the box it was drawn in
 *   (the box is `art.width × art.height`; pass a different size to scale).
 * mode "fit": the art's own bounds are centred and scaled into width×height
 *   minus `pad`. Stroke weight stays close to the drawing's regardless of scale.
 */
export function drawArt(name, { width, height, mode = "native", pad = 0, color = INK } = {}) {
  const art = ART[name];
  if (!art) throw new Error(`unknown art: ${name}`);
  width ??= art.width;
  height ??= art.height;
  let scale, ox, oy;
  if (mode === "fit") {
    const b = artBounds(art);
    scale = Math.min((width - pad * 2) / b.w, (height - pad * 2) / b.h);
    ox = (width - b.w * scale) / 2 - b.minX * scale;
    oy = (height - b.h * scale) / 2 - b.minY * scale;
  } else {
    scale = Math.min(width / art.width, height / art.height);
    ox = (width - art.width * scale) / 2;
    oy = (height - art.height * scale) / 2;
  }
  // Scale line weight a little with size so tiny icons don't turn to blobs.
  const sizeScale = Math.max(0.55, Math.min(1, scale));
  const svg = svgEl(width, height);
  for (const stroke of art.strokes) {
    const pts = stroke.points.map(([x, y]) => [x * scale + ox, y * scale + oy]);
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", freedrawPath(pts, stroke.strokeWidth, sizeScale));
    path.setAttribute("fill", color);
    svg.appendChild(path);
  }
  return svg;
}
