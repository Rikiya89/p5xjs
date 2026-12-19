"use strict";

const W = 1080;
const H = 1920;
const FPS = 60;
const MAX_QUEUED_FRAMES = 4;

// Loop length: 10 s by default. ?sec=8 changes the duration; the motion stays one period.
const MAX_DURATION = loopSeconds();
const MAX_FRAMES = FPS * MAX_DURATION;
const LOOP_FRAMES = MAX_FRAMES;
const TAU = Math.PI * 2;

// Neo-Swiss palette, same { r, g, b } structure as the rest of the series.
const BG = { r: 242, g: 240, b: 234 };      // #F2F0EA off-white
const INK = { r: 17, g: 17, b: 17 };        // #111111 near-black
const CHARCOAL = { r: 32, g: 32, b: 32 };   // #202020
const MUTED = { r: 168, g: 166, b: 159 };   // #A8A69F
const COBALT = { r: 36, g: 71, b: 255 };    // #2447FF

// Asymmetric 12-column grid: 84 px margins, 54 px columns, 24 px gutters.
const GRID = {
  left: 84,
  right: W - 84,
  colStep: 78,
};

function loopSeconds() {
  const value = typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("sec")) : NaN;
  return Number.isInteger(value) && value >= 4 && value <= 20 ? value : 10;
}

function gridX(column) {
  return GRID.left + GRID.colStep * column;
}

// Editorial title, technical column, stage and formula band.
const HUD = {
  safeX: 56,
  headerY: 214,
  ruleTopY: 252,
  titleY: 278,
  titleLead: 76,
  subtitleY: 440,
  columnY: 280,
  columnLead: 34,
  trackY: 500,
  readoutY: 516,
  ruleBottomY: 1268,
  formulaY: 1284,
  citationY: 1410,
};

// The construction is fitted once over the whole loop into this box.
const STAGE = {
  left: GRID.left,
  right: GRID.right,
  top: 556,
  bottom: 1250,
  padding: 26,
};

const PARAMS = {
  speed: 1,          // preview playback only; recording is always one exact period
  construction: 0.6, // opacity of construction lines, circles and guides
  stroke: 1,         // global line-weight multiplier
};

const DEFAULT_LAYERS = {
  construction: true, circles: true, rings: true, inner: true,
  traces: true, fermat: true, notes: true, math: true,
};

const LOCUS_SAMPLES = 360;
const TAIL_SAMPLES = 54;

let canvasEl;
let grainPg;
let loopProgress = 0;
let muxer = null;
let encoder = null;
let isRecording = false;
let isFinalizing = false;
let recFrameCount = 0;

const sim = {
  paused: false,
  playhead: 0,
  layers: { ...DEFAULT_LAYERS },
  frameCost: 0,
};

// ================================================================
// GEOMETRY STATE — allocated once, rewritten in place each frame
// ================================================================

const geo = Napoleon.createState();
const fit = { scale: 1, cx: 0, cy: 0 };
const loci = {
  G: [0, 1, 2].map(() => new Float32Array(LOCUS_SAMPLES * 2)),
  fermat: new Float32Array(LOCUS_SAMPLES * 2),
};
const live = { angle: 60, residual: 0, inner: 0 };

// Fixed framing: one scale for the whole period, fitted to the core figure
// (vertices, outward apexes, Napoleon ring) plus the label margin. The larger
// circumcircles may run past it and are clipped to the stage.
function fitStage() {
  const probe = Napoleon.createState();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < LOCUS_SAMPLES; i++) {
    Napoleon.at(probe, i / LOCUS_SAMPLES);
    const ring = probe.outer.side / Napoleon.SQRT3;
    minX = Math.min(minX, -ring);
    maxX = Math.max(maxX, ring);
    minY = Math.min(minY, -ring);
    maxY = Math.max(maxY, ring);
    for (let k = 0; k < 3; k++) {
      const { G, apex } = probe.outer;
      for (const p of [probe.V[k], apex[k]]) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      loci.G[k][2 * i] = G[k].x;
      loci.G[k][2 * i + 1] = G[k].y;
    }
    loci.fermat[2 * i] = probe.fermat.x;
    loci.fermat[2 * i + 1] = probe.fermat.y;
  }
  const w = STAGE.right - STAGE.left - 2 * STAGE.padding;
  const h = STAGE.bottom - STAGE.top - 2 * STAGE.padding;
  fit.scale = Math.min(w / (maxX - minX), h / (maxY - minY));
  fit.cx = (STAGE.left + STAGE.right) / 2 - fit.scale * (minX + maxX) / 2;
  fit.cy = (STAGE.top + STAGE.bottom) / 2 - fit.scale * (minY + maxY) / 2;
}

function sx(p) {
  return fit.cx + fit.scale * p.x;
}

function sy(p) {
  return fit.cy + fit.scale * p.y;
}

