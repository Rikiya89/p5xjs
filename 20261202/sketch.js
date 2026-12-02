"use strict";

// KUMMER — 16 SINGULARITIES · the Kummer quartic surface with tetrahedral symmetry
//   F(x, y, z) = (x² + y² + z² − μ²)² − λ · p q r s = 0,      λ = (3μ² − 1) / (3 − μ²)
//   p = 1 − z − √2 x,  q = 1 − z + √2 x,  r = 1 + z + √2 y,  s = 1 + z − √2 y
// p, q, r, s = 0 are the faces of a REGULAR tetrahedron (unit normals meet at −1/3, all at distance 1/√3), with
// vertices (±√2, 0, −1), (0, ±√2, 1), so F is invariant under the full tetrahedral group Td (order 24).
// For 1 < μ² < 3 all 16 nodes (ordinary double points, ∇F = 0) are real, in closed form (verified in Node):
//   12 EDGE nodes — each of the 6 tetrahedron edge lines meets the sphere |x| = μ twice: m ± √(μ² − 1)·û,
//                  m the edge midpoint (|m| = 1), û the unit edge direction;
//   4  AXIS nodes — on the 3-fold axes, ((μ² − 1) / 2)·vᵢ for the four vertices vᵢ.
// On a face plane F = S² (S = |x|² − μ²): each face is a TROPE, touching the surface along the circle
// plane ∩ {|x| = μ}, which passes through 6 nodes. The four trope circles are drawn as construction lines.
// The real surface is unbounded (six horns along the 2-fold axes), so the solid {F < 0} is clipped by a ball
// |x| ≤ R; where a horn meets the ball the shader draws a cap.
// Rendering: one proxy ball mesh; the fragment shader restricts each eye ray to the ball, expands F along it as a
// quartic in the ray parameter (5 coefficients), scans for the first sign change with Horner steps and refines by
// bisection on F itself, then writes gl_FragDepth so the p5 line overlays depth-test against the exact surface.
// Loop: μ(t) breathes sinusoidally, the spin is 2π/n about an n-fold axis of Td, so frame 600 is frame 0 carried
// onto itself; node pulses depend only on node class and height along the spin axis (spin-invariant).

const W = 1080;
const H = 1920;
const FPS = 60;

// Loop length: 10 s (series default); ?sec=8 gives a shorter Reel loop. Every motion term completes whole cycles per
// loop, so any whole number of seconds closes seamlessly.
const MAX_DURATION = loopSeconds();
const MAX_FRAMES = FPS * MAX_DURATION;
const LOOP_FRAMES = MAX_FRAMES;
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const SQRT2 = Math.SQRT2;
const SQRT3 = Math.sqrt(3);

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

// Reference layout (20261124). The second title line, 16 SINGULARITIES, runs past column 7, so the technical
// column sits beside the first line (two rows, clear of line 2) instead of beside the second.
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

// Vertical μ ruler in the left column: μ ∈ [MU.min, MU.max] mapped to [rulerBottom, rulerTop].
const RULER = {
  x: 112,
  top: 640,
  bottom: 1120,
  tick: 8,
};

// ================================================================
// MATH — Kummer quartic, its gradient and the 16 nodes in closed form
// ================================================================

// Breathing range: μ → 1 collapses the nodes (λ = 1 is degenerate), μ → √3 sends λ → ∞ (the surface
// becomes the four planes). Inside [1.12, 1.58] all 16 nodes are real and well separated.
const MU = { min: 1.12, max: 1.58 };

// Clip ball radius (model units). Edge nodes sit on |x| = μ ≤ 1.58, tetrahedron vertices at √3.
const CLIP_R = 2;

// Tetrahedron vertices (|v| = √3); vertex i is opposite face i of the four planes.
const TETRA = [[SQRT2, 0, -1], [-SQRT2, 0, -1], [0, SQRT2, 1], [0, -SQRT2, 1]];
const TETRA_EDGES = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];

function lambdaOf(mu) {
  const m2 = mu * mu;
  return (3 * m2 - 1) / (3 - m2);
}

function kummerF(x, y, z, m2, lam) {
  const S = x * x + y * y + z * z - m2;
  const p = 1 - z - SQRT2 * x, q = 1 - z + SQRT2 * x, r = 1 + z + SQRT2 * y, s = 1 + z - SQRT2 * y;
  return S * S - lam * p * q * r * s;
}

// ∇F = 4S·x − λ ∇(pqrs), with ∇p = (−√2, 0, −1), ∇q = (√2, 0, −1), ∇r = (0, √2, 1), ∇s = (0, −√2, 1).
function kummerGrad(x, y, z, m2, lam, out) {
  const S = x * x + y * y + z * z - m2;
  const p = 1 - z - SQRT2 * x, q = 1 - z + SQRT2 * x, r = 1 + z + SQRT2 * y, s = 1 + z - SQRT2 * y;
  const a = q * r * s, b = p * r * s, c = p * q * s, d = p * q * r;
  out[0] = 4 * S * x - lam * SQRT2 * (b - a);
  out[1] = 4 * S * y - lam * SQRT2 * (c - d);
  out[2] = 4 * S * z - lam * (c + d - a - b);
  return out;
}

