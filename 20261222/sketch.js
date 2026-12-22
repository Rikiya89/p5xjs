"use strict";

const W = 1080;
const H = 1920;
const FPS = 60;
const MAX_QUEUED_FRAMES = 4;

// Exactly one 10 s period; every frame is a pure function of its index.
const MAX_DURATION = 10;
const LOOP = FPS * MAX_DURATION;
const MAX_FRAMES = LOOP;
const TAU = Math.PI * 2;

// Editorial typography. ?text=0 or the panel toggle leaves a clean plate.
const SHOW_TEXT = true;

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

function gridX(column) {
  return GRID.left + GRID.colStep * column;
}

// Editorial title, technical column, stage and formula band.
const HUD = {
  safeX: 56,
  headerY: 214,
  ruleTopY: 252,
  titleY: 420,
  hookLead: 69,
  hookY: 267,
  columnY: 280,
  columnLead: 34,
  trackY: 456,
  readoutY: 472,
  ruleBottomY: 1268,
  formulaY: 1284,
  citationY: 1410,
};

// The construction is fitted once over the whole loop into this box.
const STAGE = {
  left: GRID.left,
  right: GRID.right,
  top: 512,
  bottom: 1250,
  padding: 25,
};

// Line weights and marker sizes in canvas px: Napoleon's fine line, with the nine points
// kept large enough for a 390 px wide phone.
const STYLE = {
  circle: 4.5,
  triangle: 2.4,
  altitude: 1.3,
  seed: 1.4,   // arcs through N
  star: 2.2,   // hexagram
  marker: 11,
  ring: 4,     // outline of the Euler points
  halo: 4,     // paper gap between a marker and the lines behind it
  cross: 9,    // orthocentre arm length
};

const PARAMS = {
  speed: 1,          // preview playback only; recording is always one exact period
  construction: 0.6, // opacity of the altitude lines and the orthocentre cross
  stroke: 1,         // global line-weight multiplier
};

const DEFAULT_LAYERS = {
  altitudes: true, ortho: true, circle: true, ticks: true, seed: true, star: true, text: textEnabled(), math: true,
};

// The follow line takes over the citation slot at the payoff.
// Seconds: [fade in from, full at, fade out from, gone at].
const SEED_CUE = [3, 4, 9.2, 10];
const FOLLOW_CUE = [7, 7.3, 8.7, 9];

const FIT_SAMPLES = 600;

let canvasEl;
let grainPg;

const sim = {
  paused: false,
  playhead: 0,
  layers: { ...DEFAULT_LAYERS },
  frameCost: 0,
};

function textEnabled() {
  const value = urlParam("text");
  return value === null ? SHOW_TEXT : value !== "0";
}

// ================================================================
// GEOMETRY STATE — allocated once, rewritten in place each frame
// ================================================================

const geo = NinePoint.createState();
const fit = { scale: 1, cx: 0, cy: 0 };