function updateGeometry() {
  Napoleon.at(geo, loopProgress === 1 ? 0 : loopProgress);
  const { G, d, side } = geo.outer;
  const ax = G[1].x - G[0].x;
  const ay = G[1].y - G[0].y;
  const bx = G[2].x - G[0].x;
  const by = G[2].y - G[0].y;
  live.angle = Math.acos(clamp((ax * bx + ay * by) / (d[2] * d[1]), -1, 1)) * 180 / Math.PI;
  const inner = geo.inner.d;
  live.residual = Math.max(
    (Math.max(d[0], d[1], d[2]) - Math.min(d[0], d[1], d[2])) / side,
    (Math.max(inner[0], inner[1], inner[2]) - Math.min(inner[0], inner[1], inner[2])) / geo.inner.side,
  );
}

function setup() {
  canvasEl = createCanvas(W, H).elt;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  grainPg.pixelDensity(1);
  fitStage();
  buildLabelTracks();
  bakeGrain();
  bindUI();
  updateStaticUI();
  syncControls();
}

// ================================================================
// RENDER — construction drawn straight to the 2D context
// ================================================================

function rgba(c, alpha) {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${clamp(alpha, 0, 1)})`;
}

function lineStyle(ctx, c, alpha, weight, dash) {
  ctx.strokeStyle = rgba(c, alpha);
  ctx.lineWidth = weight * PARAMS.stroke;
  ctx.setLineDash(dash || []);
}

function strokeTriangle(ctx, p, q, r) {
  ctx.beginPath();
  ctx.moveTo(sx(p), sy(p));
  ctx.lineTo(sx(q), sy(q));
  ctx.lineTo(sx(r), sy(r));
  ctx.closePath();
  ctx.stroke();
}

function strokeSegment(ctx, p, q) {
  ctx.beginPath();
  ctx.moveTo(sx(p), sy(p));
  ctx.lineTo(sx(q), sy(q));
  ctx.stroke();
}

function strokeCircle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  const ctx = drawingContext;
  const k = PARAMS.construction;
  const L = sim.layers;
  const { V, outer, inner, centroid } = geo;
  const ox = sx(centroid);
  const oy = sy(centroid);
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (L.traces) drawTraces(ctx);
  if (L.rings) drawRings(ctx, ox, oy, k);

  // Circumcircles of the three outward equilateral triangles: centre Gᵢ, radius side/√3.
  if (L.circles) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(STAGE.left, STAGE.top, STAGE.right - STAGE.left, STAGE.bottom - STAGE.top);
    ctx.clip();
    lineStyle(ctx, INK, 0.2 * k, 0.8);
    for (let i = 0; i < 3; i++) {
      strokeCircle(ctx, sx(outer.G[i]), sy(outer.G[i]), fit.scale * geo.sides[i] / Napoleon.SQRT3);
    }
    ctx.restore();
  }

  if (L.construction) {
    for (let i = 0; i < 3; i++) {
      const p = V[(i + 1) % 3];
      const q = V[(i + 2) % 3];
      if (L.inner) {
        lineStyle(ctx, CHARCOAL, 0.3 * k, 0.8, [5, 5]);
        strokeTriangle(ctx, p, q, inner.apex[i]);
      }
      lineStyle(ctx, INK, 0.72 * k, 1.1);
      strokeTriangle(ctx, p, q, outer.apex[i]);
      // Median of the equilateral: apex → midpoint of the base passes through Gᵢ.
      lineStyle(ctx, INK, 0.22 * k, 0.7, [1, 4]);
      ctx.beginPath();
      ctx.moveTo(sx(outer.apex[i]), sy(outer.apex[i]));
      ctx.lineTo((sx(p) + sx(q)) / 2, (sy(p) + sy(q)) / 2);
      ctx.stroke();
    }
  }

  // Vᵢ → outward apex Dᵢ: all three lines meet at the Fermat point.
  if (L.fermat) {
    lineStyle(ctx, INK, 0.3 * k, 0.8, [6, 4]);
    for (let i = 0; i < 3; i++) strokeSegment(ctx, V[i], outer.apex[i]);
  }

  // Original triangle ABC.
  lineStyle(ctx, INK, 0.95, 2.2);
  strokeTriangle(ctx, V[0], V[1], V[2]);

  if (L.inner) {
    lineStyle(ctx, COBALT, 0.6, 1);
    strokeTriangle(ctx, inner.G[0], inner.G[1], inner.G[2]);
  }

  // Outer Napoleon triangle — the dominant figure.
  ctx.fillStyle = rgba(COBALT, 0.06);
  ctx.beginPath();
  ctx.moveTo(sx(outer.G[0]), sy(outer.G[0]));
  ctx.lineTo(sx(outer.G[1]), sy(outer.G[1]));
  ctx.lineTo(sx(outer.G[2]), sy(outer.G[2]));
  ctx.closePath();
  ctx.fill();
  lineStyle(ctx, COBALT, 1, 3.4);
  ctx.stroke();

  drawMarkers(ctx, ox, oy);
  if (L.notes) drawAnnotations(ctx, ox, oy);
  ctx.restore();
}

// Concentric rings about the common centre O = (A + B + C) / 3, all derived
// from the Napoleon side lengths, plus the three C₃ mirror axes.
function drawRings(ctx, ox, oy, k) {
  const { outer } = geo;
  const rOut = fit.scale * outer.side / Napoleon.SQRT3;
  lineStyle(ctx, COBALT, 0.4 * k, 1);
  strokeCircle(ctx, ox, oy, rOut);
  lineStyle(ctx, MUTED, 0.8 * k, 0.8);
  strokeCircle(ctx, ox, oy, rOut / 2);

  // Twelve ticks every 30°, locked to the orientation of the Napoleon triangle.
  const base = Math.atan2(outer.G[0].y - geo.centroid.y, outer.G[0].x - geo.centroid.x);
  lineStyle(ctx, INK, 0.5 * k, 0.9);
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = base + i * TAU / 12;
    const r0 = rOut + (i % 4 === 0 ? 0 : 4);
    const r1 = rOut + (i % 4 === 0 ? 18 : 10);
    ctx.moveTo(ox + r0 * Math.cos(a), oy + r0 * Math.sin(a));
    ctx.lineTo(ox + r1 * Math.cos(a), oy + r1 * Math.sin(a));
  }
  ctx.stroke();

  // Mirror axes: vertex Gᵢ through O to the midpoint of the opposite side, extended.
  lineStyle(ctx, INK, 0.16 * k, 0.8);
  ctx.beginPath();
  for (let i = 0; i < 3; i++) {
    const a = base + i * TAU / 3;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ctx.moveTo(ox - 0.5 * rOut * c, oy - 0.5 * rOut * s);
    ctx.lineTo(ox + (rOut + 30) * c, oy + (rOut + 30) * s);
  }
  ctx.stroke();
}

// Precomputed closed loci of G₁ G₂ G₃ and the Fermat point over one period,
// plus a short cobalt tail resampled from t with wrap-around (seam-safe).
function drawTraces(ctx) {
  const k = PARAMS.construction;
  const tracePath = (buf) => {
    ctx.beginPath();
    for (let i = 0; i < LOCUS_SAMPLES; i++) {
      const x = fit.cx + fit.scale * buf[2 * i];
      const y = fit.cy + fit.scale * buf[2 * i + 1];
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  };
  lineStyle(ctx, MUTED, 0.75 * k, 0.8);
  for (const buf of loci.G) tracePath(buf);
  if (sim.layers.fermat) {
    lineStyle(ctx, MUTED, 0.75 * k, 0.8, [1, 4]);
    tracePath(loci.fermat);
  }

  const head = (loopProgress === 1 ? 0 : loopProgress) * LOCUS_SAMPLES;
  const h0 = Math.floor(head);
  ctx.setLineDash([]);
  ctx.lineWidth = 1.6 * PARAMS.stroke;
  for (const buf of loci.G) {
    for (let j = 0; j < TAIL_SAMPLES; j++) {
      const a = (h0 - j + LOCUS_SAMPLES) % LOCUS_SAMPLES;
      const b = (a - 1 + LOCUS_SAMPLES) % LOCUS_SAMPLES;
      ctx.strokeStyle = rgba(COBALT, 0.55 * (1 - j / TAIL_SAMPLES));
      ctx.beginPath();
      if (j === 0) {
        // Head segment ends exactly at the live centroid, not at a sample.
        const f = head - h0;
        const n = (a + 1) % LOCUS_SAMPLES;
        ctx.moveTo(
          fit.cx + fit.scale * (buf[2 * a] + f * (buf[2 * n] - buf[2 * a])),
          fit.cy + fit.scale * (buf[2 * a + 1] + f * (buf[2 * n + 1] - buf[2 * a + 1])),
        );
        ctx.lineTo(fit.cx + fit.scale * buf[2 * a], fit.cy + fit.scale * buf[2 * a + 1]);
      } else {
        ctx.moveTo(fit.cx + fit.scale * buf[2 * a], fit.cy + fit.scale * buf[2 * a + 1]);
      }
      ctx.lineTo(fit.cx + fit.scale * buf[2 * b], fit.cy + fit.scale * buf[2 * b + 1]);
      ctx.stroke();
    }
  }
}

function dot(ctx, x, y, r, fillC, strokeC, weight) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fillC) {
    ctx.fillStyle = fillC;
    ctx.fill();
  }
  if (strokeC) {
    ctx.setLineDash([]);
    ctx.strokeStyle = strokeC;
    ctx.lineWidth = weight * PARAMS.stroke;
    ctx.stroke();
  }
}

function drawMarkers(ctx, ox, oy) {
  const { V, outer, inner, fermat } = geo;
  const L = sim.layers;
  const paper = rgba(BG, 1);
  if (L.construction) {
    for (const D of outer.apex) dot(ctx, sx(D), sy(D), 3.2, paper, rgba(INK, 0.8), 1);
  }
  if (L.inner) {
    for (const G of inner.G) dot(ctx, sx(G), sy(G), 3.6, rgba(COBALT, 1), null, 0);
  }
  if (L.fermat) {
    dot(ctx, sx(fermat), sy(fermat), 4.2, paper, rgba(INK, 0.9), 1.2);
    dot(ctx, sx(fermat), sy(fermat), 1.4, rgba(INK, 0.9), null, 0);
  }
  for (const p of V) dot(ctx, sx(p), sy(p), 4.6, rgba(INK, 1), null, 0);
  for (const G of outer.G) dot(ctx, sx(G), sy(G), 7, paper, rgba(COBALT, 1), 2.4);
  // Centre O: registration cross.
  ctx.setLineDash([]);
  ctx.strokeStyle = rgba(INK, 0.85);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(ox - 9, oy);
  ctx.lineTo(ox + 9, oy);
  ctx.moveTo(ox, oy - 9);
  ctx.lineTo(ox, oy + 9);
  ctx.stroke();
  strokeCircle(ctx, ox, oy, 4);
}

// Short arc marking a 60° corner at p between rays p→q and p→r.
function angleMark(ctx, p, q, r, radius, c, alpha, label, labelGap) {
  const x = sx(p);
  const y = sy(p);
  let a0 = Math.atan2(sy(q) - y, sx(q) - x);
  let a1 = Math.atan2(sy(r) - y, sx(r) - x);
  if ((a1 - a0 + TAU) % TAU > Math.PI) [a0, a1] = [a1, a0];
  lineStyle(ctx, c, alpha, 1.1);
  ctx.beginPath();
  ctx.arc(x, y, radius, a0, a0 + ((a1 - a0 + TAU) % TAU));
  ctx.stroke();
  if (!label) return;
  const mid = a0 + ((a1 - a0 + TAU) % TAU) / 2;
  noStroke();
  fill(c.r, c.g, c.b, 255 * alpha);
  // Slide along the bisector to the spot with the most clearance.
  // A fan of 3 radii × 3 angles inside the 60° sector.
  for (let i = 0; i < 9; i++) {
    const r = radius + labelGap * (1 + 0.8 * Math.floor(i / 3));
    const a = mid + 0.3 * ((i % 3) - 1);
    candX[i] = x + r * Math.cos(a);
    candY[i] = y + r * Math.sin(a);
    candPenalty[i] = 0;
  }
  const pos = weightedPosition(9);
  text(label, pos.x, pos.y);
}

// ---- Label placement: score candidates against the visible geometry.
const LABEL_DIRS = 12;
const candX = new Float64Array(2 * LABEL_DIRS);
const candY = new Float64Array(2 * LABEL_DIRS);
const candW = new Float64Array(2 * LABEL_DIRS);
const candPenalty = new Float64Array(2 * LABEL_DIRS); // score handicap per candidate

function segmentDistance(x, y, p, q) {
  const ax = sx(p);
  const ay = sy(p);
  const dx = sx(q) - ax;
  const dy = sy(q) - ay;
  const u = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - ax - u * dx, y - ay - u * dy);
}

// The ABC and outer Napoleon edges dominate; minor strokes and markers count
// at 1.6× their distance, so a label gives way to them only when it has to.
function clearance(x, y) {
  const { V, outer, inner, fermat, centroid } = geo;
  const L = sim.layers;
  let major = Infinity;
  let minor = Math.min(
    Math.hypot(x - sx(centroid), y - sy(centroid)),
    L.fermat ? Math.hypot(x - sx(fermat), y - sy(fermat)) : Infinity,
  );
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    major = Math.min(major, segmentDistance(x, y, V[i], V[j]), segmentDistance(x, y, outer.G[i], outer.G[j]));
    major = Math.min(major, Math.hypot(x - sx(V[i]), y - sy(V[i])), Math.hypot(x - sx(outer.G[i]), y - sy(outer.G[i])));
    if (L.inner) minor = Math.min(minor, segmentDistance(x, y, inner.G[i], inner.G[j]));
    if (L.fermat) minor = Math.min(minor, segmentDistance(x, y, V[i], outer.apex[i]));
  }
  return Math.min(major, 1.6 * minor);
}

function weightedPosition(count, cx, cy) {
  let top = -Infinity;
  for (let i = 0; i < count; i++) {
    candW[i] = Math.min(clearance(candX[i], candY[i]), 30) - candPenalty[i];
    top = Math.max(top, candW[i]);
  }
  let sum = 0;
  let x = 0;
  let y = 0;
  let radius = 0;
  for (let i = 0; i < count; i++) {
    const w = Math.exp((candW[i] - top) / 2.5);
    sum += w;
    x += w * candX[i];
    y += w * candY[i];
    if (cx !== undefined) radius += w * Math.hypot(candX[i] - cx, candY[i] - cy);
  }
  x /= sum;
  y /= sum;
  if (cx === undefined) return { x, y };
  return { angle: Math.atan2(y - cy, x - cx), radius: radius / sum };
}

function labelOffset(p, gap) {
  const x = sx(p);
  const y = sy(p);
  // Two rings: the label moves out to 1.6 × gap only when the near ring is crowded.
  for (let i = 0; i < 2 * LABEL_DIRS; i++) {
    const a = i * TAU / LABEL_DIRS + 0.26;
    const r = i < LABEL_DIRS ? gap : 1.6 * gap;
    candX[i] = x + r * Math.cos(a);
    candY[i] = y + r * Math.sin(a);
    candPenalty[i] = i < LABEL_DIRS ? 0 : 6;
    // Break symmetric ties above O when the Fermat guides are hidden.
    if (!sim.layers.fermat) candPenalty[i] += 2 * Math.sin(a);
  }
  return weightedPosition(2 * LABEL_DIRS, x, y);
}

const labelTracks = { O: [], F: [] };

// Smooth angles instead of Cartesian offsets so labels never cross their markers.
// Wrap the filter around the loop and unwrap angles before averaging.
function smoothTrack(samples) {
  const n = samples.length;
  const reach = 12;
  const track = [];
  let previous = samples[n - reach].angle;
  for (let i = -reach; i <= n + reach; i++) {
    const sample = samples[(i + n) % n];
    const angle = sample.angle + TAU * Math.round((previous - sample.angle) / TAU);
    previous = angle;
    for (let j = Math.max(0, i - reach); j <= Math.min(n, i + reach); j++) {
      const weight = (reach + 1 - Math.abs(i - j)) / ((reach + 1) ** 2);
      const point = track[j] ??= { angle: 0, radius: 0 };
      point.angle += weight * angle;
      point.radius += weight * sample.radius;
    }
  }
  return track;
}

function buildLabelTracks() {
  const origins = [];
  const fermats = [];
  for (let i = 0; i < LOCUS_SAMPLES; i++) {
    Napoleon.at(geo, i / LOCUS_SAMPLES);
    origins.push(labelOffset(geo.centroid, 17));
    if (sim.layers.fermat) fermats.push(labelOffset(geo.fermat, 19));
  }
  labelTracks.O = smoothTrack(origins);
  labelTracks.F = fermats.length ? smoothTrack(fermats) : [];
  updateGeometry();
}

function placeLabel(label, p) {
  const t = (loopProgress % 1) * LOCUS_SAMPLES;
  const i = Math.floor(t);
  const a = labelTracks[label][i];
  const b = labelTracks[label][i + 1];
  const angle = a.angle + (b.angle - a.angle) * (t - i);
  const radius = a.radius + (b.radius - a.radius) * (t - i);
  text(label, sx(p) + radius * Math.cos(angle), sy(p) + radius * Math.sin(angle));
}

// Place a label at distance `gap` from p, along the direction away from O.
function labelAway(label, p, ox, oy, gap) {
  const x = sx(p);
  const y = sy(p);
  const len = Math.hypot(x - ox, y - oy) || 1;
  text(label, x + gap * (x - ox) / len, y + gap * (y - oy) / len);
}

const VERTEX_LABELS = ["A", "B", "C"];
const CENTROID_LABELS = ["G₁", "G₂", "G₃"];

function drawAnnotations(ctx, ox, oy) {
  const { V, outer, fermat } = geo;
  const L = sim.layers;
  textAlign(CENTER, CENTER);

  setType("monospace", NORMAL, 22);
  if (L.construction) {
    angleMark(ctx, outer.apex[0], V[1], V[2], 30, INK, 0.75, "60°", 22);
  }
  setType("monospace", NORMAL, 22);
  angleMark(ctx, outer.G[0], outer.G[1], outer.G[2], 34, COBALT, 1, null, 0);

  setType("Georgia", ITALIC, 26);
  fillColor(INK, 245);
  for (let i = 0; i < 3; i++) labelAway(VERTEX_LABELS[i], V[i], ox, oy, 26);

  setType("monospace", NORMAL, 22);
  fillColor(COBALT, 255);
  for (let i = 0; i < 3; i++) {
    // Sideways from Gᵢ, perpendicular to the mirror axis, clear of the triangle edges.
    const x = sx(outer.G[i]);
    const y = sy(outer.G[i]);
    const len = Math.hypot(x - ox, y - oy) || 1;
    const ux = (x - ox) / len;
    const uy = (y - oy) / len;
    text(CENTROID_LABELS[i], x + 26 * ux - 24 * uy, y + 26 * uy + 24 * ux);
    // G₁ carries the measured 60°, mirrored to the other side of its axis.
    if (i === 0) text("60°", x + 30 * ux + 28 * uy, y + 30 * uy - 28 * ux);
  }
  fillColor(CHARCOAL, 220);
  placeLabel("O", geo.centroid);
  if (L.fermat) placeLabel("F", fermat);
}

// ================================================================
// TYPOGRAPHY — editorial HUD, drawn after the construction
// ================================================================

function setType(font, style, size) {
  textFont(font);
  textStyle(style);
  textSize(size);
}

function fillColor(colorValue, alpha) {
  fill(colorValue.r, colorValue.g, colorValue.b, alpha);
}

function hairline(x0, y0, x1, y1, colorValue, alpha, weight) {
  stroke(colorValue.r, colorValue.g, colorValue.b, alpha);
  strokeWeight(weight);
  line(x0, y0, x1, y1);
}

function fixed(value, digits, width) {
  return value.toFixed(digits).padStart(width, " ");
}

function residualText(value) {
  return value === 0 ? "0" : value.toExponential(0);
}

const TECH_ROWS = [
  ["CONSTRUCTION", "60°"],
  ["CENTROID", "(A + B + C) / 3"],
  ["SYMMETRY", "C₃"],
  ["INVARIANT", "d₁ = d₂ = d₃"],
];

function drawHUD() {
  image(grainPg, 0, 0);
  drawCornerGuides();
  noStroke();

  // Header row + top rule.
  setType("monospace", NORMAL, 22);
  textAlign(LEFT, TOP);
  fillColor(INK, 235);
  text("MATHEMATICAL STUDIES / 006", GRID.left, HUD.headerY);
  textAlign(RIGHT, TOP);
  text("NAPOLEON / 006", GRID.right, HUD.headerY);
  hairline(GRID.left, HUD.ruleTopY, GRID.right, HUD.ruleTopY, INK, 200, 1);

  // Title block, flush left on column 0, subtitle below it.
  noStroke();
  setType("Georgia", BOLD, 72);
  textAlign(LEFT, TOP);
  fillColor(INK, 250);
  text("NAPOLEON'S", GRID.left - 4, HUD.titleY);
  text("THEOREM", GRID.left - 4, HUD.titleY + HUD.titleLead);
  setType("monospace", NORMAL, 26);
  fillColor(INK, 235);
  text("EMERGENT EQUILATERAL SYMMETRY", GRID.left, HUD.subtitleY);

  // Technical column, keys flush left on column 7, values flush right.
  if (sim.layers.notes) {
    setType("monospace", NORMAL, 22);
    TECH_ROWS.forEach(([key, value], i) => {
      const y = HUD.columnY + i * HUD.columnLead;
      textAlign(LEFT, TOP);
      fillColor(INK, 235);
      text(key, gridX(7), y);
      textAlign(RIGHT, TOP);
      fillColor(i === 3 ? COBALT : CHARCOAL, 235);
      text(value, GRID.right, y);
    });
  }

  // Loop track.
  const indicatorX = GRID.left + (GRID.right - GRID.left) * loopProgress;
  hairline(GRID.left, HUD.trackY, GRID.right, HUD.trackY, MUTED, 255, 1);
  hairline(GRID.left, HUD.trackY, indicatorX, HUD.trackY, INK, 230, 2);
  noStroke();
  fillColor(COBALT, 255);
  rect(indicatorX - 1, HUD.trackY - 7, 2, 14);
  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 220);
  textAlign(LEFT, TOP);
  text(`t / ${loopProgress.toFixed(2)}`, GRID.left, HUD.readoutY);
  textAlign(RIGHT, TOP);
  // Canvas y points down, so a positive cross product reads clockwise on screen.
  text(`WINDING / ${geo.winding > 0 ? "CW" : "CCW"} · LOCKED`, GRID.right, HUD.readoutY);

  // Diagonal pair on the stage corners.
  drawRegistrationMark(GRID.right - 14, STAGE.top + 14);
  drawRegistrationMark(GRID.left + 14, STAGE.bottom - 14);

  // Lower band: live measurement (columns 0–6) + legend (columns 7–11).
  hairline(GRID.left, HUD.ruleBottomY, GRID.right, HUD.ruleBottomY, INK, 200, 1);
  noStroke();
  textAlign(LEFT, TOP);
  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 230);
  text("OUTER NAPOLEON ANGLE", GRID.left, HUD.formulaY);
  setType("monospace", BOLD, 64);
  fillColor(COBALT, 255);
  text(`${live.angle.toFixed(3)}°`, GRID.left, HUD.formulaY + 30);
  setType("monospace", NORMAL, 23);
  fillColor(INK, 235);
  const d = geo.outer.d;
  const px = fit.scale;
  text(`d₁ ${fixed(d[0] * px, 1, 5)}  d₂ ${fixed(d[1] * px, 1, 5)}  d₃ ${fixed(d[2] * px, 1, 5)}`, GRID.left, HUD.formulaY + 99);

  if (sim.layers.notes) {
    const x = gridX(7);
    hairline(x, HUD.formulaY + 11, x + 30, HUD.formulaY + 11, INK, 255, 2);
    hairline(x, HUD.formulaY + 63, x + 30, HUD.formulaY + 63, COBALT, 255, 2.4);
    noStroke();
    setType("monospace", NORMAL, 22);
    fillColor(INK, 235);
    text("ORIGINAL ABC:", x + 42, HUD.formulaY);
    text("INNER NAPOLEON:", x + 42, HUD.formulaY + 52);
    fillColor(CHARCOAL, 200);
    const s = geo.sides;
    text(`a${fixed(s[0] * px, 0, 4)} b${fixed(s[1] * px, 0, 4)} c${fixed(s[2] * px, 0, 4)}`, x + 42, HUD.formulaY + 24);
    text(`d' ${(geo.inner.side * px).toFixed(1)}  ε ${residualText(live.residual)}`, x + 42, HUD.formulaY + 76);
  }

  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 200);
  textAlign(LEFT, TOP);
  text("[N⁺] − [N⁻] = [ABC]", GRID.left, HUD.citationY);
  textAlign(RIGHT, TOP);
  text(`${MAX_DURATION} S / ${LOOP_FRAMES} F`, GRID.right, HUD.citationY);
}