// The 16 nodes for a given μ. kind: "axis" (4, on the 3-fold axes) or "edge" (12, on the tetrahedron edges).
function computeNodes(mu, out = []) {
  out.length = 0;
  const t = (mu * mu - 1) / 2;
  for (const v of TETRA) out.push({ p: [v[0] * t, v[1] * t, v[2] * t], kind: "axis" });
  const e = Math.sqrt(Math.max(mu * mu - 1, 0));
  for (const [i, j] of TETRA_EDGES) {
    const a = TETRA[i], b = TETRA[j];
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    const u = normalize3([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    for (const sign of [1, -1]) {
      out.push({ p: [m[0] + sign * e * u[0], m[1] + sign * e * u[1], m[2] + sign * e * u[2]], kind: "edge" });
    }
  }
  return out;
}

// Trope circle of face i: plane through the three other vertices, centre −vᵢ/3, radius √(μ² − 1/3).
function tropeCircle(i, mu, segments) {
  const v = TETRA[i];
  const n = normalize3(v);
  const centre = [-v[0] / 3, -v[1] / 3, -v[2] / 3];
  const radius = Math.sqrt(mu * mu - 1 / 3);
  const helper = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const a = normalize3(cross(n, helper)), b = cross(n, a);
  const points = [];
  for (let k = 0; k < segments; k++) {
    const angle = TAU * k / segments, c = Math.cos(angle) * radius, s = Math.sin(angle) * radius;
    points.push([centre[0] + c * a[0] + s * b[0], centre[1] + c * a[1] + s * b[1], centre[2] + c * a[2] + s * b[2]]);
  }
  return points;
}

// Live surface state for the current frame (μ, λ, nodes and their pulse weights).
const surface = { mu: 1.3, m2: 1.69, lambda: lambdaOf(1.3), nodes: [], pulse: new Float32Array(16), wave: new Float32Array(16) };

function updateSurface() {
  surface.mu = frameState.mu;
  surface.m2 = surface.mu * surface.mu;
  surface.lambda = lambdaOf(surface.mu);
  computeNodes(surface.mu, surface.nodes);
  const axis = normalize3(preset().axis);
  surface.nodes.forEach((node, i) => {
    const wave = nodeWave(node, axis, loopProgress + TIMING.offset);
    surface.wave[i] = wave;
    surface.pulse[i] = 0.5 + 0.5 * Math.cos(TAU * wave);
  });
}

// Pulse phase (in turns) of a node at loop progress p. It depends only on the node class and its height along the
// spin axis, both preserved by the loop's 2π/n spin, and the time term is an integer number of turns per loop —
// so frame 600 pulses exactly like frame 0. The height term sends the pulse travelling along the axis.
const PULSE = { turns: 2, travel: 0.55, axisOffset: 0.5 };

function nodeWave(node, axis, p) {
  const height = dot(node.p, axis) / Math.max(surface.mu, 1e-6);
  return PULSE.turns * p - PULSE.travel * height + (node.kind === "axis" ? PULSE.axisOffset : 0);
}

// ================================================================
// VIEW — presets, pose, projection and framing (same conventions as the series)
// ================================================================

//   muCentre — mean shape parameter μ;  muSwing — breathing amplitude μ(t) = μ₀ + swing · sin 2πt
//   contours — contour planes ⟂ spin axis across the ball (0 = off)
//   steps    — ray samples per pixel (surface resolution);  points — point-shell density (POINTS mode)
//   glow     — singularity highlight intensity;  distance, tilt, spinTurns, light — camera and light
const PARAMS = {
  muCentre: 1.32,
  muSwing: 0.1,
  contours: 14,
  steps: 192,
  points: 6000,
  glow: 1,
  distance: 1,
  tilt: 0.3,
  spinTurns: 1,
  light: 1,
};

// View presets: the spin axis is a three- or two-fold axis of Td.
const PRESETS = [
  { key: "c3v", label: "C3 VERTEX", order: 3, axis: [0, SQRT2, 1] },
  { key: "c3f", label: "C3 FACE", order: 3, axis: [0, -SQRT2, -1] },
  { key: "c2", label: "C2 EDGE", order: 2, axis: [0, 0, 1] },
];

// Render modes: shaded surface + contours, hidden-line contour drawing, point shell.
const MODES = [
  { key: "hybrid", label: "HYBRID" },
  { key: "wire", label: "WIRE" },
  { key: "points", label: "POINTS" },
];

// Td mirror planes: each contains one tetrahedron edge and the midpoint of the opposite edge.
const MIRROR_NORMALS = TETRA_EDGES.map(([i, j]) => normalize3(cross(TETRA[i], TETRA[j])));

// Stage box the clip ball is fitted into once per parameter set (never per frame).
const STAGE = {
  left: 176,
  right: GRID.right,
  top: 578,
  bottom: 1212,
  fov: 0.5,
  tiltSwing: 0.06,
  yawSwing: 0.05,
  fitSamples: 60,
  fitDirections: 400,
  // Spin at t = 0 as a fraction of the symmetry period 2π/n.
  spinPhase: 0.1,
  axisAbove: 0.18,
  axisBelow: 0.08,
};

// REEL LAYOUT — the same design re-weighted for a phone screen and Instagram's re-encode. The stage grows into the
// empty lower third (the lower band moves down but stays above the caption / button zone, ≈ the bottom 340 px),
// lines get heavier, the faint hidden-line pass is dropped (it turns into flicker after compression), the grain is
// lighter, the motion bolder and the annotations quieter. Studio values are kept and restored on toggle-off.
const REEL = {
  stage: { left: 150, top: 572, bottom: 1404, axisAbove: 0.1, axisBelow: 0.04 },
  ruler: { top: 660, bottom: 1330 },
  hud: { ruleBottomY: 1430, formulaY: 1446, citationY: 1556 },
  params: { muSwing: 0.15, spinTurns: 2 },
  // 5 pulses per 10 s loop = one pulse every 4 beats at 120 BPM.
  pulses: 5,
  // Loop phase shown at t = 0 (shifts every motion term together; the loop still closes).
  offset: 0,
  safeBottom: 1580,
};
const STUDIO = { stage: { ...STAGE }, ruler: { ...RULER }, hud: { ...HUD } };

//   line — 3D construction strokes · hud — 2D hairlines · hidden — faint occluded pass · grain — paper grain
//   contour — contour half-width (px) in the shader · dot — node marker size
const STYLE = {
  studio: { line: 1, hud: 1, hidden: true, grain: 1, contour: 0.7, dot: 1 },
  reel: { line: 1.7, hud: 1.5, hidden: false, grain: 0.35, contour: 1.15, dot: 1.2 },
};

function style() {
  return sim.layers.reel ? STYLE.reel : STYLE.studio;
}

// Loop-phase shift applied to every animated term (frame state and node pulses), not to the HUD loop track.
const TIMING = { offset: 0 };

const BALL_MESH = { lon: 64, lat: 32, pad: 1.03 };

// Singularity markers (HUD layer) and the point shell.
const NODES = { axisDot: 6, edgeDot: 4.6, hiddenDot: 3.4, ringMin: 8, ringMax: 30, clear: 0.05, samples: 160 };
const SHELL = { perLine: 1.35, samples: 72, bisect: 26, dot: 2.6, lift: 2.5, seed: 20261202 };

const frameState = {
  spin: 0,
  tilt: 0,
  yaw: 0,
  mu: 1.3,
  light: 0,
};

const fit = { scale: 200, tx: 0, ty: 0, key: "" };

let presetIndex = 0;
let modeIndex = 0;

function preset() {
  return PRESETS[presetIndex];
}

function mode() {
  return MODES[modeIndex].key;
}

function normalize3(p) {
  const length = Math.hypot(p[0], p[1], p[2]);
  return [p[0] / length, p[1] / length, p[2] / length];
}

function cross(p, q) {
  return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
}

function dot(p, q) {
  return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
}

function computeFrameState(p) {
  p += TIMING.offset;
  const phase = p * TAU;
  // 2π/n per loop: frame 600 is frame 0 carried onto itself by the n-fold rotation.
  frameState.spin = TAU / preset().order * (STAGE.spinPhase + PARAMS.spinTurns * p);
  frameState.tilt = PARAMS.tilt + STAGE.tiltSwing * Math.sin(phase);
  frameState.yaw = STAGE.yawSwing * Math.sin(phase + 0.7);
  frameState.mu = PARAMS.muCentre + PARAMS.muSwing * Math.sin(phase);
  frameState.light = 0.12 * Math.sin(phase - 0.6);
}

// Alignment A: the preset's symmetry axis becomes model +Z (rows e1, e2, axis; right-handed).
const align = { rows: null, key: -1 };

function alignment() {
  if (align.key === presetIndex) return align.rows;
  const axis = normalize3(preset().axis);
  const helper = Math.abs(axis[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const e1 = normalize3(cross(axis, helper)), e2 = cross(axis, e1);
  align.rows = [e1, e2, axis];
  align.key = presetIndex;
  return align.rows;
}

// Same pose renderFrame applies: alignment, spin about Z, tilt (elevation), yaw. Input in Kummer coordinates.
function posePoint(point, out) {
  const A = alignment(), spin = frameState.spin, tilt = HALF_PI - frameState.tilt, yaw = frameState.yaw;
  let x = dot(A[0], point), y = dot(A[1], point), z = dot(A[2], point);
  let c = Math.cos(spin), s = Math.sin(spin);
  [x, y] = [c * x - s * y, s * x + c * y];
  c = Math.cos(tilt); s = Math.sin(tilt);
  [y, z] = [c * y - s * z, s * y + c * z];
  c = Math.cos(yaw); s = Math.sin(yaw);
  [x, z] = [c * x + s * z, -s * x + c * z];
  out[0] = x; out[1] = y; out[2] = z;
  return out;
}

// Model → world rotation M (columns = posed basis vectors), row-major.
function poseMatrix() {
  const columns = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e) => posePoint(e, [0, 0, 0]));
  return [0, 1, 2].map((row) => columns.map((column) => column[row]));
}

function cameraDistance() {
  return (H / 2) / Math.tan(STAGE.fov / 2);
}

// Exact perspective projection of a posed model point (matches renderFrame).
function projectToScreen(posed, out) {
  const distance = cameraDistance();
  const x = fit.tx + posed[0] * fit.scale, y = fit.ty + posed[1] * fit.scale, z = posed[2] * fit.scale;
  const k = distance / (distance - z);
  out[0] = W / 2 + x * k;
  out[1] = H / 2 + y * k;
  return out;
}

// Camera position in Kummer coordinates: q = Mᵀ((0, 0, D) − (tx, ty, 0)) / s.
function cameraInModel(M) {
  const world = [-fit.tx, -fit.ty, cameraDistance()];
  return [0, 1, 2].map((i) => (M[0][i] * world[0] + M[1][i] * world[1] + M[2][i] * world[2]) / fit.scale);
}

function axisEnds() {
  const axis = normalize3(preset().axis);
  return [axis.map((v) => v * CLIP_R * (1 + STAGE.axisAbove)), axis.map((v) => -v * CLIP_R * (1 + STAGE.axisBelow))];
}

// The clip ball and the axis are the only features that reach the silhouette.
function forEachExtremePoint(visit) {
  const n = STAGE.fitDirections;
  for (let i = 0; i < n; i++) {
    const y = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
    visit([CLIP_R * r * Math.cos(a), CLIP_R * y, CLIP_R * r * Math.sin(a)]);
  }
  for (const point of axisEnds()) visit(point);
}

function fitStage() {
  const key = [PARAMS.tilt, PARAMS.spinTurns, PARAMS.distance, presetIndex].join();
  if (key === fit.key) return;
  const posed = [0, 0, 0];
  let xLo = Infinity, xHi = -Infinity, yLo = Infinity, yHi = -Infinity;
  for (let k = 0; k < STAGE.fitSamples; k++) {
    computeFrameState(k / STAGE.fitSamples);
    forEachExtremePoint((point) => {
      posePoint(point, posed);
      xLo = Math.min(xLo, posed[0]); xHi = Math.max(xHi, posed[0]);
      yLo = Math.min(yLo, posed[1]); yHi = Math.max(yHi, posed[1]);
    });
  }
  // 0.94 leaves room for perspective growth of the near side.
  const boxW = STAGE.right - STAGE.left, boxH = STAGE.bottom - STAGE.top;
  fit.scale = 0.94 * Math.min(boxW / (xHi - xLo), boxH / (yHi - yLo)) / PARAMS.distance;
  fit.tx = (STAGE.left + STAGE.right) / 2 - W / 2 - fit.scale * (xLo + xHi) / 2;
  fit.ty = (STAGE.top + STAGE.bottom) / 2 - H / 2 - fit.scale * (yLo + yHi) / 2;
  fit.key = key;
  computeFrameState(loopProgress);
}

// ================================================================
// RENDER — ray-cast quartic on a proxy ball, one draw call
// ================================================================

// Proxy geometry: a UV sphere slightly larger than the clip ball (its inscribed polygon must still cover it).
function buildBallMesh() {
  const geometry = new p5.Geometry(1, 1);
  geometry.gid = "kummer-proxy-ball";
  const { lon, lat } = BALL_MESH, r = CLIP_R * BALL_MESH.pad;
  for (let i = 0; i <= lat; i++) {
    const theta = Math.PI * i / lat, st = Math.sin(theta), ct = Math.cos(theta);
    for (let j = 0; j <= lon; j++) {
      const phi = TAU * j / lon;
      const nx = st * Math.cos(phi), ny = ct, nz = st * Math.sin(phi);
      geometry.vertices.push(new p5.Vector(r * nx, r * ny, r * nz));
      geometry.vertexNormals.push(new p5.Vector(nx, ny, nz));
    }
  }
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const a = i * (lon + 1) + j, b = a + lon + 1;
      if (i > 0) geometry.faces.push([a, a + 1, b]);
      if (i < lat - 1) geometry.faces.push([a + 1, b + 1, b]);
    }
  }
  return geometry;
}

