"use strict";

// H₄ — GEOMETRY BEYOND DIMENSIONS · the 600-cell {3,3,5}
//   120 unit vectors in R⁴ (circumradius 1), φ = (1 + √5) / 2:
//     8   permutations of (±1, 0, 0, 0)
//     16  (±½, ±½, ±½, ±½)
//     96  ½ (±φ, ±1, ±1/φ, 0) under the 12 EVEN permutations of the coordinates
//   Edges join pairs at distance 1/φ: 720 edges, 12 per vertex; 1200 triangles; 600 tetrahedral cells.
//   Each edge lies on exactly one great decagon (72 in all): consecutive ring vertices satisfy
//   v₊ = φ·v − v₋, because 2 cos 36° = φ. The decagons fall into 6 Hopf fibrations of
//   12 Clifford-parallel rings, each thread through all 120 vertices.
// Motion: a double rotation in the XW and YZ planes (integer turns per loop, unequal so the loop
// never repeats itself at the half-way frame), then perspective from the 4D eye at w = D:
//   p₃ = (x, y, z) · D / (D − w)   — then the ordinary WEBGL camera takes 3D to the screen.

const W = 1080;
const H = 1920;
const FPS = 60;

const MAX_DURATION = 10;
const MAX_FRAMES = FPS * MAX_DURATION;
const LOOP_FRAMES = MAX_FRAMES;
const TAU = Math.PI * 2;

const BG = { r: 3, g: 3, b: 5 };
const INK = { r: 255, g: 255, b: 255 };
const CYAN = { r: 0, g: 229, b: 255 };
const MAGENTA = { r: 255, g: 61, b: 191 };
const ACID = { r: 182, g: 255, b: 61 };

const HUD = {
  safeX: 56,
  stageTextX: 84,
  rightTextX: 140,
  stageY: 374,
  trackY: 418,
  titleY: 210,
  formulaY: 276,
  exponentY: 319,
  subtitleY: 348,
  bottomTextY: 1322,
  citationY: 1404,
  bottomMainAlpha: 235,
  citationAlpha: 190,
  dataY: 456,
  dataRow: 66,
  dataRows: 2,
};

const PARAMS = {
  D: 3,
  edges: true,
  vertices: true,
  decagons: true,
};

const LIMITS = { minD: 2.7, maxD: 3.4 };

// Integer turns per loop. Equal k would make frame 300 = −I · frame 0, a visible half-loop repeat.
const MOTION = {
  kXW: 1,
  kYZ: 2,
  // Fixed pre-tilt (constant over the loop) so no coordinate plane lines up with the projection.
  tilt: [[0, 1, 0.31], [2, 3, 0.47], [0, 2, 0.23], [1, 3, 0.19]],
};

const CAMERA = {
  fov: 0.66,
  near: 0.05,
  far: 600,
  base: { tx: 0, ty: 0.035, az: 0, el: 0.18, d: 9.2, roll: 0 },
  swayEl: 0.05,
  swayAz: 0.06,
};

const STROKE = { edge: 1.25, decagon: 3.2, bundle: 1.5, vertexMin: 3, vertexMax: 10 };

// ================================================================
// GEOMETRY — exact 600-cell, edges, cells, great decagons, Hopf bundles
// ================================================================

const PHI = (1 + Math.sqrt(5)) / 2;
const EDGE_LENGTH = 1 / PHI;
const EDGE_EPS = 1e-4;

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) => permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]));
}

function isEvenPermutation(p) {
  let inversions = 0;
  for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) if (p[i] > p[j]) inversions++;
  return inversions % 2 === 0;
}

function buildVertices() {
  const vertices = [];
  for (let axis = 0; axis < 4; axis++) {
    for (const sign of [1, -1]) {
      const v = [0, 0, 0, 0];
      v[axis] = sign;
      vertices.push(v);
    }
  }
  for (let mask = 0; mask < 16; mask++) vertices.push([0, 1, 2, 3].map((bit) => (mask >> bit) & 1 ? -0.5 : 0.5));
  const base = [PHI / 2, 0.5, 1 / (2 * PHI), 0];
  for (const p of permutations([0, 1, 2, 3]).filter(isEvenPermutation)) {
    // The zero coordinate takes no sign: 12 permutations × 8 signs = 96.
    for (let mask = 0; mask < 8; mask++) {
      const v = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) v[p[i]] = base[i] * (i < 3 && (mask >> i) & 1 ? -1 : 1);
      vertices.push(v);
    }
  }
  return vertices;
}

function dist4(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2], a[3] - b[3]);
}

function buildEdges(vertices) {
  const edges = [];
  const adj = vertices.map(() => []);
  for (let i = 0; i < vertices.length; i++) {
    for (let j = i + 1; j < vertices.length; j++) {
      if (Math.abs(dist4(vertices[i], vertices[j]) - EDGE_LENGTH) < EDGE_EPS) {
        edges.push([i, j]);
        adj[i].push(j);
        adj[j].push(i);
      }
    }
  }
  return { edges, adj };
}

// Cells = 4-cliques of the edge graph (regular tetrahedra).
function countCells(adj) {
  const sets = adj.map((list) => new Set(list));
  let cells = 0;
  for (let i = 0; i < adj.length; i++) {
    for (const j of adj[i]) {
      if (j <= i) continue;
      const common = adj[i].filter((k) => k > j && sets[j].has(k));
      for (const k of common) for (const l of common) if (l > k && sets[k].has(l)) cells++;
    }
  }
  return cells;
}

function edgeKey(a, b) {
  return a < b ? a * 1024 + b : b * 1024 + a;
}

function findVertex(vertices, v) {
  return vertices.findIndex((u) => Math.abs(u[0] - v[0]) + Math.abs(u[1] - v[1]) + Math.abs(u[2] - v[2]) + Math.abs(u[3] - v[3]) < 1e-6);
}