function drawRegistrationMark(x, y) {
  noFill();
  stroke(INK.r, INK.g, INK.b, 170);
  strokeWeight(0.8);
  circle(x, y, 14);
  line(x - 13, y, x + 13, y);
  line(x, y - 13, x, y + 13);
}

// ================================================================
// UI — sliders, toggles, playback
// ================================================================

function urlParam(name) {
  return typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get(name)
    : null;
}

const previewParam = urlParam("preview");
const previewProgress = previewParam === null ? NaN : Number(previewParam);

function getElement(id) {
  return document.getElementById(id);
}

function setText(id, value) {
  const element = getElement(id);
  if (element) element.textContent = value;
}

function setDisabled(id, disabled) {
  const element = getElement(id);
  if (element) element.disabled = disabled;
}

function setProgress(percent) {
  const element = getElement("progressFill");
  if (element) element.style.width = `${percent.toFixed(1)}%`;
}

function setLoop(progress) {
  loopProgress = progress;
}

const SLIDERS = {
  speedSlider: ["speed", (v) => `${v.toFixed(2)} ×`],
  constructionSlider: ["construction", (v) => `${(v * 100).toFixed(0)}%`],
  strokeSlider: ["stroke", (v) => `${v.toFixed(2)} ×`],
};

const TOGGLES = {
  showConstruction: "construction",
  showCircles: "circles",
  showRings: "rings",
  showInner: "inner",
  showTraces: "traces",
  showFermat: "fermat",
  showNotes: "notes",
  showMath: "math",
};
const DEFAULT_PARAMS = { ...PARAMS };