const KUMMER_VERTEX = `#version 300 es
precision highp float;
in vec3 aPosition;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
out vec3 vModel;
out vec3 vCam;
void main() {
  vModel = aPosition;
  // Eye at the eye-space origin, taken back to Kummer coordinates with the GPU's own matrix.
  vCam = (inverse(uModelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  gl_Position = uProjectionMatrix * uModelViewMatrix * vec4(aPosition, 1.0);
}
`;

const KUMMER_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vModel;
in vec3 vCam;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
uniform float uMu2;
uniform float uLambda;
uniform float uR;
uniform int uSteps;
uniform int uMode;
uniform float uContours;
uniform vec3 uAxis;
uniform vec3 uNodes[16];
uniform float uNodePulse[16];
uniform float uGlow;
uniform float uLineWidth;
uniform vec3 uCentre;
uniform float uScale;
uniform vec3 uBg;
uniform vec3 uInk;
uniform vec3 uCharcoal;
uniform vec3 uMuted;
uniform vec3 uCobalt;
uniform vec3 uKey;
uniform float uLight;
out vec4 outColor;

const float SQ2 = 1.4142135623730951;
const int MAX_STEPS = 512;

float kummer(vec3 x) {
  float S = dot(x, x) - uMu2;
  float p = 1.0 - x.z - SQ2 * x.x, q = 1.0 - x.z + SQ2 * x.x;
  float r = 1.0 + x.z + SQ2 * x.y, s = 1.0 + x.z - SQ2 * x.y;
  return S * S - uLambda * p * q * r * s;
}

vec3 kummerGrad(vec3 x) {
  float S = dot(x, x) - uMu2;
  float p = 1.0 - x.z - SQ2 * x.x, q = 1.0 - x.z + SQ2 * x.x;
  float r = 1.0 + x.z + SQ2 * x.y, s = 1.0 + x.z - SQ2 * x.y;
  float a = q * r * s, b = p * r * s, c = p * q * s, d = p * q * r;
  return 4.0 * S * x - uLambda * vec3(SQ2 * (b - a), SQ2 * (c - d), c + d - a - b);
}

float pxLine(float d, float halfWidth) {
  return 1.0 - smoothstep(halfWidth - 0.6, halfWidth + 0.6, d);
}