// Walk each unused edge around its great circle: v₊ = φ·v − v₋.
function buildDecagons(vertices, edges) {
  const used = new Set();
  const decagons = [];
  for (const [a0, b0] of edges) {
    if (used.has(edgeKey(a0, b0))) continue;
    const ring = [a0, b0];
    while (ring.length < 11) {
      const a = vertices[ring[ring.length - 2]], b = vertices[ring[ring.length - 1]];
      const next = findVertex(vertices, b.map((x, k) => PHI * x - a[k]));
      if (next < 0) throw new Error("600-cell: decagon walk left the vertex set");
      ring.push(next);
    }
    if (ring[10] !== a0) throw new Error("600-cell: decagon did not close after 10 edges");
    ring.pop();
    for (let i = 0; i < 10; i++) used.add(edgeKey(ring[i], ring[(i + 1) % 10]));
    decagons.push(ring);
  }
  return { decagons, coveredEdges: used.size };
}

// Clifford-parallel rings share the self-dual part of their plane bivector (up to sign).
function selfDualKey(vertices, ring) {
  const a = vertices[ring[0]], b0 = vertices[ring[1]];
  const d = a.reduce((sum, x, k) => sum + x * b0[k], 0);
  let b = b0.map((x, k) => x - d * a[k]);
  const n = Math.hypot(...b);
  b = b.map((x) => x / n);
  const B = (i, j) => a[i] * b[j] - a[j] * b[i];
  let s = [B(0, 1) + B(2, 3), B(0, 2) - B(1, 3), B(0, 3) + B(1, 2)];
  const lead = s.findIndex((x) => Math.abs(x) > 1e-6);
  if (s[lead] < 0) s = s.map((x) => -x);
  return s.map((x) => (Math.round(x * 1e5) / 1e5 + 0).toFixed(5)).join(",");
}

function hopfBundles(vertices, decagons) {
  const classes = new Map();
  decagons.forEach((ring, index) => {
    const key = selfDualKey(vertices, ring);
    if (!classes.has(key)) classes.set(key, []);
    classes.get(key).push(index);
  });
  return [...classes.values()];
}

// Graph distance from a root vertex — drives the edge reveal wavefront.
function bfsLayers(adj, root) {
  const layer = adj.map(() => -1);
  layer[root] = 0;
  const queue = [root];
  while (queue.length) {
    const i = queue.shift();
    for (const j of adj[i]) if (layer[j] < 0) { layer[j] = layer[i] + 1; queue.push(j); }
  }
  return layer;
}

function buildPolytope() {
  const vertices = buildVertices();
  const { edges, adj } = buildEdges(vertices);
  const cells = countCells(adj);
  const { decagons, coveredEdges } = buildDecagons(vertices, edges);
  const bundles = hopfBundles(vertices, decagons);
  const degrees = adj.map((list) => list.length);
  const lengths = edges.map(([i, j]) => dist4(vertices[i], vertices[j]));
  const layers = bfsLayers(adj, 0);
  const report = {
    vertices: vertices.length,
    distinct: new Set(vertices.map((v) => v.map((x) => x.toFixed(6)).join(","))).size,
    maxNormError: Math.max(...vertices.map((v) => Math.abs(Math.hypot(...v) - 1))),
    edges: edges.length,
    minDegree: Math.min(...degrees),
    maxDegree: Math.max(...degrees),
    maxEdgeError: Math.max(...lengths.map((l) => Math.abs(l - EDGE_LENGTH))),
    cells,
    decagons: decagons.length,
    coveredEdges,
    bundles: bundles.length,
    bundleSizes: bundles.map((b) => b.length),
    bundleCover: bundles.map((b) => new Set(b.flatMap((d) => decagons[d])).size),
    diameter: Math.max(...layers),
  };
  const checks = [
    ["120 vertices", report.vertices === 120 && report.distinct === 120],
    ["all on the unit 3-sphere", report.maxNormError < 1e-12],
    ["720 edges", report.edges === 720],
    ["every vertex degree 12", report.minDegree === 12 && report.maxDegree === 12],
    ["600 cells", report.cells === 600],
    ["72 great decagons covering every edge once", report.decagons === 72 && report.coveredEdges === 720],
    ["6 Hopf bundles of 12 rings through all 120 vertices", report.bundles === 6 &&
      report.bundleSizes.every((n) => n === 12) && report.bundleCover.every((n) => n === 120)],
  ];
  for (const [label, ok] of checks) {
    console.log(`[600-cell] ${ok ? "PASS" : "FAIL"} · ${label}`);
    if (!ok) throw new Error(`600-cell assertion failed: ${label} — ${JSON.stringify(report)}`);
  }
  console.log("[600-cell]", JSON.stringify(report));
  const edgeLayer = edges.map(([i, j]) => Math.min(layers[i], layers[j]));
  return { vertices, edges, adj, cells, decagons, bundles, layers, edgeLayer, report };
}

let POLY = null;

// ================================================================
// 4D ROTATION + PROJECTION
// ================================================================

function rotatePlane(v, i, j, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const vi = v[i], vj = v[j];
  v[i] = c * vi - s * vj;
  v[j] = s * vi + c * vj;
}

let tilted = [];

function bakeTilt() {
  tilted = POLY.vertices.map((v) => {
    const q = v.slice();
    for (const [i, j, angle] of MOTION.tilt) rotatePlane(q, i, j, angle);
    return q;
  });
}

// Per-frame buffers: world xyz (display units, +y up) and w ∈ [−1, 1] after rotation.
const proj = { world: [], w: new Float64Array(120), cue: new Float64Array(120) };

function anglesAt(p) {
  return { xw: TAU * MOTION.kXW * p, yz: TAU * MOTION.kYZ * p };
}