function toggleControls() {
  const controls = getElement("controls");
  controls.hidden = !controls.hidden;
  getElement("openControls").hidden = !controls.hidden;
  getElement(controls.hidden ? "openControls" : "closeControls").focus();
}

function bindUI() {
  const onClick = (id, handler) => {
    const element = getElement(id);
    if (element) element.onclick = handler;
  };
  onClick("startBtn", startRecording);
  onClick("stopBtn", stopRecording);
  onClick("openControls", toggleControls);
  onClick("closeControls", toggleControls);
  onClick("pauseBtn", togglePause);
  onClick("resetBtn", resetSimulator);
  for (const [id, [key]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (!element) continue;
    element.oninput = () => {
      PARAMS[key] = Number(element.value);
      syncControls();
    };
  }
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.onchange = () => {
      sim.layers[layer] = element.checked;
      if (layer === "inner" || layer === "fermat") buildLabelTracks();
      syncControls();
    };
  }
}

function togglePause() {
  if (isRecording) return;
  sim.paused = !sim.paused;
  syncControls();
}

function resetSimulator() {
  if (isRecording) return;
  Object.assign(PARAMS, DEFAULT_PARAMS);
  Object.assign(sim, { paused: false, playhead: 0 });
  Object.assign(sim.layers, DEFAULT_LAYERS);
  buildLabelTracks();
  syncControls();
}