void main() {
  vec3 dir = normalize(vModel - vCam);
  // Only the near hemisphere of the proxy ball casts rays; it already covers the ball's whole silhouette.
  if (dot(vModel, dir) > 0.0) discard;
  float bq = dot(vCam, dir), cq = dot(vCam, vCam) - uR * uR, disc = bq * bq - cq;
  if (disc <= 0.0) discard;
  float h = sqrt(disc);
  // Ray origin moved to the ball entry so the expansion parameter stays in [0, 2R] (float32 headroom).
  vec3 e = vCam + (-bq - h) * dir;
  float L = 2.0 * h;

  // F(e + s·dir) = S(s)² − λ·p(s)q(s)r(s)s(s), S quadratic and p, q, r, s linear in s.
  float A0 = dot(e, e) - uMu2, A1 = 2.0 * dot(e, dir);
  float s0 = A0 * A0, s1 = 2.0 * A0 * A1, s2 = A1 * A1 + 2.0 * A0, s3 = 2.0 * A1;
  float p0 = 1.0 - e.z - SQ2 * e.x, p1 = -dir.z - SQ2 * dir.x;
  float q0 = 1.0 - e.z + SQ2 * e.x, q1 = -dir.z + SQ2 * dir.x;
  float r0 = 1.0 + e.z + SQ2 * e.y, r1 = dir.z + SQ2 * dir.y;
  float t0 = 1.0 + e.z - SQ2 * e.y, t1 = dir.z - SQ2 * dir.y;
  vec3 PQ = vec3(p0 * q0, p0 * q1 + p1 * q0, p1 * q1);
  vec3 RS = vec3(r0 * t0, r0 * t1 + r1 * t0, r1 * t1);
  float c0 = s0 - uLambda * (PQ.x * RS.x);
  float c1 = s1 - uLambda * (PQ.x * RS.y + PQ.y * RS.x);
  float c2 = s2 - uLambda * (PQ.x * RS.z + PQ.y * RS.y + PQ.z * RS.x);
  float c3 = s3 - uLambda * (PQ.y * RS.z + PQ.z * RS.y);
  float c4 = 1.0 - uLambda * (PQ.z * RS.z);

  vec3 hit;
  bool cap = false;
  if (c0 < 0.0) {
    // Entry point already inside the solid {F < 0}: the ray hits the clip ball's cap.
    hit = e;
    cap = true;
  } else {
    float ds = L / float(uSteps), lo = 0.0, hi = -1.0;
    for (int i = 1; i <= MAX_STEPS; i++) {
      if (i > uSteps) break;
      float s = ds * float(i);
      float f = (((c4 * s + c3) * s + c2) * s + c1) * s + c0;
      if (f < 0.0) { hi = s; break; }
      lo = s;
    }
    if (hi < 0.0) discard;
    for (int i = 0; i < 22; i++) {
      float mid = 0.5 * (lo + hi);
      if (kummer(e + mid * dir) < 0.0) hi = mid; else lo = mid;
    }
    hit = e + 0.5 * (lo + hi) * dir;
  }

  vec4 eye = uModelViewMatrix * vec4(hit, 1.0);
  vec4 clip = uProjectionMatrix * eye;
  gl_FragDepth = clamp(0.5 * clip.z / clip.w + 0.5, 0.0, 1.0);
  if (uMode == 2) {
    // Depth-only pass (POINTS mode): colour writes are masked off on the JS side.
    outColor = vec4(uBg, 1.0);
    return;
  }

  vec3 g = kummerGrad(hit);
  float gLen = length(g);
  // ∇F vanishes at the nodes: fall back to facing the viewer instead of normalising zero.
  vec3 nModel = cap ? hit / uR : (gLen > 1e-6 ? g / gLen : -dir);
  vec3 n = normalize(mat3(uModelViewMatrix) * nModel);
  vec3 v = normalize(-eye.xyz);
  vec3 key = normalize(uKey);
  float facing = dot(n, v);
  if (facing < 0.0) { n = -n; facing = -facing; }
  float diffuse = max(dot(n, key), 0.0);
  float soft = 0.5 + 0.5 * dot(n, key);
  float spec = pow(max(dot(reflect(-key, n), v), 0.0), 28.0);
  float sheen = pow(1.0 - facing, 2.5);
  vec3 rel = eye.xyz - uCentre;
  float depth = clamp(0.5 + 0.5 * rel.z / (uScale * uR), 0.0, 1.0);
  float edge = cap ? 0.0 : 1.0 - smoothstep(0.0, 1.6 * max(fwidth(facing), 1e-4), facing);

  // Contour planes ⟂ the spin axis, evenly spaced across the ball.
  float contour = 0.0;
  if (uContours > 0.5 && !cap) {
    float u = (dot(hit, uAxis) + uR) * uContours / (2.0 * uR);
    contour = pxLine(abs(fract(u + 0.5) - 0.5) / max(fwidth(u), 1e-4), uLineWidth);
  }
  // Rim where a horn is cut by the ball: F = 0 on the cap.
  float rim = 0.0;
  if (cap) {
    float f = kummer(hit);
    rim = pxLine(abs(f) / max(fwidth(f), 1e-5), 0.9);
  }
  // Singularity glow: Gaussian halo around each node, scaled by its pulse.
  float glow = 0.0;
  for (int i = 0; i < 16; i++) {
    vec3 d = hit - uNodes[i];
    glow += (0.35 + 0.65 * uNodePulse[i]) * exp(-dot(d, d) / 0.0081);
  }
  glow = clamp(uGlow * glow, 0.0, 1.0);

  vec3 color;
  if (uMode == 1) {
    // WIRE: paper with a whisper of shade, ink contours and silhouette.
    color = mix(uBg, uMuted, cap ? 0.16 : 0.05 + 0.12 * (1.0 - soft));
    color = mix(color, uInk, 0.82 * contour);
    color = mix(color, uInk, 0.9 * edge);
  } else if (cap) {
    // Horn cut by the clip ball: paper-grey cap, cobalt kept for the rim, nodes and tropes.
    color = mix(uBg, uMuted, 0.2 + 0.12 * diffuse);
  } else {
    color = mix(mix(uInk, uCharcoal, 0.5), uMuted, uLight * (0.34 * diffuse + 0.1 * soft));
    color += vec3(0.16 * spec * uLight + 0.05 * sheen);
    color = mix(uBg, color, 0.94);
    color = mix(color, uMuted, 0.55 * contour * (1.0 - edge));
    color = mix(color, uBg, 0.85 * edge);
  }
  color = mix(color, uCobalt, rim);
  color = mix(color, uCobalt, 0.85 * glow);
  color = mix(color, uBg, 0.14 * (1.0 - depth));
  outColor = vec4(color, 1.0);
}
`;

let canvasEl;
let grainPg;
let hudPg;
let kummerShader;
let ballMesh;
let loopProgress = 0;
let phase = 0;
let muxer = null;
let encoder = null;
let isRecording = false;
let isFinalizing = false;
let recFrameCount = 0;

const DEFAULT_LAYERS = { nodes: true, contours: true, guides: true, notes: true, math: true, reel: false };

const sim = {
  paused: false,
  playhead: 0,
  dragYaw: 0,
  dragTilt: 0,
  layers: { ...DEFAULT_LAYERS },
  frameCost: 0,
};

function setup() {
  createCanvas(W, H, WEBGL);
  // Multisampling for the guide strokes; size and density are untouched.
  setAttributes("antialias", true);
  canvasEl = drawingContext.canvas;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  hudPg = createGraphics(W, H);
  for (const graphics of [grainPg, hudPg]) graphics.pixelDensity(1);
  bakeGrain();
  ballMesh = buildBallMesh();
  applyUrlParams();
  kummerShader = createShader(KUMMER_VERTEX, KUMMER_FRAGMENT);
  fitStage();
  computeFrameState(loopProgress);
  updateSurface();
  logNodes();
  bindUI();
  updateStaticUI();
  syncControls();
  if (auditParam !== null) window.kummerAudit = runAudit();
  window.kummer = {
    PARAMS, frameState, fit, surface, sim, computeFrameState, posePoint, projectToScreen, poseMatrix,
    cameraInModel, setLoop, runAudit, computeNodes, kummerF, kummerGrad, lambdaOf,
  };
}

// Node residuals at the current μ: closed-form nodes must satisfy F = 0 and ∇F = 0.
function nodeResiduals(mu) {
  const m2 = mu * mu, lam = lambdaOf(mu), g = [0, 0, 0];
  let maxF = 0, maxGrad = 0, minGap = Infinity;
  const nodes = computeNodes(mu);
  nodes.forEach(({ p }, i) => {
    maxF = Math.max(maxF, Math.abs(kummerF(p[0], p[1], p[2], m2, lam)));
    kummerGrad(p[0], p[1], p[2], m2, lam, g);
    maxGrad = Math.max(maxGrad, Math.hypot(g[0], g[1], g[2]));
    for (let j = i + 1; j < nodes.length; j++) {
      const q = nodes[j].p;
      minGap = Math.min(minGap, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
    }
  });
  return { count: nodes.length, maxF, maxGrad, minGap };
}

function logNodes() {
  const lo = nodeResiduals(PARAMS.muCentre - PARAMS.muSwing), hi = nodeResiduals(PARAMS.muCentre + PARAMS.muSwing);
  const ok = Math.max(lo.maxF, hi.maxF) < 1e-9 && Math.max(lo.maxGrad, hi.maxGrad) < 1e-9 && Math.min(lo.minGap, hi.minGap) > 1e-3;
  console.log(
    `[kummer] ${ok ? "PASS" : "FAIL"} · 16 nodes (12 edge + 4 axis) · μ ∈ [${(PARAMS.muCentre - PARAMS.muSwing).toFixed(3)}, ` +
    `${(PARAMS.muCentre + PARAMS.muSwing).toFixed(3)}] · |F| ≤ ${Math.max(lo.maxF, hi.maxF).toExponential(1)} · ` +
    `|∇F| ≤ ${Math.max(lo.maxGrad, hi.maxGrad).toExponential(1)} · min gap ${Math.min(lo.minGap, hi.minGap).toFixed(3)}`,
  );
}

// ================================================================
// OVERLAYS — clip-ball wireframe, spin axis, tetrahedron and the four trope circles
// ================================================================

const overlays = { key: "", circles: [], axis: null, edges: [] };
const TROPE_LIFT = 2.5;

// Great circle of the clip ball in the plane with normal m.
function greatCircle(m, segments) {
  const n = normalize3(m);
  const helper = Math.abs(n[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  const u = normalize3(cross(n, helper)), v = cross(n, u);
  const points = [];
  for (let i = 0; i < segments; i++) {
    const a = TAU * i / segments, c = Math.cos(a) * CLIP_R, s = Math.sin(a) * CLIP_R;
    points.push([c * u[0] + s * v[0], c * u[1] + s * v[1], c * u[2] + s * v[2]]);
  }
  return points;
}

// Vertices in model space (alignment applied, fitted pixel scale); the pose is applied by p5 transforms.
function toModel(q, out = [0, 0, 0]) {
  const A = alignment(), s = fit.scale;
  out[0] = dot(A[0], q) * s; out[1] = dot(A[1], q) * s; out[2] = dot(A[2], q) * s;
  return out;
}

function rebuildOverlays() {
  const key = [presetIndex, fit.scale].join();
  if (key === overlays.key) return;
  const axis = normalize3(preset().axis);
  const planes = [axis, ...MIRROR_NORMALS.filter((m) => Math.abs(dot(m, axis)) < 1e-9)];
  overlays.circles = planes.map((m) => greatCircle(m, 120).map((q) => toModel(q)));
  const [top, bottom] = axisEnds();
  overlays.axis = [...toModel(top), ...toModel(bottom)];
  overlays.edges = TETRA_EDGES.map(([i, j]) => [...toModel(TETRA[i]), ...toModel(TETRA[j])]);
  overlays.key = key;
}

// Hidden-line drawing: a faint pass without the depth test, then the visible pass against the surface.
function drawWireframe() {
  push();
  noFill();
  const gl = drawingContext;
  // The trope circles lie exactly on the surface (it touches each face plane along them): lift them a few pixels
  // toward the camera, as the series lifts contact dots, or they z-fight into dashes.
  const camera3 = cameraInModel(poseMatrix()), lift = TROPE_LIFT / fit.scale;
  const tropes = [0, 1, 2, 3].map((i) => tropeCircle(i, surface.mu, 96).map((q) => {
    const d = normalize3([camera3[0] - q[0], camera3[1] - q[1], camera3[2] - q[2]]);
    return toModel([q[0] + d[0] * lift, q[1] + d[1] * lift, q[2] + d[2] * lift]);
  }));
  for (const visible of style().hidden ? [false, true] : [true]) {
    if (visible) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    stroke(INK.r, INK.g, INK.b, visible ? 150 : 40);
    strokeWeight(1.2 * style().line);
    line(...overlays.axis);
    if (sim.layers.guides) {
      stroke(MUTED.r, MUTED.g, MUTED.b, visible ? 230 : 70);
      strokeWeight((visible ? 1 : 0.8) * style().line);
      for (const circle of overlays.circles) {
        beginShape();
        for (const q of circle) vertex(q[0], q[1], q[2]);
        endShape(CLOSE);
      }
      stroke(INK.r, INK.g, INK.b, visible ? 120 : 30);
      strokeWeight((visible ? 1 : 0.8) * style().line);
      beginShape(LINES);
      for (const v of overlays.edges) {
        vertex(v[0], v[1], v[2]);
        vertex(v[3], v[4], v[5]);
      }
      endShape();
      stroke(COBALT.r, COBALT.g, COBALT.b, visible ? 170 : 34);
      strokeWeight((visible ? 1.1 : 0.8) * style().line);
      for (const circle of tropes) {
        beginShape();
        for (const q of circle) vertex(q[0], q[1], q[2]);
        endShape(CLOSE);
      }
    }
  }
  gl.enable(gl.DEPTH_TEST);
  pop();
}

// Silhouette of the clip ball |p| = R: a sphere at distance D projects to a circle of radius D·Rs / √(D² − Rs²).
function drawBoundSilhouette(graphics) {
  if (!sim.layers.guides) return;
  const distance = cameraDistance(), rs = fit.scale * CLIP_R;
  const radius = distance * rs / Math.sqrt(distance * distance - rs * rs);
  graphics.noFill();
  graphics.stroke(INK.r, INK.g, INK.b, 110);
  graphics.strokeWeight(style().line);
  graphics.circle(W / 2 + fit.tx, H / 2 + fit.ty, 2 * radius);
}

// ================================================================
// SINGULARITIES — exact visibility ray-cast in JS, markers in the HUD layer
// ================================================================

// A node is visible when the segment camera → node never enters the solid {F < 0} before reaching it.
function nodeVisible(p, camera3) {
  const d = [p[0] - camera3[0], p[1] - camera3[1], p[2] - camera3[2]];
  const length = Math.hypot(d[0], d[1], d[2]);
  const dir = [d[0] / length, d[1] / length, d[2] / length];
  const b = dot(camera3, dir), c = dot(camera3, camera3) - CLIP_R * CLIP_R, disc = b * b - c;
  if (disc <= 0) return true;
  const start = -b - Math.sqrt(disc), stop = length - NODES.clear;
  const { m2, lambda } = surface;
  for (let i = 0; i <= NODES.samples; i++) {
    const t = start + (stop - start) * i / NODES.samples;
    if (kummerF(camera3[0] + t * dir[0], camera3[1] + t * dir[1], camera3[2] + t * dir[2], m2, lambda) < 0) return false;
  }
  return true;
}

const nodeScratch = [[0, 0, 0], [0, 0]];

function drawNodes(graphics) {
  if (!sim.layers.nodes) return;
  const camera3 = cameraInModel(poseMatrix());
  const glow = PARAMS.glow;
  surface.nodes.forEach((node, i) => {
    const screen = projectToScreen(posePoint(node.p, nodeScratch[0]), nodeScratch[1]);
    const axisNode = node.kind === "axis";
    if (!nodeVisible(node.p, camera3)) {
      graphics.noFill();
      graphics.stroke(COBALT.r, COBALT.g, COBALT.b, 120);
      graphics.strokeWeight(style().line);
      graphics.circle(screen[0], screen[1], 2 * NODES.hiddenDot);
      return;
    }
    // Expanding ring: one ring per pulse period, invisible at both ends of its sawtooth.
    const u = ((surface.wave[i] % 1) + 1) % 1;
    const ringAlpha = 210 * glow * Math.sin(Math.PI * u);
    if (ringAlpha > 1) {
      graphics.noFill();
      graphics.stroke(COBALT.r, COBALT.g, COBALT.b, Math.min(ringAlpha, 255));
      graphics.strokeWeight((axisNode ? 1.4 : 1.1) * style().line);
      graphics.circle(screen[0], screen[1], 2 * (NODES.ringMin + (NODES.ringMax - NODES.ringMin) * u));
    }
    graphics.noStroke();
    graphics.fill(COBALT.r, COBALT.g, COBALT.b, 255);
    const size = (axisNode ? NODES.axisDot : NODES.edgeDot) * style().dot * (1 + 0.25 * glow * surface.pulse[i]);
    graphics.circle(screen[0], screen[1], 2 * size);
    graphics.fill(BG.r, BG.g, BG.b, 255);
    graphics.circle(screen[0], screen[1], axisNode ? 3.2 : 2.4);
  });
}

// ================================================================
// POINT SHELL — Cₙ-symmetric random lines through the ball, every crossing of F = 0 kept
// ================================================================

// Crofton sampling: random chords cross the surface with a density proportional to its area, so the shell is
// even everywhere (Newton projection from random seeds piles up along the tetrahedron edges instead).
const shell = { key: "", lines: null, points: new Float32Array(0), count: 0 };

// Base lines (point + unit direction), replicated under the preset's n-fold rotation so the set is carried onto
// itself by the loop spin (F is Td-invariant, so the crossings are too): no pop at the seam.
function buildSeeds() {
  const key = [presetIndex, PARAMS.points].join();
  if (key === shell.key) return;
  const n = preset().order, axis = normalize3(preset().axis);
  const base = Math.ceil(PARAMS.points / SHELL.perLine / n);
  const lines = new Float64Array(base * n * 6);
  randomSeed(SHELL.seed);
  let k = 0;
  for (let i = 0; i < base; i++) {
    let p, d;
    do p = [random(-1, 1), random(-1, 1), random(-1, 1)]; while (dot(p, p) > 1);
    do d = [random(-1, 1), random(-1, 1), random(-1, 1)]; while (dot(d, d) > 1 || dot(d, d) < 1e-4);
    p = p.map((value) => value * CLIP_R);
    d = normalize3(d);
    for (let j = 0; j < n; j++) {
      const q = rotateAbout(axis, TAU * j / n, p), e = rotateAbout(axis, TAU * j / n, d);
      lines[k++] = q[0]; lines[k++] = q[1]; lines[k++] = q[2];
      lines[k++] = e[0]; lines[k++] = e[1]; lines[k++] = e[2];
    }
  }
  shell.lines = lines;
  shell.points = new Float32Array(lines.length / 6 * 4 * 3);
  shell.key = key;
}

function projectShell() {
  buildSeeds();
  const { m2, lambda } = surface, lines = shell.lines, out = shell.points;
  const F = (t, i) => kummerF(lines[i] + t * lines[i + 3], lines[i + 1] + t * lines[i + 4], lines[i + 2] + t * lines[i + 5], m2, lambda);
  let count = 0;
  for (let i = 0; i < lines.length; i += 6) {
    // Chord of the clip ball: |o + t·d|² = R².
    const b = lines[i] * lines[i + 3] + lines[i + 1] * lines[i + 4] + lines[i + 2] * lines[i + 5];
    const c = lines[i] * lines[i] + lines[i + 1] * lines[i + 1] + lines[i + 2] * lines[i + 2] - CLIP_R * CLIP_R;
    const half = Math.sqrt(Math.max(b * b - c, 0)), t0 = -b - half, t1 = -b + half;
    let prevT = t0, prevF = F(t0, i);
    for (let k = 1; k <= SHELL.samples; k++) {
      const t = t0 + (t1 - t0) * k / SHELL.samples, f = F(t, i);
      if ((f < 0) !== (prevF < 0)) {
        let lo = prevT, hi = t;
        const loNegative = prevF < 0;
        for (let it = 0; it < SHELL.bisect; it++) {
          const mid = 0.5 * (lo + hi);
          if ((F(mid, i) < 0) === loNegative) lo = mid; else hi = mid;
        }
        const s = 0.5 * (lo + hi);
        out[count++] = lines[i] + s * lines[i + 3];
        out[count++] = lines[i + 1] + s * lines[i + 4];
        out[count++] = lines[i + 2] + s * lines[i + 5];
      }
      prevT = t; prevF = f;
    }
  }
  shell.count = count / 3;
}

const shellScratch = [0, 0, 0];

// Hidden-point drawing against the depth-only surface pass; visible points are lifted toward the camera.
function drawShell() {
  const gl = drawingContext, pts = shell.points;
  const camera3 = cameraInModel(poseMatrix()), lift = SHELL.lift / fit.scale;
  push();
  for (const visible of [false, true]) {
    if (visible) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    stroke(INK.r, INK.g, INK.b, visible ? 220 : 26);
    strokeWeight(visible ? SHELL.dot : SHELL.dot * 0.8);
    beginShape(POINTS);
    for (let i = 0; i < shell.count * 3; i += 3) {
      let x = pts[i], y = pts[i + 1], z = pts[i + 2];
      if (visible) {
        const d = normalize3([camera3[0] - x, camera3[1] - y, camera3[2] - z]);
        x += d[0] * lift; y += d[1] * lift; z += d[2] * lift;
      }
      toModel([x, y, z], shellScratch);
      vertex(shellScratch[0], shellScratch[1], shellScratch[2]);
    }
    endShape();
  }
  gl.enable(gl.DEPTH_TEST);
  pop();
}

// ================================================================
// ANIMATION — pose, μ breathing and node pulses per frame
// ================================================================

function colorVector(colorValue) {
  return [colorValue.r / 255, colorValue.g / 255, colorValue.b / 255];
}

function applyAlignment() {
  const [e1, e2, a] = alignment();
  // Column-major 4×4 of p ↦ (e1·p, e2·p, a·p).
  applyMatrix(e1[0], e2[0], a[0], 0, e1[1], e2[1], a[1], 0, e1[2], e2[2], a[2], 0, 0, 0, 0, 1);
}

function contourCount() {
  if (mode() === "wire") return PARAMS.contours > 0 ? PARAMS.contours : 14;
  return sim.layers.contours ? PARAMS.contours : 0;
}

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  computeFrameState(loopProgress);
  const free = !isRecording && !Number.isFinite(previewProgress);
  if (free) {
    frameState.yaw += sim.dragYaw;
    frameState.tilt += sim.dragTilt;
  }
  updateSurface();
  const distance = cameraDistance(), near = distance * 0.5, far = distance * 2;
  perspective(STAGE.fov, W / H, near, far);
  camera(0, 0, distance, 0, 0, 0, 0, 1, 0);

  push();
  translate(fit.tx, fit.ty, 0);
  rotateY(frameState.yaw);
  // Z (the symmetry axis) points up the screen, tipped toward the viewer by the elevation.
  rotateX(HALF_PI - frameState.tilt);
  rotateZ(frameState.spin);

  const points = mode() === "points";
  const gl = drawingContext;
  push();
  applyAlignment();
  scale(fit.scale);
  noStroke();
  shader(kummerShader);
  const nodeArray = [];
  for (const node of surface.nodes) nodeArray.push(node.p[0], node.p[1], node.p[2]);
  kummerShader.setUniform("uMu2", surface.m2);
  kummerShader.setUniform("uLambda", surface.lambda);
  kummerShader.setUniform("uR", CLIP_R);
  kummerShader.setUniform("uSteps", PARAMS.steps);
  kummerShader.setUniform("uMode", points ? 2 : modeIndex);
  kummerShader.setUniform("uContours", contourCount());
  kummerShader.setUniform("uAxis", normalize3(preset().axis));
  kummerShader.setUniform("uNodes", nodeArray);
  kummerShader.setUniform("uNodePulse", Array.from(surface.pulse));
  kummerShader.setUniform("uLineWidth", style().contour);
  kummerShader.setUniform("uGlow", sim.layers.nodes ? PARAMS.glow : 0);
  kummerShader.setUniform("uCentre", [fit.tx, fit.ty, -distance]);
  kummerShader.setUniform("uScale", fit.scale);
  kummerShader.setUniform("uBg", colorVector(BG));
  kummerShader.setUniform("uInk", colorVector(INK));
  kummerShader.setUniform("uCharcoal", colorVector(CHARCOAL));
  kummerShader.setUniform("uMuted", colorVector(MUTED));
  kummerShader.setUniform("uCobalt", colorVector(COBALT));
  kummerShader.setUniform("uKey", [-0.5 + frameState.light, -0.75, 0.62]);
  kummerShader.setUniform("uLight", PARAMS.light);
  if (points) gl.colorMask(false, false, false, false);
  model(ballMesh);
  if (points) gl.colorMask(true, true, true, true);
  resetShader();
  pop();

  rebuildOverlays();
  drawWireframe();
  if (points) {
    projectShell();
    drawShell();
  }
  pop();
}

// ================================================================
// LAYOUT / TEXT — Neo-Swiss editorial layer (existing fonts and size scale: 72 / 34 / 26 / 23 / 22)
// ================================================================

function pad2(value) {
  return String(value).padStart(2, "0");
}

function spinLabel() {
  const turns = PARAMS.spinTurns, n = preset().order;
  if (turns === 0) return "0";
  const sign = turns < 0 ? "−" : "";
  const coefficient = Math.abs(turns) === 1 ? "" : `${Math.abs(turns)}·`;
  return `${sign}${coefficient}2πt / ${n}`;
}

function hudText() {
  return {
    header: "MATHEMATICAL STUDIES / 004",
    headerRight: `KUMMER / 0${pad2(presetIndex + 1)}`,
    title: ["KUMMER", "16 SINGULARITIES"],
    subtitle: "QUARTIC SURFACE / ALGEBRAIC GEOMETRY / p5.js WEBGL",
    column: [
      ["SYMMETRY / TETRAHEDRAL Td", INK],
      [`NODES / 12 EDGE + 4 AXIS`, CHARCOAL],
    ],
    relation: "KUMMER QUARTIC · 1 < μ² < 3",
    formula: "(|x|²−μ²)² = λ·pqrs",
    reflection: `λ = (3μ²−1)/(3−μ²) = ${surface.lambda.toFixed(3)}`,
    legend: [
      [INK, `SURFACE F = 0 / |x| ≤ ${CLIP_R}`, `${MODES[modeIndex].label} · ${contourCount()} CONTOURS`],
      [COBALT, "16 NODES · 4 TROPES", "TROPE CONICS ON |x| = μ"],
    ],
    citation: "p,q = 1−z ∓ √2x · r,s = 1+z ± √2y",
    citationRight: `${MAX_DURATION} S / ${LOOP_FRAMES} F`,
    axis: `${preset().label} AXIS`,
  };
}

function setType(graphics, font, style, size) {
  graphics.textFont(font);
  graphics.textStyle(style);
  graphics.textSize(size);
}

function fillColor(graphics, colorValue, alpha) {
  graphics.fill(colorValue.r, colorValue.g, colorValue.b, alpha);
}

function drawScreenFinish() {
  const graphics = hudPg;
  const text = hudText();
  graphics.clear();
  graphics.image(grainPg, 0, 0);
  drawCornerGuides(graphics);
  drawBoundSilhouette(graphics);
  drawNodes(graphics);
  graphics.noStroke();

  // Header row + top rule.
  setType(graphics, "monospace", NORMAL, 22);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, INK, 235);
  graphics.text(text.header, GRID.left, HUD.headerY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text(text.headerRight, GRID.right, HUD.headerY);
  hairline(graphics, GRID.left, HUD.ruleTopY, GRID.right, HUD.ruleTopY, INK, 200, 1);

  // Title block, flush left on column 0, subtitle below it.
  setType(graphics, "Georgia", BOLD, 72);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, INK, 250);
  text.title.forEach((line, i) => graphics.text(line, GRID.left - 4, HUD.titleY + i * HUD.titleLead));
  setType(graphics, "monospace", NORMAL, 26);
  fillColor(graphics, INK, 235);
  graphics.text(text.subtitle, GRID.left, HUD.subtitleY);

  // Technical column, flush left on column 7, beside the first title line.
  if (sim.layers.notes) {
    setType(graphics, "monospace", NORMAL, 22);
    text.column.forEach(([line, colorValue], i) => {
      fillColor(graphics, colorValue, 235);
      graphics.text(line, gridX(7), HUD.columnY + i * HUD.columnLead);
    });
  }

  // Loop track.
  const progress = clamp(Math.round(loopProgress * LOOP_FRAMES) / (LOOP_FRAMES - 1), 0, 1);
  const indicatorX = GRID.left + (GRID.right - GRID.left) * progress;
  hairline(graphics, GRID.left, HUD.trackY, GRID.right, HUD.trackY, MUTED, 255, 1);
  hairline(graphics, GRID.left, HUD.trackY, indicatorX, HUD.trackY, INK, 230, 2);
  graphics.noStroke();
  fillColor(graphics, COBALT, 255);
  graphics.rect(indicatorX - 1, HUD.trackY - 7, 2, 14);
  setType(graphics, "monospace", NORMAL, 22);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, CHARCOAL, 220);
  graphics.text(`t = ${progress.toFixed(3)}`, GRID.left, HUD.readoutY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text(`θ(t) = ${spinLabel()}`, GRID.right, HUD.readoutY);

  drawMuRuler(graphics);
  drawAxisLabel(graphics, text.axis);
  drawRegistrationMark(graphics, GRID.right - 14, STAGE.top);
  drawRegistrationMark(graphics, gridX(0) + 14, HUD.ruleBottomY - 40);

  // Lower band: relation (columns 0–6) + legend (columns 7–11).
  hairline(graphics, GRID.left, HUD.ruleBottomY, GRID.right, HUD.ruleBottomY, INK, 200, 1);
  graphics.noStroke();
  graphics.textAlign(LEFT, TOP);
  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 230);
  graphics.text(text.relation, GRID.left, HUD.formulaY);
  setType(graphics, "monospace", NORMAL, 34);
  fillColor(graphics, COBALT, 255);
  graphics.text(text.formula, GRID.left, HUD.formulaY + 32);
  setType(graphics, "monospace", NORMAL, 23);
  fillColor(graphics, INK, 235);
  graphics.text(text.reflection, GRID.left, HUD.formulaY + 78);

  if (sim.layers.notes) {
    text.legend.forEach(([colorValue, label, detail], i) => {
      const y = HUD.formulaY + i * 52;
      hairline(graphics, gridX(7), y + 11, gridX(7) + 30, y + 11, colorValue, 255, colorValue === COBALT ? 2.4 : 2);
      graphics.noStroke();
      setType(graphics, "monospace", NORMAL, 22);
      fillColor(graphics, INK, 235);
      graphics.text(label, gridX(7) + 42, y);
      fillColor(graphics, CHARCOAL, 200);
      graphics.text(detail, gridX(7) + 42, y + 24);
    });
  }

  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 200);
  graphics.textAlign(LEFT, TOP);
  graphics.text(text.citation, GRID.left, HUD.citationY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text(text.citationRight, GRID.right, HUD.citationY);
  compositeHUD(graphics);
}

function hairline(graphics, x0, y0, x1, y1, colorValue, alpha, weight) {
  graphics.stroke(colorValue.r, colorValue.g, colorValue.b, alpha);
  graphics.strokeWeight(weight * style().hud);
  graphics.line(x0, y0, x1, y1);
}

// μ ruler: [MU.min, MU.max] in steps of 0.05, long tick at μ = 1.35, cobalt ring at μ₀ and the live marker at μ(t).
function drawMuRuler(graphics) {
  const toY = (mu) => RULER.bottom - (RULER.bottom - RULER.top) * (mu - MU.min) / (MU.max - MU.min);
  hairline(graphics, RULER.x, RULER.top, RULER.x, RULER.bottom, INK, 200, 1);
  for (let mu = Math.ceil(MU.min * 20) / 20; mu <= MU.max + 1e-9; mu += 0.05) {
    hairline(graphics, RULER.x - RULER.tick, toY(mu), RULER.x, toY(mu), INK, 200, 1);
  }
  hairline(graphics, RULER.x - 2 * RULER.tick, toY(1.35), RULER.x, toY(1.35), INK, 230, 1.4);
  graphics.noFill();
  graphics.stroke(COBALT.r, COBALT.g, COBALT.b, 235);
  graphics.strokeWeight(1.4 * style().hud);
  graphics.circle(RULER.x - 2 * RULER.tick - 8, toY(PARAMS.muCentre), 7);
  graphics.noStroke();
  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 220);
  graphics.textAlign(LEFT, BOTTOM);
  graphics.text("μ", GRID.left, RULER.top - 12);
  graphics.textAlign(LEFT, TOP);
  graphics.text(MU.min.toFixed(2), GRID.left, RULER.bottom + 12);
  const y = toY(clamp(frameState.mu, MU.min, MU.max));
  hairline(graphics, RULER.x - 18, y, RULER.x + 18, y, COBALT, 255, 2.4);
  graphics.noStroke();
  fillColor(graphics, COBALT, 255);
  graphics.textAlign(LEFT, CENTER);
  graphics.text(frameState.mu.toFixed(3), RULER.x + 24, y - 1);
}

// Label at the top of the symmetry axis, projected with the live pose.
const axisScratch = [[0, 0, 0], [0, 0, 0]];
const AXIS_LABEL = { dx: 8, dy: -2, height: 24 };

function axisLabelAnchor() {
  return projectToScreen(posePoint(axisEnds()[0], axisScratch[0]), axisScratch[1]);
}

function drawAxisLabel(graphics, label) {
  if (!sim.layers.notes) return;
  const screen = axisLabelAnchor();
  graphics.noStroke();
  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, INK, 230);
  graphics.textAlign(LEFT, BOTTOM);
  graphics.text(label, screen[0] + AXIS_LABEL.dx, screen[1] + AXIS_LABEL.dy);
}

function drawRegistrationMark(graphics, x, y) {
  graphics.noFill();
  graphics.stroke(INK.r, INK.g, INK.b, 170);
  graphics.strokeWeight(0.8 * style().hud);
  graphics.circle(x, y, 14);
  graphics.line(x - 13, y, x + 13, y);
  graphics.line(x, y - 13, x, y + 13);
}

// ================================================================
// AUDIT — ?audit=1: node residuals, Td loop closure, framing, typography fit and the loop seam
// (report stored on window.kummerAudit)
// ================================================================

function rotateAbout(axis, angle, p) {
  const c = Math.cos(angle), s = Math.sin(angle), k = dot(axis, p), x = cross(axis, p);
  return [0, 1, 2].map((i) => p[i] * c + x[i] * s + axis[i] * k * (1 - c));
}

// The loop's net spin must leave F invariant and carry the node set (with its pulse phases) onto itself.
function auditSymmetry() {
  const axis = normalize3(preset().axis), angle = TAU / preset().order * PARAMS.spinTurns;
  const mu = PARAMS.muCentre, m2 = mu * mu, lam = lambdaOf(mu);
  randomSeed(7);
  let maxF = 0;
  for (let i = 0; i < 500; i++) {
    const p = [random(-CLIP_R, CLIP_R), random(-CLIP_R, CLIP_R), random(-CLIP_R, CLIP_R)];
    const q = rotateAbout(axis, angle, p);
    const a = kummerF(p[0], p[1], p[2], m2, lam), b = kummerF(q[0], q[1], q[2], m2, lam);
    maxF = Math.max(maxF, Math.abs(a - b) / Math.max(1, Math.abs(a)));
  }
  const nodes = computeNodes(mu);
  let maxNode = 0, maxPulse = 0;
  for (const node of nodes) {
    const q = rotateAbout(axis, angle, node.p);
    let best = Infinity, bestNode = null;
    for (const other of nodes) {
      const d = Math.hypot(other.p[0] - q[0], other.p[1] - q[1], other.p[2] - q[2]);
      if (d < best) { best = d; bestNode = other; }
    }
    maxNode = Math.max(maxNode, best);
    // Pulse at p = 1 for the image equals the pulse at p = 0 for the source (whole turns apart).
    const w0 = nodeWave(node, axis, 0), w1 = nodeWave(bestNode, axis, 1);
    maxPulse = Math.max(maxPulse, Math.abs(Math.cos(TAU * w0) - Math.cos(TAU * w1)));
    if (bestNode.kind !== node.kind) maxPulse = Infinity;
  }
  // Line set of the point shell: every rotated line must land on a line of the set.
  buildSeeds();
  let maxSeed = 0;
  const lines = shell.lines, lineCount = lines.length / 6, sampleCount = Math.min(240, lineCount);
  for (let i = 0; i < sampleCount; i++) {
    const j = Math.floor(i * lineCount / sampleCount) * 6;
    const q = rotateAbout(axis, angle, [lines[j], lines[j + 1], lines[j + 2]]);
    const e = rotateAbout(axis, angle, [lines[j + 3], lines[j + 4], lines[j + 5]]);
    let best = Infinity;
    for (let k = 0; k < lines.length; k += 6) {
      best = Math.min(best, Math.hypot(lines[k] - q[0], lines[k + 1] - q[1], lines[k + 2] - q[2]) +
        Math.hypot(lines[k + 3] - e[0], lines[k + 4] - e[1], lines[k + 5] - e[2]));
    }
    maxSeed = Math.max(maxSeed, best);
  }
  return {
    angleDeg: angle * 180 / Math.PI, maxF, maxNode, maxPulse, maxSeed,
    ok: maxF < 1e-9 && maxNode < 1e-9 && maxPulse < 1e-9 && maxSeed < 1e-9,
  };
}

function auditNodes() {
  const samples = [];
  for (let k = 0; k <= 8; k++) samples.push(MU.min + (MU.max - MU.min) * k / 8);
  const rows = samples.map((mu) => ({ mu, ...nodeResiduals(mu) }));
  const maxF = Math.max(...rows.map((row) => row.maxF)), maxGrad = Math.max(...rows.map((row) => row.maxGrad));
  const minGap = Math.min(...rows.map((row) => row.minGap));
  return { samples: rows.length, maxF, maxGrad, minGap, ok: maxF < 1e-9 && maxGrad < 1e-8 && minGap > 1e-3 };
}

function auditTypography() {
  const g = hudPg, text = hudText();
  const width = (font, style, size, value) => { setType(g, font, style, size); return g.textWidth(value); };
  const title = text.title.map((line) => width("Georgia", BOLD, 72, line));
  const column = Math.max(...text.column.map(([line]) => width("monospace", NORMAL, 22, line)));
  const legend = Math.max(...text.legend.flatMap(([, a, b]) => [a, b]).map((line) => width("monospace", NORMAL, 22, line)));
  const lower = Math.max(
    width("monospace", NORMAL, 22, text.relation),
    width("monospace", NORMAL, 34, text.formula),
    width("monospace", NORMAL, 23, text.reflection),
  );
  const report = {
    titleLine1Right: GRID.left - 4 + title[0],
    titleLine2Top: HUD.titleY + HUD.titleLead,
    titleLine2Right: GRID.left - 4 + title[1],
    subtitleRight: GRID.left + width("monospace", NORMAL, 26, text.subtitle),
    columnLeft: gridX(7),
    columnTop: HUD.columnY,
    columnRight: gridX(7) + column,
    columnBottom: HUD.columnY + (text.column.length - 1) * HUD.columnLead + 22,
    legendRight: gridX(7) + 42 + legend,
    lowerLeftRight: GRID.left + lower,
    citationRight: GRID.left + width("monospace", NORMAL, 22, text.citation),
    citationRightLeft: GRID.right - width("monospace", NORMAL, 22, text.citationRight),
    axisLabelWidth: width("monospace", NORMAL, 22, text.axis),
  };
  // Column beside title line 1: clear of line 1 to the left and of line 2 below.
  report.ok = report.titleLine1Right < report.columnLeft - 24 &&
    report.columnBottom < report.titleLine2Top - 8 &&
    report.titleLine2Right <= GRID.right &&
    report.subtitleRight <= GRID.right && HUD.subtitleY + 26 < HUD.trackY - 12 &&
    report.columnRight <= GRID.right && report.legendRight <= GRID.right &&
    report.lowerLeftRight < report.columnLeft - 16 &&
    report.citationRight < report.citationRightLeft - 24;
  return report;
}

function runAudit() {
  const t0 = performance.now();
  const report = { nodes: auditNodes(), symmetry: auditSymmetry(), typography: auditTypography(), framing: null, loop: null };
  const framing = { top: Infinity, bottom: -Infinity, left: Infinity, right: -Infinity, labelTop: Infinity, labelRight: -Infinity };
  const posed = [0, 0, 0], screen = [0, 0];
  let previous = null, first = null, maxInteriorStep = 0;
  // Symmetry-reduced pose: the image depends on the spin only modulo 2π/n.
  const n = preset().order;
  const snapshot = () => [
    Math.cos(n * frameState.spin), Math.sin(n * frameState.spin), frameState.tilt, frameState.yaw,
    frameState.mu, frameState.light,
  ];
  const step = (p, q) => Math.max(...p.map((value, i) => Math.abs(value - q[i])));
  for (let frame = 0; frame <= LOOP_FRAMES; frame++) {
    computeFrameState(frame / LOOP_FRAMES);
    const current = snapshot();
    if (frame === LOOP_FRAMES) { report.loopClosure = step(current, first); break; }
    if (previous) maxInteriorStep = Math.max(maxInteriorStep, step(current, previous));
    else first = current;
    previous = current;
    if (frame % 6 !== 0) continue;
    forEachExtremePoint((point) => {
      projectToScreen(posePoint(point, posed), screen);
      framing.top = Math.min(framing.top, Math.round(screen[1]));
      framing.bottom = Math.max(framing.bottom, Math.round(screen[1]));
      framing.left = Math.min(framing.left, Math.round(screen[0]));
      framing.right = Math.max(framing.right, Math.round(screen[0]));
    });
    const anchor = axisLabelAnchor();
    framing.labelTop = Math.min(framing.labelTop, Math.round(anchor[1] + AXIS_LABEL.dy - AXIS_LABEL.height));
    framing.labelRight = Math.max(framing.labelRight, Math.round(anchor[0] + AXIS_LABEL.dx + report.typography.axisLabelWidth));
  }
  framing.clearsTop = framing.top > HUD.readoutY + 40 && framing.labelTop > HUD.readoutY + 32;
  framing.clearsBottom = framing.bottom < HUD.ruleBottomY - 12;
  framing.clearsRuler = framing.left > RULER.x + 24;
  framing.clearsRight = framing.right <= GRID.right + 4 && framing.labelRight <= GRID.right;
  // Reel: the lower band must stay above Instagram's caption / button zone.
  framing.reelSafe = !sim.layers.reel || HUD.citationY + 22 <= REEL.safeBottom;
  report.framing = framing;
  report.loop = {
    frames: LOOP_FRAMES,
    seconds: LOOP_FRAMES / FPS,
    seamStep: step(first, previous),
    maxInteriorStep,
    auditMs: performance.now() - t0,
  };
  report.ok = report.nodes.ok && report.symmetry.ok && report.typography.ok &&
    framing.clearsTop && framing.clearsBottom && framing.clearsRuler && framing.clearsRight && framing.reelSafe &&
    report.loopClosure < 1e-9 && report.loop.seamStep <= report.loop.maxInteriorStep * 1.01;
  computeFrameState(loopProgress);
  console.log("[kummer audit]", JSON.stringify(report, null, 2));
  return report;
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

// ?preset=2&mode=3&mu=1.3&swing=0.1&contours=0&nodes=0 — handy for stills and headless probes.
function applyUrlParams() {
  // Reel first, so explicit parameters in the same URL still override its defaults.
  if (urlParam("reel") !== null && urlParam("reel") !== "0") applyReelDefaults(true);
  const index = Number(urlParam("preset")) - 1;
  if (urlParam("preset") !== null && PRESETS[index]) presetIndex = index;
  const modeValue = Number(urlParam("mode")) - 1;
  if (urlParam("mode") !== null && MODES[modeValue]) modeIndex = modeValue;
  const numeric = (name, key) => {
    const value = Number(urlParam(name));
    if (urlParam(name) !== null && Number.isFinite(value)) PARAMS[key] = value;
  };
  numeric("mu", "muCentre");
  numeric("swing", "muSwing");
  numeric("contours", "contours");
  numeric("steps", "steps");
  numeric("points", "points");
  numeric("glow", "glow");
  numeric("dist", "distance");
  numeric("tilt", "tilt");
  numeric("spin", "spinTurns");
  numeric("light", "light");
  const layer = (name, key) => {
    if (urlParam(name) !== null) sim.layers[key] = urlParam(name) !== "0";
  };
  layer("nodes", "nodes");
  layer("contour", "contours");
  layer("guides", "guides");
  layer("notes", "notes");
  // Beat sync: ?bpm=120&beats=4 → one pulse every 4 beats (whole pulses per loop), or ?pulses=n directly.
  const bpm = Number(urlParam("bpm")), beats = Number(urlParam("beats")) || 4, pulses = Number(urlParam("pulses"));
  if (urlParam("bpm") !== null && bpm > 0) PULSE.turns = Math.max(1, Math.round(bpm * MAX_DURATION / 60 / beats));
  if (urlParam("pulses") !== null && Number.isFinite(pulses)) PULSE.turns = clamp(Math.round(pulses), 1, 16);
  const offset = Number(urlParam("offset"));
  if (urlParam("offset") !== null && Number.isFinite(offset)) TIMING.offset = ((offset % 1) + 1) % 1;
  sanitizeParams();
  applyLayout();
  for (const [id, key] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[key];
  }
}

const DEFAULT_PULSES = PULSE.turns;

// Reel defaults: bolder motion, beat-friendly pulses, annotations off. Toggling off restores the studio values.
function applyReelDefaults(on) {
  sim.layers.reel = on;
  for (const key of Object.keys(REEL.params)) PARAMS[key] = on ? REEL.params[key] : DEFAULT_PARAMS[key];
  PULSE.turns = on ? REEL.pulses : DEFAULT_PULSES;
  TIMING.offset = on ? REEL.offset : 0;
  sim.layers.notes = !on;
}

// Moves the stage, ruler and lower band between the studio and reel layouts; refits and re-bakes the grain.
function applyLayout() {
  const reel = sim.layers.reel;
  Object.assign(STAGE, reel ? REEL.stage : STUDIO.stage);
  Object.assign(RULER, reel ? REEL.ruler : STUDIO.ruler);
  Object.assign(HUD, reel ? REEL.hud : STUDIO.hud);
  fit.key = "";
  overlays.key = "";
  if (grainPg) bakeGrain();
}

function setReel(on) {
  if (isRecording) return;
  applyReelDefaults(on);
  for (const [id, key] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[key];
  }
  applyLayout();
  applyParams();
}

// Breathing stays inside [MU.min, MU.max]: the swing is capped first, then the centre is clamped around it.
function sanitizeParams() {
  PARAMS.muSwing = clamp(PARAMS.muSwing, 0, 0.15);
  PARAMS.muCentre = clamp(PARAMS.muCentre, MU.min + PARAMS.muSwing, MU.max - PARAMS.muSwing);
  PARAMS.contours = clamp(Math.round(PARAMS.contours), 0, 32);
  PARAMS.steps = clamp(Math.round(PARAMS.steps / 16) * 16, 64, 512);
  PARAMS.points = clamp(Math.round(PARAMS.points / 500) * 500, 1500, 12000);
  PARAMS.glow = clamp(PARAMS.glow, 0, 1.6);
  PARAMS.distance = clamp(PARAMS.distance, 1, 1.4);
  PARAMS.tilt = clamp(PARAMS.tilt, 0.1, 0.8);
  PARAMS.spinTurns = clamp(Math.round(PARAMS.spinTurns), -2, 2);
  PARAMS.light = clamp(PARAMS.light, 0.4, 1.6);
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
  muCentreSlider: ["muCentre", (v) => `μ₀ = ${v.toFixed(3)}`],
  muSwingSlider: ["muSwing", (v) => `± ${v.toFixed(3)}`],
  contoursSlider: ["contours", (v) => (v > 0 ? `${v.toFixed(0)}` : "off")],
  stepsSlider: ["steps", (v) => `${v.toFixed(0)} / ray`],
  pointsSlider: ["points", (v) => `${v.toFixed(0)}`],
  glowSlider: ["glow", (v) => v.toFixed(2)],
  distanceSlider: ["distance", (v) => `${v.toFixed(2)} ×`],
  tiltSlider: ["tilt", (v) => `${(v * 180 / Math.PI).toFixed(0)}°`],
  spinSlider: ["spinTurns", (v) => `${v.toFixed(0)} × 2π/${preset().order}`],
  lightSlider: ["light", (v) => v.toFixed(2)],
};

function applyParams() {
  sanitizeParams();
  fitStage();
  syncControls();
}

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
      applyParams();
    };
  }
  const onClick = (id, handler) => {
    const element = getElement(id);
    if (element) element.onclick = handler;
  };
  PRESETS.forEach((item, index) => onClick(`preset-${item.key}`, () => selectPreset(index)));
  MODES.forEach((item, index) => onClick(`mode-${item.key}`, () => selectMode(index)));
  onClick("pauseBtn", togglePause);
  onClick("resetBtn", resetSimulator);
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.onchange = () => {
      if (layer === "reel") return setReel(element.checked);
      sim.layers[layer] = element.checked;
      syncControls();
    };
  }
}

const TOGGLES = {
  showNodes: "nodes", showContours: "contours", showGuides: "guides",
  showNotes: "notes", showMath: "math", showReel: "reel",
};
const DEFAULT_PARAMS = { ...PARAMS };
const DEFAULT_PRESET = presetIndex;
const DEFAULT_MODE = modeIndex;

function selectPreset(index) {
  if (isRecording) return;
  presetIndex = index;
  applyParams();
}

function selectMode(index) {
  if (isRecording) return;
  modeIndex = index;
  syncControls();
}

function togglePause() {
  if (isRecording) return;
  sim.paused = !sim.paused;
  syncControls();
}

function resetSimulator() {
  if (isRecording) return;
  Object.assign(PARAMS, DEFAULT_PARAMS);
  presetIndex = DEFAULT_PRESET;
  modeIndex = DEFAULT_MODE;
  Object.assign(sim, { paused: false, playhead: 0, dragYaw: 0, dragTilt: 0 });
  Object.assign(sim.layers, DEFAULT_LAYERS);
  PULSE.turns = DEFAULT_PULSES;
  TIMING.offset = 0;
  for (const [id, key] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[key];
  }
  applyLayout();
  applyParams();
}

const CONTROL_IDS = [
  ...Object.keys(SLIDERS),
  ...PRESETS.map((item) => `preset-${item.key}`),
  ...MODES.map((item) => `mode-${item.key}`),
  "pauseBtn", "resetBtn", ...Object.keys(TOGGLES),
];

function syncControls() {
  for (const [id, [key, format]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (element) element.value = PARAMS[key];
    setText(id.replace("Slider", "Value"), format(PARAMS[key]));
  }
  PRESETS.forEach((item, index) => {
    const element = getElement(`preset-${item.key}`);
    if (element) element.style.borderColor = index === presetIndex ? "rgba(255,255,255,0.6)" : "";
  });
  MODES.forEach((item, index) => {
    const element = getElement(`mode-${item.key}`);
    if (element) element.style.borderColor = index === modeIndex ? "rgba(255,255,255,0.6)" : "";
  });
  setText("pauseBtn", sim.paused ? "Play" : "Pause");
  const math = getElement("math");
  if (math) math.hidden = !sim.layers.math;
  for (const id of CONTROL_IDS) setDisabled(id, isRecording);
  // Point density only matters in POINTS mode.
  if (!isRecording) setDisabled("pointsSlider", mode() !== "points");
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
  const residual = nodeResiduals(surface.mu);
  setText("muValue", `μ = ${surface.mu.toFixed(3)} · λ = ${surface.lambda.toFixed(3)}`);
  setText("nodesValue", `16 · |F| ${residual.maxF.toExponential(1)} · |∇F| ${residual.maxGrad.toExponential(1)}`);
  setText("tropeValue", `r = √(μ² − 1/3) = ${Math.sqrt(surface.m2 - 1 / 3).toFixed(3)}`);
  setText("shellValue", mode() === "points" ? `${shell.count} pts on F = 0 · ${shell.lines ? shell.lines.length / 6 : 0} lines` : "—");
  setText("costValue", `${sim.frameCost.toFixed(1)} ms CPU · ${frameRate().toFixed(0)} fps`);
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
    // frame / LOOP_FRAMES: the last recorded frame hands off seamlessly to
    // the first when the Reel loops (no duplicated frame).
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

// Debug orbit — ignored while recording or previewing a fixed frame.
function mouseDragged(event) {
  if (isRecording || !event || event.target !== canvasEl) return true;
  sim.dragYaw += movedX * 0.005;
  sim.dragTilt = clamp(sim.dragTilt + movedY * 0.004, -0.6, 0.9);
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
    saveCanvas(`kummer_${getTimestamp()}`, "png");
    return false;
  }
  if (key === "p" || key === "P") {
    togglePause();
    return false;
  }
  if (key === "m" || key === "M") {
    selectMode((modeIndex + 1) % MODES.length);
    return false;
  }
  const digit = Number(key);
  if (digit >= 1 && digit <= PRESETS.length) {
    selectPreset(digit - 1);
    return false;
  }
  return true;
}

function clamp(value, minValue, maxValue) {
  return Math.max(minValue, Math.min(maxValue, value));
}

// ================================================================
// SCREEN FINISH — paper grain, corner guides and HUD composite
// ================================================================

// Dark specks at very low alpha: print grain on off-white paper.
function bakeGrain() {
  grainPg.clear();
  grainPg.noStroke();
  randomSeed(20260904);
  const subtleCount = Math.floor(W * H * 0.0016 * style().grain);
  for (let i = 0; i < subtleCount; i++) {
    const value = random(40, 110);
    grainPg.fill(value, value, value, random(2, 6));
    grainPg.circle(random(W), random(H), random(0.15, 0.85));
  }
  const darkCount = Math.floor(W * H * 0.000035 * style().grain);
  for (let i = 0; i < darkCount; i++) {
    const value = random(10, 60);
    grainPg.fill(value, value, value, random(8, 20));
    grainPg.circle(random(W), random(H), random(0.4, 1.2));
  }
}

function drawCornerGuides(graphics) {
  graphics.noFill();
  graphics.stroke(INK.r, INK.g, INK.b, 110);
  graphics.strokeWeight(0.7 * style().hud);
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
    anchor.download = `kummer_${getTimestamp()}.mp4`;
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
  // mp4-muxer rejects chunks without a duration; same frame duration as the series' capture.js.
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