function projectPolytope(p, D) {
  const { xw, yz } = anglesAt(p);
  const q = [0, 0, 0, 0];
  for (let i = 0; i < tilted.length; i++) {
    for (let k = 0; k < 4; k++) q[k] = tilted[i][k];
    rotatePlane(q, 0, 3, xw);
    rotatePlane(q, 1, 2, yz);
    const s = D / (D - q[3]);
    proj.world[i] = [q[0] * s, -q[1] * s, q[2] * s];
    proj.w[i] = q[3];
    proj.cue[i] = wCue(q[3]);
  }
}

// Depth cue from the 4th coordinate: 0 at the far pole (w = −1), 1 nearest the 4D eye (w = +1).
// The exponent sets how quickly the far side recedes — higher = a deeper 4D "fog".
function wCue(w) {
  const t = (w + 1) / 2;
  return Math.pow(clamp(t, 0, 1), 1.35);
}

// ================================================================
// TIMELINE — every term equal at p = 0 and p = 1
// ================================================================

const TIMELINE = {
  edgeGrow: [0.16, 0.34],
  edgeFade: [0.9, 0.98],
  edgeGhost: 0.5,
  sign: [0.4, 0.46, 0.6, 0.66],
  decagon: [0.65, 0.7, 0.88, 0.93],
  bundle: [0.78, 0.83, 0.88, 0.93],
  vertexEmph: [0.16, 0.3, 0.9, 0.98],
};

const PHASES = [
  { from: 0, label: "01 · VERTICES" },
  { from: 0.16, label: "02 · EDGES" },
  { from: 0.4, label: "03 · 4D ROTATION" },
  { from: 0.64, label: "04 · DECAGON" },
  { from: 0.93, label: "01 · VERTICES" },
];

const frameState = {
  xw: 0,
  yz: 0,
  grow: 0,
  sign: 0,
  decagon: 0,
  bundle: 0,
  vertexEmph: 1,
  phase: PHASES[0],
  cam: { ...CAMERA.base },
};

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function envelope(p, window) {
  return smoothstep(window[0], window[1], p) * (1 - smoothstep(window[2], window[3], p));
}

function phaseAt(p) {
  let current = PHASES[0];
  for (const phaseItem of PHASES) if (p >= phaseItem.from) current = phaseItem;
  return current;
}

function computeFrameState(p) {
  const fs = frameState;
  const angles = anglesAt(p);
  fs.xw = angles.xw;
  fs.yz = angles.yz;
  // Edges grow out of the root vertex layer by layer, then the whole net fades back to a ghost.
  fs.grow = smoothstep(TIMELINE.edgeGrow[0], TIMELINE.edgeGrow[1], p) * (1 - smoothstep(TIMELINE.edgeFade[0], TIMELINE.edgeFade[1], p));
  fs.sign = envelope(p, TIMELINE.sign);
  fs.decagon = envelope(p, TIMELINE.decagon);
  fs.bundle = envelope(p, TIMELINE.bundle);
  fs.vertexEmph = 1 - envelope(p, TIMELINE.vertexEmph);
  fs.phase = phaseAt(p);
  Object.assign(fs.cam, CAMERA.base);
  fs.cam.el += CAMERA.swayEl * Math.sin(TAU * p);
  fs.cam.az += CAMERA.swayAz * Math.sin(TAU * p);
}

// Wavefront for edge e (graph layer 0..diameter): a smooth 0→1 that sweeps across the layers.
function edgeGrowth(layer, grow) {
  const span = POLY.report.diameter + 1;
  return smoothstep(layer / span, (layer + 1.6) / span, grow * (1 + 1.6 / span));
}

// ================================================================
// CAMERA — look-at basis matching p5's camera() + perspective()
// ================================================================

function cross(p, q) {
  return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
}

function dot(p, q) {
  return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
}

function normalize3(p) {
  const n = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / n, p[1] / n, p[2] / n];
}

function lerp1(a, b, t) {
  return a + (b - a) * t;
}

function cameraBasis(cam) {
  const target = [cam.tx, cam.ty, 0];
  const ce = Math.cos(cam.el);
  const offset = [Math.sin(cam.az) * ce, -Math.sin(cam.el), Math.cos(cam.az) * ce];
  const eye = target.map((value, i) => value + cam.d * offset[i]);
  const fwd = normalize3(target.map((value, i) => value - eye[i]));
  let side = normalize3(cross(fwd, [0, 1, 0]));
  let up = cross(side, fwd);
  const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
  up = up.map((value, i) => value * cr + side[i] * sr);
  side = normalize3(cross(fwd, up));
  up = cross(side, fwd);
  return { eye, target, fwd, side, up, f: 1 / Math.tan(CAMERA.fov / 2) };
}

// World → canvas pixels; returns [x, y, depth].
function projectPoint(basis, world) {
  const q = world.map((value, i) => value - basis.eye[i]);
  const depth = dot(q, basis.fwd);
  const k = (H / 2) * basis.f / depth;
  return [W / 2 + k * dot(q, basis.side), H / 2 + k * dot(q, basis.up), depth];
}

function freeCamera() {
  return !isRecording && !Number.isFinite(previewProgress);
}

// Mouse / touch drag orbits the camera; ignored while recording or previewing a fixed frame.
function currentCamera() {
  const cam = { ...frameState.cam };
  if (freeCamera()) {
    cam.az += sim.dragYaw;
    cam.el = clamp(cam.el + sim.dragTilt, -1.2, 1.2);
  }
  return cam;
}

// ================================================================
// STATE
// ================================================================

let canvasEl;
let grainPg;
let hudPg;
let loopProgress = 0;
let phase = 0;
let muxer = null;
let encoder = null;
let isRecording = false;
let isFinalizing = false;
let recFrameCount = 0;

const sim = {
  paused: false,
  playhead: 0,
  dragYaw: 0,
  dragTilt: 0,
  layers: { math: true },
  frameCost: 0,
};