const CONTROL_IDS = [...Object.keys(SLIDERS), "pauseBtn", "resetBtn", ...Object.keys(TOGGLES)];

function syncControls() {
  for (const [id, [key, format]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (element) element.value = PARAMS[key];
    setText(id.replace("Slider", "Value"), format(PARAMS[key]));
  }
  setText("pauseBtn", sim.paused ? "Play" : "Pause");
  const math = getElement("math");
  if (math) math.hidden = !sim.layers.math;
  for (const id of CONTROL_IDS) setDisabled(id, isRecording);
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[layer];
  }
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
  const ratio = geo.inner.side / geo.outer.side;
  setText("residualValue", `ε ${residualText(live.residual)} · d′/d ${ratio.toFixed(3)}`);
  setText("costValue", `${sim.frameCost.toFixed(1)} ms CPU · ${frameRate().toFixed(0)} fps`);
}

function updateStaticUI() {
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

function updateLoopTime() {
  if (Number.isFinite(previewProgress) && !isRecording) {
    setLoop(clamp(previewProgress, 0, 1));
  } else if (isRecording) {
    // frame / LOOP_FRAMES: the last recorded frame hands off seamlessly to
    // the first when the Reel loops (no duplicated frame).
    setLoop((recFrameCount % LOOP_FRAMES) / LOOP_FRAMES);
  } else {
    setLoop((sim.playhead % LOOP_FRAMES) / LOOP_FRAMES);
    if (!sim.paused) {
      sim.playhead = (sim.playhead + deltaTime * FPS / 1000 * PARAMS.speed) % LOOP_FRAMES;
    }
  }
}

function draw() {
  // Hold the playhead until the encoder can accept the next exact frame.
  if (isRecording && encoder.encodeQueueSize >= MAX_QUEUED_FRAMES) return;
  const t0 = performance.now();
  updateLoopTime();
  updateGeometry();
  renderFrame();
  drawHUD();
  sim.frameCost = 0.9 * sim.frameCost + 0.1 * (performance.now() - t0);
  updateLiveUI();
  if (isRecording) {
    try {
      captureFrame();
    } catch (error) {
      failRecording(error);
      return;
    }
    recFrameCount++;
    updateRecordingUI();
    if (recFrameCount >= MAX_FRAMES) stopRecording();
  }
}

function keyReleased() {
  if (key === "h" || key === "H") {
    toggleControls();
    return false;
  }
  if (key === "r" || key === "R") {
    if (isRecording) stopRecording();
    else startRecording();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`napoleon_theorem_${getTimestamp()}`, "png");
    return false;
  }
  if (key === "p" || key === "P") {
    togglePause();
    return false;
  }
  return true;
}

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