// Fixed framing: one scale and offset for the whole period. Refitting per frame would
// cancel the breathing radius and the drifting centre. In an acute triangle the whole
// construction lies within the vertices, except for arcs of the circle.
function fitStage() {
  const probe = NinePoint.createState();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < FIT_SAMPLES; i++) {
    const { V, centre, r } = NinePoint.at(probe, i / FIT_SAMPLES);
    minX = Math.min(minX, V[0].x, V[1].x, V[2].x, centre.x - r);
    maxX = Math.max(maxX, V[0].x, V[1].x, V[2].x, centre.x + r);
    minY = Math.min(minY, V[0].y, V[1].y, V[2].y, centre.y - r);
    maxY = Math.max(maxY, V[0].y, V[1].y, V[2].y, centre.y + r);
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

function setup() {
  canvasEl = createCanvas(W, H).elt;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  grainPg.pixelDensity(1);
  fitStage();
  bakeGrain();
  bindUI();
  updateStaticUI();
  syncControls();
  if (Number.isFinite(fixedFrame)) noLoop();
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

function renderFrame(seedAlpha) {
  background(BG.r, BG.g, BG.b);
  const ctx = drawingContext;
  const L = sim.layers;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (L.circle) fillNinePointCircle(ctx);
  if (seedAlpha > 0) drawCirclesThroughN(ctx, seedAlpha);
  if (L.star) drawHexagram(ctx);
  if (L.ticks) drawTicks(ctx);
  if (L.altitudes) drawAltitudes(ctx);
  lineStyle(ctx, INK, 1, STYLE.triangle);
  strokeTriangle(ctx, geo.V[0], geo.V[1], geo.V[2]);
  if (L.circle) strokeNinePointCircle(ctx);
  if (L.ortho) drawOrthocentre(ctx);
  drawMarkers(ctx);
  if (L.text) drawVertexLabels();
  ctx.restore();
}

// Side midpoints and Euler points lie r from N, so each radius-r circle passes through N.
function drawCirclesThroughN(ctx, alpha) {
  const k = PARAMS.construction;
  const r = fit.scale * geo.r;
  const seeds = [...geo.mid, ...geo.euler];
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.beginPath();
  ctx.rect(STAGE.left, STAGE.top, STAGE.right - STAGE.left, STAGE.bottom - STAGE.top);
  ctx.clip();
  lineStyle(ctx, COBALT, 0.6 * k, 1.1);
  for (const p of seeds) strokeCircle(ctx, sx(p), sy(p), r);

  // Inside the nine-point circle the overlaps darken into petals.
  ctx.beginPath();
  ctx.arc(sx(geo.centre), sy(geo.centre), r, 0, TAU);
  ctx.clip();
  ctx.fillStyle = rgba(COBALT, 0.04);
  lineStyle(ctx, COBALT, 0.85 * k, STYLE.seed);
  for (const p of seeds) {
    ctx.beginPath();
    ctx.arc(sx(p), sy(p), r, 0, TAU);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// The medial and Euler triangles are half-turns of each other about N: a hexagram.
function drawHexagram(ctx) {
  lineStyle(ctx, COBALT, 0.9, STYLE.star);
  strokeTriangle(ctx, ...geo.mid);
  strokeTriangle(ctx, ...geo.euler);
}

// Fixed 30° graduation just outside the circle: a still scale the nine points slide past.
function drawTicks(ctx) {
  const x = sx(geo.centre);
  const y = sy(geo.centre);
  const r = fit.scale * geo.r;
  lineStyle(ctx, INK, 0.5 * PARAMS.construction, 0.9);
  ctx.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    const r1 = r + (i % 3 === 0 ? 20 : 13);
    ctx.moveTo(x + (r + 6) * Math.cos(a), y + (r + 6) * Math.sin(a));
    ctx.lineTo(x + r1 * Math.cos(a), y + r1 * Math.sin(a));
  }
  ctx.stroke();
}

// Each altitude runs from its vertex to the foot; all three cross at the orthocentre.
function drawAltitudes(ctx) {
  lineStyle(ctx, CHARCOAL, PARAMS.construction, STYLE.altitude);
  for (let k = 0; k < 3; k++) strokeSegment(ctx, geo.V[k], geo.foot[k]);
}

// Drawn from N and r = R / 2 only, never from the nine points.
function fillNinePointCircle(ctx) {
  ctx.beginPath();
  ctx.arc(sx(geo.centre), sy(geo.centre), fit.scale * geo.r, 0, TAU);
  ctx.fillStyle = rgba(COBALT, 0.06);
  ctx.fill();
}

function strokeNinePointCircle(ctx) {
  lineStyle(ctx, COBALT, 1, STYLE.circle);
  strokeCircle(ctx, sx(geo.centre), sy(geo.centre), fit.scale * geo.r);
}

function drawOrthocentre(ctx) {
  const x = sx(geo.ortho);
  const y = sy(geo.ortho);
  const d = STYLE.cross;
  lineStyle(ctx, CHARCOAL, Math.min(1, 1.4 * PARAMS.construction), STYLE.altitude);
  ctx.beginPath();
  ctx.moveTo(x - d, y);
  ctx.lineTo(x + d, y);
  ctx.moveTo(x, y - d);
  ctx.lineTo(x, y + d);
  ctx.stroke();
}

// 3 + 3 + 3, one structure per group, all with the same outer radius:
// side midpoints = solid cobalt, altitude feet = solid ink, Euler points = open cobalt ring.
function drawMarker(ctx, group, x, y) {
  const { marker, ring } = STYLE;
  if (group === "mid") dot(ctx, x, y, marker, rgba(COBALT, 1), null, 0);
  else if (group === "foot") dot(ctx, x, y, marker, rgba(INK, 1), null, 0);
  else dot(ctx, x, y, marker - ring / 2, rgba(BG, 1), rgba(COBALT, 1), ring);
}

function drawMarkers(ctx) {
  for (const group of NinePoint.GROUPS) {
    for (const p of geo[group]) dot(ctx, sx(p), sy(p), STYLE.marker + STYLE.halo, rgba(BG, 1), null, 0);
  }
  for (const group of NinePoint.GROUPS) {
    for (const p of geo[group]) drawMarker(ctx, group, sx(p), sy(p));
  }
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

// Place a label at distance `gap` from p, along the direction away from O.
function labelAway(label, p, ox, oy, gap) {
  const x = sx(p);
  const y = sy(p);
  const len = Math.hypot(x - ox, y - oy) || 1;
  text(label, x + gap * (x - ox) / len, y + gap * (y - oy) / len);
}

const VERTEX_LABELS = ["A", "B", "C"];

function drawVertexLabels() {
  const { V } = geo;
  const ox = (sx(V[0]) + sx(V[1]) + sx(V[2])) / 3;
  const oy = (sy(V[0]) + sy(V[1]) + sy(V[2])) / 3;
  noStroke();
  textAlign(CENTER, CENTER);
  setType("Georgia", ITALIC, 26);
  fillColor(INK, 245);
  for (let i = 0; i < 3; i++) labelAway(VERTEX_LABELS[i], V[i], ox, oy, 24);
}

function smoothRamp(v, v0, v1) {
  const x = clamp((v - v0) / (v1 - v0), 0, 1);
  return x * x * (3 - 2 * x);
}

function cueAlpha([in0, in1, out0, out1], seconds) {
  return smoothRamp(seconds, in0, in1) * (1 - smoothRamp(seconds, out0, out1));
}

const TECH_ROWS = [
  ["POINTS", "3 + 3 + 3"],
  ["CENTRE", "(O + H) / 2"],
  ["RADIUS", "R / 2"],
  ["INVARIANT", "|PN| = r"],
];

const LEGEND_ROWS = ["SIDE MIDPOINTS", "ALTITUDE FEET", "EULER POINTS"];

function drawHUD(progress, seedAlpha) {
  noStroke();

  // Header row + top rule.
  setType("monospace", NORMAL, 22);
  textAlign(LEFT, TOP);
  fillColor(INK, 235);
  text("MATHEMATICAL STUDIES", GRID.left, HUD.headerY);
  textAlign(RIGHT, TOP);
  text("NINE-POINT CIRCLE", GRID.right, HUD.headerY);
  hairline(GRID.left, HUD.ruleTopY, GRID.right, HUD.ruleTopY, INK, 200, 1);

  // Lead with the claim, then name the theorem.
  noStroke();
  textAlign(LEFT, TOP);
  setType("Georgia", BOLD, 72);
  fillColor(COBALT, 255);
  text("9 POINTS.", GRID.left - 4, HUD.hookY);
  text("1 CIRCLE.", GRID.left - 4, HUD.hookY + HUD.hookLead);
  setType("monospace", NORMAL, 26);
  fillColor(INK, 235);
  text("NINE-POINT CIRCLE", GRID.left, HUD.titleY);

  // Technical column, keys flush left on column 7, values flush right.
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

  // Loop track.
  const indicatorX = GRID.left + (GRID.right - GRID.left) * progress;
  hairline(GRID.left, HUD.trackY, GRID.right, HUD.trackY, MUTED, 255, 1);
  hairline(GRID.left, HUD.trackY, indicatorX, HUD.trackY, INK, 230, 2);
  noStroke();
  fillColor(COBALT, 255);
  rect(indicatorX - 1, HUD.trackY - 7, 2, 14);
  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 220);
  textAlign(LEFT, TOP);
  text(`t / ${progress.toFixed(2)}`, GRID.left, HUD.readoutY);
  textAlign(RIGHT, TOP);
  const [a, b, c] = NinePoint.interiorAngles(geo);
  text(`A ${a.toFixed(1)}°  B ${b.toFixed(1)}°  C ${c.toFixed(1)}°`, GRID.right + 11, HUD.readoutY); // ° is full-width here

  // Diagonal pair on the stage corners.
  drawRegistrationMark(GRID.right - 14, STAGE.top + 14);
  drawRegistrationMark(GRID.left + 14, STAGE.bottom - 14);

  // Lower band: the payoff with live radii (columns 0–6) + marker legend (columns 7–11).
  hairline(GRID.left, HUD.ruleBottomY, GRID.right, HUD.ruleBottomY, INK, 200, 1);
  noStroke();
  textAlign(LEFT, TOP);
  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 230);
  text("NINE-POINT RADIUS", GRID.left, HUD.formulaY);
  setType("monospace", BOLD, 64);
  fillColor(COBALT, 255);
  text("r = R / 2", GRID.left, HUD.formulaY + 30);
  setType("monospace", NORMAL, 23);
  fillColor(INK, 235);
  text(`r ${fixed(geo.r * fit.scale, 1, 5)}  R ${fixed(geo.R * fit.scale, 1, 5)}`, GRID.left, HUD.formulaY + 99);

  const ctx = drawingContext;
  const x = gridX(7) + STYLE.marker;
  LEGEND_ROWS.forEach((label, i) => {
    const y = HUD.formulaY + 11 + 38 * i;
    drawMarker(ctx, NinePoint.GROUPS[i], x, y);
    noStroke();
    setType("monospace", NORMAL, 22);
    fillColor(INK, 235);
    text(label, x + 30, y - 11);
  });

  // Citation slot, handed to the follow line at the payoff.
  const follow = cueAlpha(FOLLOW_CUE, progress * MAX_DURATION);
  setType("monospace", NORMAL, 22);
  fillColor(CHARCOAL, 200);
  textAlign(RIGHT, TOP);
  text(`${MAX_DURATION} S / ${LOOP} F`, GRID.right, HUD.citationY);
  textAlign(LEFT, TOP);
  fillColor(CHARCOAL, 200 * seedAlpha * clamp(1 - 2 * follow, 0, 1));
  text("6 CIRCLES THROUGH N", GRID.left, HUD.citationY);
  setType("monospace", BOLD, 28);
  fillColor(COBALT, 255 * clamp(2 * follow - 1, 0, 1));
  text("Follow for more math in motion.", GRID.left, HUD.citationY + 8);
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

// ?preview=0…1 freezes one loop position.
const previewParam = urlParam("preview");
let fixedFrame = previewParam === null ? NaN : Number(previewParam) * LOOP;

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

const SLIDERS = {
  speedSlider: ["speed", (v) => `${v.toFixed(2)} ×`],
  constructionSlider: ["construction", (v) => `${(v * 100).toFixed(0)}%`],
  strokeSlider: ["stroke", (v) => `${v.toFixed(2)} ×`],
};

const TOGGLES = {
  showAltitudes: "altitudes",
  showOrtho: "ortho",
  showCircle: "circle",
  showTicks: "ticks",
  showSeed: "seed",
  showStar: "star",
  showText: "text",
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
  onClick("exportBtn", exportAnimation);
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
      syncControls();
    };
  }
}

function isBusy() {
  return recording || exporting;
}

function togglePause() {
  if (isBusy()) return;
  sim.paused = !sim.paused;
  syncControls();
}

function resetSimulator() {
  if (isBusy()) return;
  Object.assign(PARAMS, DEFAULT_PARAMS);
  Object.assign(sim, { paused: false, playhead: 0 });
  Object.assign(sim.layers, DEFAULT_LAYERS);
  syncControls();
}

const CONTROL_IDS = [...Object.keys(SLIDERS), "pauseBtn", "resetBtn", "startBtn", "exportBtn", ...Object.keys(TOGGLES)];

function syncControls() {
  for (const [id, [key, format]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (element) element.value = PARAMS[key];
    setText(id.replace("Slider", "Value"), format(PARAMS[key]));
  }
  setText("pauseBtn", sim.paused ? "Play" : "Pause");
  const math = getElement("math");
  if (math) math.hidden = !sim.layers.math;
  for (const id of CONTROL_IDS) setDisabled(id, isBusy());
  setDisabled("stopBtn", !recording);
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[layer];
  }
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
  setText("residualValue", `${(NinePoint.circleError(geo) * fit.scale).toExponential(1)} px`);
  setText("radiusValue", `r ${(geo.r * fit.scale).toFixed(1)} · R ${(geo.R * fit.scale).toFixed(1)}`);
  setText("costValue", `${sim.frameCost.toFixed(1)} ms CPU · ${frameRate().toFixed(0)} fps`);
}

function updateStaticUI() {
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

function currentFrame() {
  if (exporting) return exportFrame;
  if (recording) return recFrameCount;
  if (Number.isFinite(fixedFrame)) return ((fixedFrame % LOOP) + LOOP) % LOOP;
  const f = sim.playhead;
  if (!sim.paused) sim.playhead = (sim.playhead + deltaTime * FPS / 1000 * PARAMS.speed) % LOOP;
  return f;
}

function renderAt(f) {
  NinePoint.at(geo, f / LOOP);
  const seedAlpha = sim.layers.seed ? cueAlpha(SEED_CUE, f / FPS) : 0;
  renderFrame(seedAlpha);
  image(grainPg, 0, 0);
  drawCornerGuides();
  if (sim.layers.text) drawHUD(f / LOOP, seedAlpha);
}

function draw() {
  // Hold the playhead until the encoder can accept the next exact frame.
  if (recording && recEncoder && recEncoder.encodeQueueSize >= MAX_QUEUED_FRAMES) return;
  const t0 = performance.now();
  renderAt(currentFrame());
  sim.frameCost = 0.9 * sim.frameCost + 0.1 * (performance.now() - t0);
  updateLiveUI();
  if (recording) captureFrame();
}

// Inspection hook: render one exact frame index (used by the verification probes).
function showFrame(f) {
  fixedFrame = f;
  noLoop();
  redraw();
}

function keyReleased() {
  if (key === "h" || key === "H") {
    toggleControls();
    return false;
  }
  if (key === "r" || key === "R") {
    toggleRecording();
    return false;
  }
  if (key === "e" || key === "E") {
    exportAnimation();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`nine_point_circle_${getTimestamp()}`, "png");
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