function setup() {
  createCanvas(W, H, WEBGL);
  setAttributes("antialias", true);
  canvasEl = drawingContext.canvas;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  hudPg = createGraphics(W, H);
  for (const graphics of [grainPg, hudPg]) graphics.pixelDensity(1);
  POLY = buildPolytope();
  bakeTilt();
  bakeGrain();
  TITLE.size = fitTitleSize(hudPg);
  applyUrlParams();
  bindUI();
  updateStaticUI();
  syncControls();
  if (auditParam !== null) window.h4Audit = runAudit();
  window.h4 = {
    PARAMS, MOTION, POLY, frameState, computeFrameState, projectPolytope, proj, cameraBasis, projectPoint,
    setLoop, renderAt, runAudit,
  };
}

// ================================================================
// RENDERING
// ================================================================

function mixColor(a, b, t) {
  return [lerp1(a.r, b.r, t), lerp1(a.g, b.g, t), lerp1(a.b, b.b, t)];
}

// Edge colour at one endpoint: CYAN far → INK near; in phase 03 the far hemisphere (w < 0) tints MAGENTA.
function edgeColor(i, alphaScale) {
  const cue = proj.cue[i];
  let rgb = mixColor(CYAN, INK, cue * cue);
  const far = farTint(i);
  if (far > 0) rgb = rgb.map((value, k) => lerp1(value, [MAGENTA.r, MAGENTA.g, MAGENTA.b][k], far));
  return [...rgb, 255 * alphaScale * (0.18 + 0.42 * far + 0.72 * cue)];
}

// Phase-03 magenta weight: saturates just past w = 0 so the far hemisphere reads as clean MAGENTA,
// not a dim cyan–magenta mud.
function farTint(i) {
  return smoothstep(0, 0.35, -proj.w[i]) * frameState.sign;
}

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  computeFrameState(loopProgress);
  projectPolytope(loopProgress, PARAMS.D);
  const basis = cameraBasis(currentCamera());
  perspective(CAMERA.fov, W / H, CAMERA.near, CAMERA.far);
  linePerspective(false);
  camera(...basis.eye, ...basis.target, ...basis.up);
  // Translucent strokes: no depth writes, so overlapping lines never punch holes in each other.
  drawingContext.depthMask(false);
  noFill();
  if (PARAMS.edges) drawEdges();
  if (PARAMS.decagons) drawDecagons();
  if (PARAMS.vertices) drawVertices(basis);
  drawingContext.depthMask(true);
}

// One beginShape(LINES) pass. Each edge brightens from ghost to full as the wavefront from the root
// vertex reaches its graph layer, and dims back in reverse order at the end of the loop.
function drawEdges() {
  const fs = frameState;
  const { edges, edgeLayer } = POLY;
  const world = proj.world;
  strokeWeight(STROKE.edge);
  beginShape(LINES);
  for (let e = 0; e < edges.length; e++) {
    const [i, j] = edges[e];
    // The net steps back while the decagons are lit, so the ACID rings read against it.
    const alpha = lerp1(TIMELINE.edgeGhost, 1, edgeGrowth(edgeLayer[e], fs.grow)) * (1 - 0.6 * fs.decagon);
    stroke(...edgeColor(i, alpha));
    vertex(...world[i]);
    stroke(...edgeColor(j, alpha));
    vertex(...world[j]);
  }
  endShape();
}

// Accent: one great decagon in ACID, then its 11 Clifford-parallel companions (one Hopf fibration).
const ACCENT = { bundle: 0, ring: 0 };

function decagonPass(rings, weight, alphaScale, rgb) {
  const world = proj.world;
  strokeWeight(weight);
  beginShape(LINES);
  for (const ring of rings) {
    for (let k = 0; k < 10; k++) {
      const i = ring[k], j = ring[(k + 1) % 10];
      stroke(...rgb, 255 * alphaScale * (0.6 + 0.4 * proj.cue[i]));
      vertex(...world[i]);
      stroke(...rgb, 255 * alphaScale * (0.6 + 0.4 * proj.cue[j]));
      vertex(...world[j]);
    }
  }
  endShape();
}

function accentRings() {
  const indices = POLY.bundles[ACCENT.bundle];
  const hero = POLY.decagons[indices[ACCENT.ring]];
  const rest = indices.filter((_, k) => k !== ACCENT.ring).map((d) => POLY.decagons[d]);
  return { hero, rest };
}

function drawDecagons() {
  const fs = frameState;
  if (fs.decagon <= 0.002) return;
  const { hero, rest } = accentRings();
  // Companions lean toward CYAN and run thinner, so the hero ring stays the one pure-ACID focus.
  if (fs.bundle > 0.002) decagonPass(rest, STROKE.bundle, 0.75 * fs.bundle, mixColor(ACID, CYAN, 0.45));
  decagonPass([hero], STROKE.decagon, fs.decagon, [ACID.r, ACID.g, ACID.b]);
}

// Vertices far → near (painter's order); size and alpha from the w cue.
function drawVertices(basis) {
  const fs = frameState;
  const order = proj.world.map((world, i) => [i, dot(world.map((value, k) => value - basis.eye[k]), basis.fwd)]);
  order.sort((p, q) => q[1] - p[1]);
  const heroSet = fs.decagon > 0.002 ? new Set(accentRings().hero) : null;
  const emph = 1 + 0.3 * fs.vertexEmph;
  for (const [i] of order) {
    const cue = proj.cue[i];
    const onHero = heroSet && heroSet.has(i) ? fs.decagon : 0;
    const far = farTint(i);
    const rgb = mixColor(INK, ACID, onHero).map((value, k) => lerp1(value, [MAGENTA.r, MAGENTA.g, MAGENTA.b][k], far));
    strokeWeight(lerp1(STROKE.vertexMin, STROKE.vertexMax, cue) * emph * (1 + 0.25 * onHero));
    stroke(...rgb, 255 * (0.35 + 0.3 * far + 0.65 * cue));
    point(...proj.world[i]);
  }
}

// ================================================================
// HUD
// ================================================================