// ================================================================
// SCREEN FINISH — paper grain and corner guides
// ================================================================

// Dark specks at very low alpha: print grain on off-white paper.
function bakeGrain() {
  grainPg.clear();
  grainPg.noStroke();
  randomSeed(20260904);
  const subtleCount = Math.floor(W * H * 0.0016);
  for (let i = 0; i < subtleCount; i++) {
    const value = random(40, 110);
    grainPg.fill(value, value, value, random(2, 6));
    grainPg.circle(random(W), random(H), random(0.15, 0.85));
  }
  const darkCount = Math.floor(W * H * 0.000035);
  for (let i = 0; i < darkCount; i++) {
    const value = random(10, 60);
    grainPg.fill(value, value, value, random(8, 20));
    grainPg.circle(random(W), random(H), random(0.4, 1.2));
  }
}

function drawCornerGuides() {
  noFill();
  stroke(INK.r, INK.g, INK.b, 110);
  strokeWeight(0.7);
  const margin = 34;
  const length = 24;
  line(margin, margin, margin + length, margin);
  line(margin, margin, margin, margin + length);
  line(W - margin, margin, W - margin - length, margin);
  line(W - margin, margin, W - margin, margin + length);
  line(margin, H - margin, margin + length, H - margin);
  line(margin, H - margin, margin, H - margin - length);
  line(W - margin, H - margin, W - margin - length, H - margin);
  line(W - margin, H - margin, W - margin, H - margin - length);
}

// ================================================================
// CAPTURE — retained mp4-muxer + WebCodecs pipeline
// ================================================================

function updateRecordingUI() {
  setText("duration", (recFrameCount / FPS).toFixed(1));
  setText("frameCount", recFrameCount);
  setProgress(recFrameCount / MAX_FRAMES * 100);
}

function startRecording() {
  if (isRecording || isFinalizing) return;
  if (typeof VideoEncoder === "undefined") {
    alert("WebCodecs not supported.");
    return;
  }
  if (typeof Mp4Muxer === "undefined") {
    alert("mp4-muxer not loaded.");
    return;
  }
  try {
    muxer = new Mp4Muxer.Muxer({
      target: new Mp4Muxer.ArrayBufferTarget(),
      video: { codec: "avc", width: W, height: H },
      fastStart: "in-memory",
      firstTimestampBehavior: "offset",
    });
    const session = new VideoEncoder({
      output: (chunk, metadata) => {
        if (encoder !== session) return;
        try {
          muxer.addVideoChunk(chunk, metadata);
        } catch (error) {
          failRecording(error);
        }
      },
      error: (error) => {
        if (encoder === session) failRecording(error);
      },
    });
    encoder = session;
    encoder.configure({
      codec: "avc1.640028",
      width: W,
      height: H,
      bitrate: 18_000_000,
      framerate: FPS,
    });
  } catch (error) {
    failRecording(error);
    return;
  }
  recFrameCount = 0;
  setLoop(0);
  isRecording = true;
  syncControls();
  setText("duration", "0.0");
  setText("frameCount", "0");
  setDisabled("startBtn", true);
  setDisabled("stopBtn", false);
  setProgress(0);
  setStatus("Recording…", "#fff");
}