const TITLE = { main: "H", sub: "4", rest: " GEOMETRY BEYOND DIMENSIONS", max: 72, subScale: 0.6, subDrop: 0.16, size: 72 };

function titleParts(graphics, size) {
  graphics.textFont("Georgia");
  graphics.textStyle(BOLD);
  graphics.textSize(size);
  const main = graphics.textWidth(TITLE.main), rest = graphics.textWidth(TITLE.rest);
  graphics.textSize(size * TITLE.subScale);
  const sub = graphics.textWidth(TITLE.sub);
  return { main, sub, rest, total: main + sub + rest };
}

function fitTitleSize(graphics) {
  const width = titleParts(graphics, TITLE.max).total;
  return Math.min(TITLE.max, Math.floor(TITLE.max * (W - 2 * HUD.safeX) / width));
}

// "H" + baseline-dropped "4" + the rest, centred as one line — drawn by hand so the subscript's size
// and drop never depend on whichever Georgia build (or fallback font) supplies U+2084.
function drawTitle(graphics) {
  const size = TITLE.size;
  const parts = titleParts(graphics, size);
  const baseline = HUD.titleY + size * 0.35;
  let x = W / 2 - parts.total / 2;
  graphics.textAlign(LEFT, BASELINE);
  graphics.textSize(size);
  graphics.text(TITLE.main, x, baseline);
  x += parts.main;
  graphics.textSize(size * TITLE.subScale);
  graphics.text(TITLE.sub, x, baseline + size * TITLE.subDrop);
  x += parts.sub;
  graphics.textSize(size);
  graphics.text(TITLE.rest, x, baseline);
}

const HUD_TEXT = {
  subtitle: "600-Cell Projection",
  formula: "H₄ SYMMETRY · ORDER 14400",
  condition: () => `${POLY.vertices.length} VERTICES / ${POLY.edges.length} EDGES / ${POLY.cells} CELLS`,
  mode: "4D → 3D PROJECTION",
  citation: "p₃ = (x, y, z) · D / (D − w)  ·  ½(±φ, ±1, ±1/φ, 0) EVEN PERMS",
};

const OVERLAY = {
  hook: true,
  captions: [
    { window: null, first: "120 POINTS ON THE UNIT 3-SPHERE", second: "THE VERTICES OF THE 600-CELL" },
    { window: [0.17, 0.2, 0.36, 0.39], first: "JOIN EVERY PAIR 1/φ APART", second: () => `${POLY.edges.length} EDGES · ${POLY.report.maxDegree} AT EVERY VERTEX` },
    { window: [0.41, 0.44, 0.6, 0.63], first: "ROTATE IN XW AND YZ AT ONCE", second: "CELLS TURN INSIDE OUT THROUGH w" },
    { window: [0.65, 0.68, 0.76, 0.79], first: "A GREAT DECAGON: 10 EDGES, ONE CIRCLE", second: () => `${POLY.decagons.length} RINGS · EVERY EDGE ON EXACTLY ONE` },
    { window: [0.79, 0.82, 0.9, 0.93], first: "12 CLIFFORD-PARALLEL DECAGONS", second: "THREAD ALL 120 VERTICES · A HOPF FIBRATION" },
  ],
};

function captionText(value) {
  return typeof value === "function" ? value() : value;
}

function formatAngle(radians) {
  const degrees = ((radians * 180 / Math.PI) % 360 + 360) % 360;
  return `${degrees.toFixed(1).padStart(5, "0")}°`;
}

function dataRows(fs) {
  return {
    left: [
      ["XW ROTATION", `θ = ${formatAngle(fs.xw)}`],
      ["YZ ROTATION", `θ = ${formatAngle(fs.yz)}`],
    ],
    right: [
      ["4D EYE", `D = ${PARAMS.D.toFixed(2)}`],
      ["EDGE LENGTH", `1/φ = ${EDGE_LENGTH.toFixed(6)}`],
    ],
  };
}

function drawDataColumns(graphics) {
  const rows = dataRows(frameState);
  graphics.textFont("monospace");
  graphics.textStyle(NORMAL);
  const column = (list, x, align) => {
    graphics.textAlign(align, TOP);
    list.forEach(([label, value], i) => {
      const y = HUD.dataY + i * HUD.dataRow;
      graphics.textSize(22);
      graphics.fill(INK.r, INK.g, INK.b, 150);
      graphics.text(label, x, y);
      graphics.textSize(26);
      if (label === "EDGE LENGTH") graphics.fill(ACID.r, ACID.g, ACID.b, 240);
      else graphics.fill(INK.r, INK.g, INK.b, 235);
      graphics.text(value, x, y + 26);
    });
  };
  column(rows.left, HUD.stageTextX, LEFT);
  column(rows.right, W - HUD.stageTextX, RIGHT);
}