function cleanupRecording() {
  const session = encoder;
  encoder = null;
  muxer = null;
  isRecording = false;
  isFinalizing = false;
  if (session && session.state !== "closed") session.close();
  setDisabled("startBtn", false);
  setDisabled("stopBtn", true);
  syncControls();
}

function failRecording(error) {
  console.error(error);
  cleanupRecording();
  setStatus("Error", "#f44");
}

async function stopRecording() {
  if (!encoder || !muxer || isFinalizing) return;
  isRecording = false;
  isFinalizing = true;
  setDisabled("stopBtn", true);
  setStatus("Finalizing…", "#ccc");
  const session = encoder;
  try {
    await session.flush();
    if (encoder !== session) return;
    muxer.finalize();
    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: "video/mp4" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `napoleon_theorem_${getTimestamp()}.mp4`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Saved", "#8f8");
  } catch (error) {
    if (encoder === session) failRecording(error);
    return;
  }
  cleanupRecording();
}

function captureFrame() {
  const timestamp = Math.round(recFrameCount * 1_000_000 / FPS);
  // mp4-muxer rejects chunks without a duration; same frame duration as the series' capture.js.
  const frame = new VideoFrame(canvasEl, { timestamp, duration: Math.round(1_000_000 / FPS) });
  try {
    encoder.encode(frame, { keyFrame: recFrameCount % FPS === 0 });
  } finally {
    frame.close();
  }
}

function setStatus(textValue, colorValue) {
  const status = getElement("status");
  if (!status) return;
  status.textContent = textValue;
  status.style.color = colorValue;
}

function getTimestamp() {
  const date = new Date();
  const year = date.getFullYear().toString();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hour = String(date.getHours()).padStart(2, "0");
  const minute = String(date.getMinutes()).padStart(2, "0");
  const second = String(date.getSeconds()).padStart(2, "0");
  return `${year}${month}${day}_${hour}${minute}${second}`;
}