function drawScreenFinish() {
  const graphics = hudPg;
  const fs = frameState;
  graphics.clear();
  graphics.image(grainPg, 0, 0);
  drawCornerGuides(graphics);
  graphics.noStroke();
  graphics.fill(INK.r, INK.g, INK.b, 245);
  drawTitle(graphics);
  graphics.textAlign(CENTER, CENTER);
  graphics.textFont("monospace");
  graphics.textStyle(NORMAL);
  graphics.textSize(34);
  graphics.fill(INK.r, INK.g, INK.b, 228);
  graphics.text(HUD_TEXT.subtitle, W / 2, HUD.formulaY);
  graphics.textSize(23);
  graphics.fill(CYAN.r, CYAN.g, CYAN.b, 220);
  graphics.text(HUD_TEXT.formula, W / 2, HUD.exponentY);
  graphics.textSize(26);
  graphics.fill(INK.r, INK.g, INK.b, 215);
  graphics.text(captionText(HUD_TEXT.condition), W / 2, HUD.subtitleY);

  graphics.textAlign(LEFT, TOP);
  graphics.fill(INK.r, INK.g, INK.b, 235);
  graphics.text(fs.phase.label, HUD.stageTextX, HUD.stageY);
  graphics.fill(ACID.r, ACID.g, ACID.b, 240);
  graphics.textAlign(RIGHT, TOP);
  graphics.textSize(22);
  graphics.text(HUD_TEXT.mode, W - HUD.rightTextX, HUD.stageY + 3);
  const progress = clamp(Math.round(loopProgress * LOOP_FRAMES) / (LOOP_FRAMES - 1), 0, 1);
  const indicatorX = HUD.safeX + (W - 2 * HUD.safeX) * progress;
  graphics.stroke(INK.r, INK.g, INK.b, 80);
  graphics.strokeWeight(1);
  graphics.line(HUD.safeX, HUD.trackY, W - HUD.safeX, HUD.trackY);
  graphics.stroke(INK.r, INK.g, INK.b, 184);
  graphics.strokeWeight(2.2);
  graphics.line(HUD.safeX, HUD.trackY, indicatorX, HUD.trackY);
  graphics.noStroke();
  graphics.fill(INK.r, INK.g, INK.b, 235);
  graphics.circle(indicatorX, HUD.trackY, 8);

  if (sim.layers.math) drawDataColumns(graphics);

  graphics.noStroke();
  graphics.textFont("monospace");
  graphics.textStyle(NORMAL);
  graphics.textAlign(CENTER, CENTER);
  graphics.textSize(28);
  if (OVERLAY.hook) {
    const p = loopProgress;
    for (const caption of OVERLAY.captions) {
      const weight = caption.window
        ? envelope(p, caption.window)
        : 1 - smoothstep(0.04, 0.07, p) + smoothstep(0.95, 0.99, p);
      if (weight <= 0.01) continue;
      graphics.fill(INK.r, INK.g, INK.b, HUD.bottomMainAlpha * weight);
      graphics.text(captionText(caption.first), W / 2, HUD.bottomTextY);
      graphics.text(captionText(caption.second), W / 2, HUD.bottomTextY + 38);
    }
  }
  graphics.textSize(22);
  graphics.fill(INK.r, INK.g, INK.b, HUD.citationAlpha);
  graphics.text(HUD_TEXT.citation, W / 2, HUD.citationY);
  compositeHUD(graphics);
}

// ================================================================
// AUDIT — ?audit=1: geometry, typography fit, framing over the loop, state seam
// (report stored on window.h4Audit).
// ================================================================

function auditTypography() {
  const graphics = hudPg;
  const rows = [
    ["monospace", NORMAL, 34, HUD_TEXT.subtitle],
    ["monospace", NORMAL, 23, HUD_TEXT.formula],
    ["monospace", NORMAL, 26, captionText(HUD_TEXT.condition)],
    ["monospace", NORMAL, 22, HUD_TEXT.citation],
    ...OVERLAY.captions.flatMap((c) => [captionText(c.first), captionText(c.second)]).map((text) => ["monospace", NORMAL, 28, text]),
  ];
  let widest = 0;
  for (const [font, style, size, text] of rows) {
    graphics.textFont(font);
    graphics.textStyle(style);
    graphics.textSize(size);
    widest = Math.max(widest, graphics.textWidth(text));
  }
  const title = titleParts(graphics, TITLE.size).total;
  graphics.textFont("monospace");
  graphics.textStyle(NORMAL);
  graphics.textSize(26);
  const left = HUD.stageTextX + Math.max(...PHASES.map((ph) => graphics.textWidth(ph.label)));
  graphics.textSize(22);
  const right = W - HUD.rightTextX - graphics.textWidth(HUD_TEXT.mode);
  return {
    titleSize: TITLE.size,
    titleWidth: Math.round(title),
    widestLine: Math.round(Math.max(widest, title)),
    available: W - 2 * HUD.safeX,
    stageGap: Math.round(right - left),
  };
}

// Projected bbox of all 120 vertices (plus the largest point radius) over every frame, through the real camera.
function auditFraming(D) {
  const framing = { D, top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity };
  const pad = STROKE.vertexMax * 1.3 * 1.25 / 2;
  for (let frame = 0; frame < LOOP_FRAMES; frame++) {
    computeFrameState(frame / LOOP_FRAMES);
    projectPolytope(frame / LOOP_FRAMES, D);
    const basis = cameraBasis(frameState.cam);
    for (const world of proj.world) {
      const p = projectPoint(basis, world);
      framing.top = Math.min(framing.top, Math.round(p[1] - pad));
      framing.bottom = Math.max(framing.bottom, Math.round(p[1] + pad));
      framing.left = Math.min(framing.left, Math.round(p[0] - pad));
      framing.right = Math.max(framing.right, Math.round(p[0] + pad));
    }
  }
  const dataBottom = HUD.dataY + (HUD.dataRows - 1) * HUD.dataRow + 26 + 30;
  framing.clearsData = framing.top > dataBottom + 8;
  framing.clearsCaptions = framing.bottom < HUD.bottomTextY - 24;
  framing.clearsSides = framing.left > HUD.safeX && framing.right < W - HUD.safeX;
  return framing;
}

function runAudit() {
  const t0 = performance.now();
  const typography = auditTypography();
  const framing = [LIMITS.minD, PARAMS.D, LIMITS.maxD].map(auditFraming);
  // State seam: every animated quantity at p = 0 vs p = 1, against the largest per-frame step.
  const snapshot = (p) => {
    computeFrameState(p);
    projectPolytope(p, PARAMS.D);
    const fs = frameState;
    return [Math.cos(fs.xw), Math.sin(fs.xw), Math.cos(fs.yz), Math.sin(fs.yz), fs.grow, fs.sign,
      fs.decagon, fs.bundle, fs.vertexEmph, ...Object.values(fs.cam), ...proj.world.flat()];
  };
  const step = (p, q) => Math.max(...p.map((value, i) => Math.abs(value - q[i])));
  let previous = snapshot(0), maxInteriorStep = 0;
  for (let frame = 1; frame < LOOP_FRAMES; frame++) {
    const current = snapshot(frame / LOOP_FRAMES);
    maxInteriorStep = Math.max(maxInteriorStep, step(current, previous));
    previous = current;
  }
  const seamStep = step(snapshot(1), previous);
  const seamExact = step(snapshot(1), snapshot(0));
  const report = {
    geometry: POLY.report,
    typography,
    framing,
    loop: { frames: LOOP_FRAMES, seconds: LOOP_FRAMES / FPS, seamExact, seamStep, maxInteriorStep, phaseAt0: phaseAt(0).label, phaseAt1: phaseAt(0.99999).label },
  };
  report.ok = framing.every((f) => f.clearsData && f.clearsCaptions && f.clearsSides) &&
    typography.widestLine <= typography.available && typography.stageGap > 20 &&
    seamExact < 1e-9 && seamStep <= maxInteriorStep * 1.01 && report.loop.phaseAt0 === report.loop.phaseAt1;
  report.auditMs = performance.now() - t0;
  computeFrameState(loopProgress);
  console.log("[h4 audit]", JSON.stringify(report, null, 2));
  return report;
}

// Render one deterministic frame at loop progress p (used by verification).
function renderAt(p) {
  setLoop(p);
  renderFrame();
  drawScreenFinish();
}

// ================================================================
// UI + LOOP CLOCK
// ================================================================

function urlParam(name) {
  return typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get(name)
    : null;
}

const previewParam = urlParam("preview");
const previewProgress = previewParam === null ? NaN : Number(previewParam);
const auditParam = urlParam("audit");

// ?D=2.8 · edges=0 · vertices=0 · decagons=0 · hook=0
function applyUrlParams() {
  const value = Number(urlParam("D"));
  if (urlParam("D") !== null && Number.isFinite(value)) PARAMS.D = value;
  for (const key of ["edges", "vertices", "decagons"]) if (urlParam(key) === "0") PARAMS[key] = false;
  if (urlParam("hook") === "0") OVERLAY.hook = false;
  sanitizeParams();
  computeFrameState(0);
}

function sanitizeParams() {
  PARAMS.D = clamp(PARAMS.D, LIMITS.minD, LIMITS.maxD);
}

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
  phase = loopProgress * TAU;
}

const SLIDERS = {
  dSlider: ["D", (v) => v.toFixed(2)],
};

const TOGGLES = {
  showEdges: "edges",
  showVertices: "vertices",
  showDecagons: "decagons",
};

function bindUI() {
  const startButton = getElement("startBtn");
  const stopButton = getElement("stopBtn");
  if (startButton) startButton.onclick = startRecording;
  if (stopButton) stopButton.onclick = stopRecording;
  for (const [id, [key]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (!element) continue;
    element.oninput = () => {
      PARAMS[key] = Number(element.value);
      sanitizeParams();
      syncControls();
    };
  }
  const onClick = (id, handler) => {
    const element = getElement(id);
    if (element) element.onclick = handler;
  };
  onClick("pauseBtn", togglePause);
  onClick("cameraBtn", resetCamera);
  onClick("resetBtn", resetSimulator);
  for (const [id, key] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.onchange = () => {
      PARAMS[key] = element.checked;
      syncControls();
    };
  }
  const hook = getElement("showHook");
  if (hook) hook.onchange = () => { OVERLAY.hook = hook.checked; };
  const math = getElement("showMath");
  if (math) math.onchange = () => {
    sim.layers.math = math.checked;
    syncControls();
  };
}

const DEFAULT_PARAMS = { ...PARAMS };

function togglePause() {
  if (isRecording) return;
  sim.paused = !sim.paused;
  syncControls();
}

function resetCamera() {
  if (isRecording) return;
  sim.dragYaw = 0;
  sim.dragTilt = 0;
}

function resetSimulator() {
  if (isRecording) return;
  Object.assign(PARAMS, DEFAULT_PARAMS);
  Object.assign(sim, { paused: false, playhead: 0, dragYaw: 0, dragTilt: 0 });
  sim.layers.math = true;
  OVERLAY.hook = true;
  computeFrameState(0);
  syncControls();
}

const CONTROL_IDS = [
  ...Object.keys(SLIDERS),
  ...Object.keys(TOGGLES),
  "pauseBtn", "cameraBtn", "resetBtn", "showHook", "showMath",
];

function syncControls() {
  for (const [id, [key, format]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (element) element.value = PARAMS[key];
    setText(id.replace("Slider", "Value"), format(PARAMS[key]));
  }
  for (const [id, key] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = PARAMS[key];
  }
  const hook = getElement("showHook");
  if (hook) hook.checked = OVERLAY.hook;
  const mathToggle = getElement("showMath");
  if (mathToggle) mathToggle.checked = sim.layers.math;
  setText("pauseBtn", sim.paused ? "Play" : "Pause");
  const math = getElement("math");
  if (math) math.hidden = !sim.layers.math;
  for (const id of CONTROL_IDS) setDisabled(id, isRecording);
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
  const fs = frameState;
  const r = POLY.report;
  setText("geoValue", `${r.vertices} vertices · ${r.edges} edges · ${r.cells} cells · degree ${r.maxDegree}`);
  setText("decValue", `${r.decagons} decagons · ${r.bundles} Hopf bundles × ${r.bundleSizes[0]}`);
  setText("angleValue", `XW ${formatAngle(fs.xw)} · YZ ${formatAngle(fs.yz)} · ${fs.phase.label}`);
  setText("costValue", sim.frameCost.toFixed(1));
}

function updateStaticUI() {
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

function updateLoopTime() {
  if (Number.isFinite(previewProgress) && !isRecording) {
    setLoop(clamp(previewProgress, 0, 0.999999));
  } else if (isRecording) {
    // frame / LOOP_FRAMES: the last recorded frame hands off seamlessly to the first (no duplicate).
    setLoop((recFrameCount % LOOP_FRAMES) / LOOP_FRAMES);
  } else {
    setLoop((sim.playhead % LOOP_FRAMES) / LOOP_FRAMES);
    if (!sim.paused) sim.playhead++;
  }
}

function draw() {
  const t0 = performance.now();
  updateLoopTime();
  renderFrame();
  drawScreenFinish();
  sim.frameCost = 0.9 * sim.frameCost + 0.1 * (performance.now() - t0);
  updateLiveUI();
  if (isRecording) {
    captureFrame();
    recFrameCount++;
    updateRecordingUI();
    if (recFrameCount >= MAX_FRAMES) stopRecording();
  }
}

// Debug orbit — ignored while recording or previewing a fixed frame. Touch drags arrive here too
// (p5 forwards touchmove to mouseDragged); they carry no movementX, so fall back to the delta.
function mouseDragged(event) {
  if (isRecording || !event || event.target !== canvasEl) return true;
  const touch = typeof TouchEvent !== "undefined" && event instanceof TouchEvent;
  const dx = touch || !Number.isFinite(movedX) ? mouseX - pmouseX : movedX;
  const dy = touch || !Number.isFinite(movedY) ? mouseY - pmouseY : movedY;
  sim.dragYaw += dx * 0.005;
  sim.dragTilt = clamp(sim.dragTilt + dy * 0.004, -0.9, 0.9);
  return false;
}

function keyReleased() {
  if (key === "h" || key === "H") {
    const controls = getElement("controls");
    if (controls) controls.hidden = !controls.hidden;
    return false;
  }
  if (key === "r" || key === "R") {
    if (isRecording) stopRecording();
    else startRecording();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`h4_600cell_${getTimestamp()}`, "png");
    return false;
  }
  if (key === "p" || key === "P") {
    togglePause();
    return false;
  }
  if (key === "c" || key === "C") {
    resetCamera();
    return false;
  }
  return true;
}

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

// ================================================================
// SCREEN FINISH — retained grain, corner guides and HUD composite
// ================================================================

function bakeGrain() {
  grainPg.clear();
  grainPg.noStroke();
  randomSeed(20260904);
  const subtleCount = Math.floor(W * H * 0.0016);
  for (let i = 0; i < subtleCount; i++) {
    const value = random(110, 200);
    grainPg.fill(value, value, value, random(2, 7));
    grainPg.circle(random(W), random(H), random(0.15, 0.85));
  }
  const brightCount = Math.floor(W * H * 0.000035);
  for (let i = 0; i < brightCount; i++) {
    const value = random(210, 255);
    grainPg.fill(value, value, value, random(12, 34));
    grainPg.circle(random(W), random(H), random(0.4, 1.2));
  }
}

function drawCornerGuides(graphics) {
  graphics.noFill();
  graphics.stroke(255, 255, 255, 80);
  graphics.strokeWeight(0.7);
  const margin = 34;
  const length = 24;
  graphics.line(margin, margin, margin + length, margin);
  graphics.line(margin, margin, margin, margin + length);
  graphics.line(W - margin, margin, W - margin - length, margin);
  graphics.line(W - margin, margin, W - margin, margin + length);
  graphics.line(margin, H - margin, margin + length, H - margin);
  graphics.line(margin, H - margin, margin, H - margin - length);
  graphics.line(W - margin, H - margin, W - margin - length, H - margin);
  graphics.line(W - margin, H - margin, W - margin, H - margin - length);
}

function compositeHUD(graphics) {
  push();
  drawingContext.disable(drawingContext.DEPTH_TEST);
  resetMatrix();
  camera(0, 0, 1, 0, 0, 0, 0, 1, 0);
  ortho(-W / 2, W / 2, -H / 2, H / 2, -10, 10);
  noLights();
  blendMode(BLEND);
  image(graphics, -W / 2, -H / 2, W, H);
  drawingContext.enable(drawingContext.DEPTH_TEST);
  pop();
}

// ================================================================
// RECORDING — retained mp4-muxer + WebCodecs pipeline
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
  muxer = new Mp4Muxer.Muxer({
    target: new Mp4Muxer.ArrayBufferTarget(),
    video: { codec: "avc", width: W, height: H },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset",
  });
  encoder = new VideoEncoder({
    output: (chunk, metadata) => muxer.addVideoChunk(chunk, metadata),
    error: (error) => {
      console.error(error);
      isRecording = false;
      isFinalizing = false;
      setStatus("Error", "#f44");
    },
  });
  encoder.configure({
    codec: "avc1.640028",
    width: W,
    height: H,
    bitrate: 18_000_000,
    framerate: FPS,
  });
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

async function stopRecording() {
  if (!encoder || !muxer || isFinalizing) return;
  isRecording = false;
  isFinalizing = true;
  setDisabled("stopBtn", true);
  setStatus("Finalizing…", "#ccc");
  try {
    await encoder.flush();
    muxer.finalize();
    const buffer = muxer.target.buffer;
    const blob = new Blob([buffer], { type: "video/mp4" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `h4_600cell_${getTimestamp()}.mp4`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Saved", "#8f8");
  } catch (error) {
    console.error(error);
    setStatus("Error", "#f44");
  } finally {
    if (encoder && encoder.state !== "closed") encoder.close();
    encoder = null;
    muxer = null;
    isFinalizing = false;
    setDisabled("startBtn", false);
    setDisabled("stopBtn", true);
    syncControls();
  }
}

function captureFrame() {
  if (!encoder || encoder.state !== "configured") return;
  const timestamp = Math.round(recFrameCount * 1_000_000 / FPS);
  // mp4-muxer rejects chunks without a duration (an empty MP4 otherwise).
  const frame = new VideoFrame(canvasEl, { timestamp, duration: Math.round(1_000_000 / FPS) });
  encoder.encode(frame, { keyFrame: recFrameCount % FPS === 0 });
  frame.close();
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
