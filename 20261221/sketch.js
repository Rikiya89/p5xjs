"use strict";

const W = 1080;
const H = 1920;
const FPS = 60;
const MAX_QUEUED_FRAMES = 4;

// Fixed Reel: 8 s × 60 fps = 480 frames, every frame a pure function of its index.
// TIMELINE is the global declared by tautochrone.js.
const LOOP = TIMELINE.frames;
const MAX_FRAMES = LOOP;
const MAX_DURATION = LOOP / FPS;
const TAU = Math.PI * 2;

// 20261214 MÖBIUS palette: near-black stage, white ink, six accents.
const BG = { r: 3, g: 3, b: 5 };            // #030305
const INK = { r: 255, g: 255, b: 255 };     // #FFFFFF
const CHARCOAL = INK;                       // secondary type = white at lower alpha, as in 20261214
const MUTED = { r: 148, g: 152, b: 162 };   // #9498A2
const COLORS = {
  blue: "#5B9DFF", amber: "#F4B860", mint: "#42D9A5",
  violet: "#A78BFA", coral: "#FF647C", cyan: "#42D9E8",
};
function hexRGB(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map((pair) => parseInt(pair, 16));
  return { r, g, b };
}
// Typographic emphasis (payoff, formula, arrival marks) — 20261214's primary accent.
const ACCENT = hexRGB(COLORS.blue);
// One accent per release, P₁ … P₆; the six colours resolve into one white point.
const PARTICLE_COLORS = ["blue", "amber", "mint", "violet", "coral", "cyan"].map((name) => hexRGB(COLORS[name]));

// Asymmetric 12-column grid: 84 px margins, 54 px columns, 24 px gutters.
const GRID = {
  left: 84,
  right: W - 84,
  colStep: 78,
};

function gridX(column) {
  return GRID.left + GRID.colStep * column;
}

// Editorial hook, stage and formula band — Napoleon's vertical rhythm.
const HUD = {
  headerY: 214,
  ruleTopY: 252,
  hookY: 278,
  hookLead: 76,
  subtitleY: 440,
  trackY: 500,
  readoutY: 516,
  ruleBottomY: 1268,
  formulaY: 1284,
  citationY: 1410,
};

const STAGE = {
  left: GRID.left,
  right: GRID.right,
  top: 556,
  bottom: 1250,
};

// One full arch spans the 912 px measure: 2πa ≤ GRID.right − GRID.left.
const CYC = { a: 145, cx: W / 2, cy: 612 };
const LOWEST = { x: CYC.cx, y: CYC.cy + 2 * CYC.a };

// Space–time strip below the bowl: same x as the bowl, time running down.
const SPACETIME = { top: 960, bottom: 1214 };

const PARTICLE_R = 12;
const LANE_BASE = 24;
const LANE_STEP = 14;
const TICK_DIVISIONS = 8;
const PATH_SAMPLES = 72;

// Editorial rewind 390 → 444: staggered, eased, hollow — not physics.
const RESET = { start: 392, step: 3, dur: 34 };

const PARAMS = {
  speed: 1,          // preview playback only; recording is always the exact 480 frames
  construction: 0.7, // opacity of guides, ticks and the space–time strip
  stroke: 1,         // global line-weight multiplier
};

const DEFAULT_LAYERS = {
  lanes: true, ticks: true, guides: true, spacetime: true, notes: true, math: true,
};

let canvasEl;
let grainPg;

const sim = {
  paused: false,
  playhead: 0,
  layers: { ...DEFAULT_LAYERS },
  frameCost: 0,
};

// ================================================================
// PHYSICS STATE — six releases on one cycloid, one shared clock
// ================================================================

const A = CYC.a;
const T_ARRIVAL = Tautochrone.descentSeconds();          // 4.6 s physical, release → frame 240
const GRAVITY = Tautochrone.gravityFor(A, T_ARRIVAL);    // px / s², so that π√(a/g) = T_ARRIVAL
const OMEGA = Tautochrone.omega(A, GRAVITY);
const SUBSCRIPTS = ["₀", "₁", "₂", "₃", "₄", "₅", "₆", "₇", "₈", "₉"];

const scratch = { x: 0, y: 0 };
const normal = { x: 0, y: 0 };

const particles = Tautochrone.RELEASES.map((sigma, i) => {
  const s0 = 4 * A * sigma;
  const theta0 = Tautochrone.thetaFromArc(A, s0);
  Tautochrone.point(scratch, A, theta0);
  return {
    index: i,
    label: `P${SUBSCRIPTS[i + 1]}`,
    color: PARTICLE_COLORS[i],
    s0,
    theta0,
    x0: CYC.cx + scratch.x,
    y0: CYC.cy + scratch.y,
    // Lowest release on each side rides the lane nearest the curve, so no
    // origin connector ever crosses another trail.
    lane: LANE_BASE + LANE_STEP * (2 - Math.floor(i / 2)),
    s: s0,
    theta: theta0,
    x: 0,
    y: 0,
    tHead: 0,
    solid: 1,
  };
});

const live = {
  f: 0,
  mode: "descent",
  emphasis: 0,
  dim: 1,
  nowAlpha: 1,
  spread: 0,
};

function frameMode(f) {
  if (f >= TIMELINE.arrival && f < TIMELINE.holdEnd) return "hold";
  if (f >= TIMELINE.holdEnd && f < TIMELINE.release) return "reset";
  return "descent";
}

function updateState(f) {
  live.f = f;
  live.mode = frameMode(f);
  const t = live.mode === "descent" ? Tautochrone.descentTime(f) : T_ARRIVAL;
  for (const p of particles) {
    if (live.mode === "reset") {
      // Arc fraction r: 0 at the lowest point → 1 back at the release.
      const x = clamp((f - RESET.start - RESET.step * p.index) / RESET.dur, 0, 1);
      const r = easeCos(x);
      p.s = p.s0 * r;
      p.tHead = Math.acos(r) / OMEGA;
      p.solid = smoothRamp(x, 0.7, 1);
    } else {
      // Exact release-from-rest solution; the hold freezes the arrival instant.
      p.s = Tautochrone.arcAt(p.s0, A, GRAVITY, t);
      p.tHead = t;
      p.solid = 1;
    }
    p.theta = Tautochrone.thetaFromArc(A, p.s);
    Tautochrone.point(scratch, A, p.theta);
    p.x = CYC.cx + scratch.x;
    p.y = CYC.cy + scratch.y;
  }
  live.spread = Math.max(...particles.map((p) => Math.hypot(p.x - LOWEST.x, p.y - LOWEST.y)));

  live.emphasis = f < TIMELINE.arrival ? 0
    : f < TIMELINE.holdEnd ? smoothRamp(f, TIMELINE.arrival, TIMELINE.arrival + 12)
      : 1 - smoothRamp(f, TIMELINE.holdEnd, TIMELINE.holdEnd + 12);
  // Secondary typography steps back while the six close in, returns for the explanation.
  live.dim = f < 180 ? 1
    : f < 196 ? 1 - 0.6 * smoothRamp(f, 180, 196)
      : f < 256 ? 0.4
        : f < 282 ? 0.4 + 0.6 * smoothRamp(f, 256, 282) : 1;
  live.nowAlpha = live.mode === "reset" ? 1 - smoothRamp(f, TIMELINE.holdEnd, TIMELINE.holdEnd + 10)
    : f >= TIMELINE.release ? smoothRamp(f, TIMELINE.release, TIMELINE.release + 8) : 1;
}

function easeCos(x) {
  return 0.5 - 0.5 * Math.cos(Math.PI * x);
}

function smoothRamp(v, v0, v1) {
  const x = clamp((v - v0) / (v1 - v0), 0, 1);
  return x * x * (3 - 2 * x);
}

function easeOutCubic(x) {
  return 1 - (1 - x) ** 3;
}

function easeInOutCubic(x) {
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

function setup() {
  canvasEl = createCanvas(W, H).elt;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  grainPg.pixelDensity(1);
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

function strokeCircle(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
}

function strokeSegment(ctx, x0, y0, x1, y1) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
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

// Point on the cycloid at arc length s, pushed `offset` px along the inward normal.
function lanePoint(out, s, offset) {
  const theta = Tautochrone.thetaFromArc(A, s);
  Tautochrone.point(out, A, theta);
  Tautochrone.inwardNormal(normal, theta);
  out.x = CYC.cx + out.x + offset * normal.x;
  out.y = CYC.cy + out.y + offset * normal.y;
  return out;
}

function arcAtTick(p, k) {
  return Tautochrone.arcAt(p.s0, A, GRAVITY, k * T_ARRIVAL / TICK_DIVISIONS);
}

function timeY(t) {
  return SPACETIME.top + (SPACETIME.bottom - SPACETIME.top) * t / T_ARRIVAL;
}

function worldX(p, t) {
  const theta = Tautochrone.thetaFromArc(A, Tautochrone.arcAt(p.s0, A, GRAVITY, t));
  return CYC.cx + A * (theta + Math.sin(theta));
}

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  const ctx = drawingContext;
  const L = sim.layers;
  ctx.save();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  drawConstruction(ctx);
  if (L.spacetime) drawSpacetime(ctx);
  drawCycloid(ctx);
  if (L.lanes) drawLanes(ctx);
  drawParticles(ctx);
  if (L.notes) drawAnnotations(ctx);
  ctx.restore();
}

// Rolling line, symmetry axis, height guides, gravity — the quiet scaffolding.
function drawConstruction(ctx) {
  const k = PARAMS.construction;
  const L = sim.layers;
  const left = CYC.cx - Math.PI * A;
  const right = CYC.cx + Math.PI * A;

  // Rolling line through both cusps, with end ticks.
  lineStyle(ctx, INK, 0.45 * k, 0.8);
  strokeSegment(ctx, left, CYC.cy, right, CYC.cy);
  strokeSegment(ctx, left, CYC.cy - 8, left, CYC.cy + 8);
  strokeSegment(ctx, right, CYC.cy - 8, right, CYC.cy + 8);

  // Symmetry axis, continuing down as the time axis of the space–time strip.
  lineStyle(ctx, INK, 0.3 * k, 0.8, [2, 5]);
  strokeSegment(ctx, CYC.cx, CYC.cy, CYC.cx, L.spacetime ? SPACETIME.bottom : LOWEST.y);

  if (L.guides) {
    // Each release height carried horizontally to the axis: six distinct levels.
    lineStyle(ctx, MUTED, 0.95 * k, 0.8, [3, 5]);
    for (const p of particles) {
      const dir = Math.sign(CYC.cx - p.x0);
      strokeSegment(ctx, p.x0 + dir * (PARTICLE_R + 6), p.y0, CYC.cx, p.y0);
    }
    lineStyle(ctx, INK, 0.6 * k, 1);
    for (const p of particles) strokeSegment(ctx, CYC.cx - 6, p.y0, CYC.cx + 6, p.y0);
  }

  // Gravity vector above the bowl.
  const gx = CYC.cx;
  const g0 = STAGE.top + 6;
  const g1 = CYC.cy - 14;
  lineStyle(ctx, INK, 0.85, 1.2);
  strokeSegment(ctx, gx, g0, gx, g1);
  ctx.beginPath();
  ctx.moveTo(gx - 5, g1 - 9);
  ctx.lineTo(gx, g1);
  ctx.lineTo(gx + 5, g1 - 9);
  ctx.stroke();

  // Destination: registration cross at the lowest point.
  lineStyle(ctx, INK, 0.85, 1);
  strokeSegment(ctx, LOWEST.x - 22, LOWEST.y, LOWEST.x + 22, LOWEST.y);
  strokeSegment(ctx, LOWEST.x, LOWEST.y - 4, LOWEST.x, LOWEST.y + 22);
}

function drawCycloid(ctx) {
  lineStyle(ctx, INK, 1, 2.6);
  ctx.beginPath();
  const n = 360;
  for (let i = 0; i <= n; i++) {
    const theta = -Math.PI + TAU * i / n;
    Tautochrone.point(scratch, A, theta);
    if (i === 0) ctx.moveTo(CYC.cx + scratch.x, CYC.cy + scratch.y);
    else ctx.lineTo(CYC.cx + scratch.x, CYC.cy + scratch.y);
  }
  ctx.stroke();
}

// Trail = parallel lane from the release to the particle, with a dimension
// tick at each end and an equal-time tick every T/8.
function drawLanes(ctx) {
  const k = PARAMS.construction;
  const e = live.emphasis;
  for (const p of particles) {
    if (Math.abs(p.s0 - p.s) < 0.5) continue;
    const d = p.lane;

    lineStyle(ctx, p.color, 0.85, 1.25);
    ctx.beginPath();
    for (let j = 0; j <= PATH_SAMPLES; j++) {
      lanePoint(scratch, p.s0 + (p.s - p.s0) * j / PATH_SAMPLES, d);
      if (j === 0) ctx.moveTo(scratch.x, scratch.y);
      else ctx.lineTo(scratch.x, scratch.y);
    }
    ctx.stroke();

    // Extension lines from the curve to the lane at both ends.
    lineStyle(ctx, p.color, 0.7, 0.9);
    for (const s of [p.s0, p.s]) {
      const theta = Tautochrone.thetaFromArc(A, s);
      Tautochrone.point(scratch, A, theta);
      Tautochrone.inwardNormal(normal, theta);
      const x = CYC.cx + scratch.x;
      const y = CYC.cy + scratch.y;
      strokeSegment(ctx, x + normal.x * (PARTICLE_R + 4), y + normal.y * (PARTICLE_R + 4), x + normal.x * (d + 5), y + normal.y * (d + 5));
    }

    if (sim.layers.ticks) {
      lineStyle(ctx, p.color, 0.8 * k + 0.2, 1);
      for (let i = 1; i < TICK_DIVISIONS; i++) {
        if (i * T_ARRIVAL / TICK_DIVISIONS > p.tHead + 1e-9) break;
        const s = arcAtTick(p, i);
        const theta = Tautochrone.thetaFromArc(A, s);
        Tautochrone.inwardNormal(normal, theta);
        lanePoint(scratch, s, d);
        strokeSegment(ctx, scratch.x - 5 * normal.x, scratch.y - 5 * normal.y, scratch.x + 5 * normal.x, scratch.y + 5 * normal.y);
      }
    }

    // Arrival: the final T/8 of every journey brightens to full weight in its own colour.
    if (e > 0) {
      const s7 = arcAtTick(p, TICK_DIVISIONS - 1);
      lineStyle(ctx, p.color, e, 2.4);
      ctx.beginPath();
      for (let j = 0; j <= 24; j++) {
        lanePoint(scratch, s7 + (p.s - s7) * j / 24, d);
        if (j === 0) ctx.moveTo(scratch.x, scratch.y);
        else ctx.lineTo(scratch.x, scratch.y);
      }
      ctx.stroke();
    }
  }
}

// World lines x(t) of all six releases: they meet in one point on the line t = T.
function drawSpacetime(ctx) {
  const k = PARAMS.construction;
  const e = live.emphasis;

  // Isochrones every T/8; the first and last are solid.
  for (let i = 0; i <= TICK_DIVISIONS; i++) {
    const y = timeY(i * T_ARRIVAL / TICK_DIVISIONS);
    const edge = i === 0 || i === TICK_DIVISIONS;
    lineStyle(ctx, edge ? INK : MUTED, (edge ? 0.4 : 0.9) * k, 0.8, edge ? null : [3, 5]);
    strokeSegment(ctx, GRID.left, y, GRID.right, y);
  }
  if (e > 0) {
    lineStyle(ctx, INK, e, 1.4);
    strokeSegment(ctx, GRID.left, SPACETIME.bottom, GRID.right, SPACETIME.bottom);
  }

  // Projection from each release down to its world line.
  lineStyle(ctx, INK, 0.35 * k, 0.8, [1, 4]);
  for (const p of particles) strokeSegment(ctx, p.x0, p.y0 + PARTICLE_R + 40, p.x0, SPACETIME.top - 4);

  for (const p of particles) {
    if (p.tHead <= 0) continue;
    lineStyle(ctx, p.color, 0.85, 1.2);
    ctx.beginPath();
    for (let j = 0; j <= PATH_SAMPLES; j++) {
      const t = p.tHead * j / PATH_SAMPLES;
      const x = worldX(p, t);
      if (j === 0) ctx.moveTo(x, timeY(t));
      else ctx.lineTo(x, timeY(t));
    }
    ctx.stroke();
    if (e > 0) {
      const t7 = T_ARRIVAL * (TICK_DIVISIONS - 1) / TICK_DIVISIONS;
      lineStyle(ctx, p.color, e, 2.4);
      ctx.beginPath();
      for (let j = 0; j <= 24; j++) {
        const t = t7 + (p.tHead - t7) * j / 24;
        if (j === 0) ctx.moveTo(worldX(p, t), timeY(t));
        else ctx.lineTo(worldX(p, t), timeY(t));
      }
      ctx.stroke();
    }
  }

  // "Now" line: all six heads always sit on one horizontal.
  if (live.mode !== "reset" && live.nowAlpha > 0) {
    const t = particles[0].tHead;
    const y = timeY(t);
    const arrived = live.mode === "hold";
    lineStyle(ctx, INK, (arrived ? 1 : 0.55) * live.nowAlpha, 1);
    if (!arrived) strokeSegment(ctx, GRID.left, y, GRID.right, y);
    for (const p of particles) {
      dot(ctx, worldX(p, t), y, arrived ? 0 : 4, rgba(p.color, live.nowAlpha), null, 0);
    }
    if (arrived) dot(ctx, CYC.cx, SPACETIME.bottom, 6, rgba(INK, 1), null, 0);
  } else {
    for (const p of particles) dot(ctx, worldX(p, p.tHead), timeY(p.tHead), 3, rgba(p.color, 0.6), null, 0);
  }
}

function drawParticles(ctx) {
  const paper = rgba(BG, 1);
  // Release positions stay as faint open circles.
  for (const p of particles) dot(ctx, p.x0, p.y0, PARTICLE_R + 2, null, rgba(p.color, 0.5), 1.1);

  const f = live.f;
  if (live.mode === "hold" || (live.mode === "reset" && f < TIMELINE.holdEnd + 10)) {
    const fade = live.mode === "hold" ? 1 : 1 - smoothRamp(f, TIMELINE.holdEnd, TIMELINE.holdEnd + 10);
    // Pulse: one thin ring, out and gone within a second.
    const x = (f - TIMELINE.arrival) / 60;
    if (x >= 0 && x < 1) {
      lineStyle(ctx, INK, (1 - x) ** 1.5, 1.6 - 0.8 * x);
      strokeCircle(ctx, LOWEST.x, LOWEST.y, 18 + 132 * easeOutCubic(x));
    }
    lineStyle(ctx, INK, 0.9 * fade, 1.2);
    strokeCircle(ctx, LOWEST.x, LOWEST.y, 22);
    dot(ctx, LOWEST.x, LOWEST.y, 10, rgba(INK, fade), null, 0);
    if (live.mode === "hold") return;
  }

  for (const p of particles) {
    if (p.solid >= 1) {
      dot(ctx, p.x, p.y, PARTICLE_R, rgba(p.color, 1), null, 0);
    } else {
      dot(ctx, p.x, p.y, PARTICLE_R - 1, paper, rgba(p.color, 0.9), 2);
      if (p.solid > 0) dot(ctx, p.x, p.y, PARTICLE_R, rgba(p.color, p.solid), null, 0);
    }
  }
}

// Identifiers, axis and time labels.
function drawAnnotations() {
  const e = live.emphasis;
  noStroke();

  setType("monospace", NORMAL, 22);
  textAlign(CENTER, CENTER);
  for (const p of particles) {
    fillColor(p.color, 235 * live.dim);
    // Outward and down from the release: outside the bowl, clear of the lanes.
    const theta = p.theta0;
    const ox = Math.sin(theta / 2);
    const oy = Math.cos(theta / 2) + 0.8;
    const len = Math.hypot(ox, oy);
    // Clamp inside the grid: the label never crosses the 84 px margins.
    const rawX = p.x0 + 34 * ox / len - 10;
    const lx = clamp(rawX, GRID.left, GRID.right - 24);
    const drop = lx !== rawX ? 8 : 0; // a clamped label slides inboard, so step it clear of the body
    mathText(p.label, lx, p.y0 + 34 * oy / len - 13 + drop, MONO, TYPE_NORMAL, 22);
  }

  setType("Georgia", ITALIC, 26);
  textAlign(LEFT, CENTER);
  fillColor(INK, 245);
  text("g", CYC.cx + 14, (STAGE.top + CYC.cy) / 2);
  text("2a", CYC.cx + 14, CYC.cy + A);

  setType("monospace", NORMAL, 22);
  textAlign(LEFT, TOP);
  if (sim.layers.spacetime) {
    fillColor(CHARCOAL, 220 * live.dim);
    text("t = 0", CYC.cx + 14, SPACETIME.top + 8);
    textAlign(LEFT, TOP);
    if (e > 0) fillColor(ACCENT, 255 * e);
    else fillColor(CHARCOAL, 220 * live.dim);
    text("t = T", CYC.cx + 16, SPACETIME.bottom + 8);
  }
  if (e > 0) {
    fillColor(ACCENT, 255 * e);
    textAlign(RIGHT, CENTER);
    text("t = T", LOWEST.x - 32, LOWEST.y + 26);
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

// Progress through the physical descent, floored so 1.00 appears only at arrival.
function descentReadout(f) {
  const t = Tautochrone.descentTime(f);
  if (frameMode(f) === "hold") return "1.00";
  if (frameMode(f) !== "descent" || t === null) return "0.00";
  return (Math.floor(t / T_ARRIVAL * 100) / 100).toFixed(2);
}

const MONO = "monospace";
const SERIF = "Georgia";
// Literal p5 style values: p5's NORMAL/BOLD globals do not exist until p5 starts.
const TYPE_NORMAL = "normal";
const TYPE_BOLD = "bold";

// A slot holds one line of type. Entries switch at fixed frames with a short
// vertical roll inside a clip — the only typographic motion in the piece.
// Entry 0 starts at frame 0 with no roll and equals the last entry, so the seam is clean.
function slot(x, y, h, align, entries) {
  return { x, y, h, align, entries };
}

function entry(at, textValue, font, style, size, colorValue, alpha, dims, dur = 12) {
  return { at, text: textValue, font, style, size, color: colorValue, alpha, dims, dur };
}

const SLOTS = {
  hook: slot(GRID.left - 4, HUD.hookY + HUD.hookLead, 84, "left", [
    entry(0, "", SERIF, TYPE_BOLD, 72, INK, 250, false),
    entry(90, "1 ARRIVAL TIME.", SERIF, TYPE_BOLD, 72, INK, 250, false, 14),
    entry(240, "SAME TIME.", SERIF, TYPE_BOLD, 72, ACCENT, 255, false, 1),
    entry(398, "", SERIF, TYPE_BOLD, 72, INK, 250, false, 14),
  ]),
  phase: slot(GRID.right, HUD.readoutY, 28, "right", [
    entry(0, "DESCENT / RELEASED FROM REST", MONO, TYPE_NORMAL, 22, CHARCOAL, 220, true),
    entry(240, "ARRIVAL / t = T", MONO, TYPE_NORMAL, 22, ACCENT, 255, false, 1),
    entry(392, "RESET / EDITORIAL", MONO, TYPE_NORMAL, 22, CHARCOAL, 220, false),
    entry(TIMELINE.release, "DESCENT / RELEASED FROM REST", MONO, TYPE_NORMAL, 22, CHARCOAL, 220, true),
  ]),
  label: slot(GRID.left, HUD.formulaY, 30, "left", [
    entry(0, "DESCENT  t / T", MONO, TYPE_NORMAL, 22, CHARCOAL, 230, false),
    entry(240, "ARRIVAL  t / T", MONO, TYPE_NORMAL, 22, ACCENT, 255, false, 1),
    entry(262, "TAUTOCHRONE CURVE", MONO, TYPE_NORMAL, 26, INK, 245, false),
    entry(396, "DESCENT  t / T", MONO, TYPE_NORMAL, 22, CHARCOAL, 230, false),
  ]),
  value: slot(GRID.left, HUD.formulaY + 30, 72, "left", [
    entry(0, descentReadout, MONO, TYPE_BOLD, 64, INK, 250, false),
    entry(240, "1.00", MONO, TYPE_BOLD, 64, ACCENT, 255, false, 1),
    entry(262, "T = π√(a/g)", MONO, TYPE_BOLD, 64, ACCENT, 255, false, 14),
    entry(396, descentReadout, MONO, TYPE_BOLD, 64, INK, 250, false),
  ]),
  note: slot(GRID.left, HUD.formulaY + 99, 28, "left", [
    entry(0, "s(t) = s₀ cos(πt / 2T)", MONO, TYPE_NORMAL, 23, INK, 235, true),
    entry(268, "Independent of starting height.", MONO, TYPE_NORMAL, 23, INK, 245, false),
    entry(400, "s(t) = s₀ cos(πt / 2T)", MONO, TYPE_NORMAL, 23, INK, 235, true),
  ]),
  citation: slot(GRID.left, HUD.citationY, 28, "left", [
    entry(0, "s = 4a sin(θ/2)   ω = √(g/4a)", MONO, TYPE_NORMAL, 22, CHARCOAL, 200, true),
    entry(282, "Follow for more visual math.", MONO, TYPE_NORMAL, 22, INK, 240, false),
    entry(404, "s = 4a sin(θ/2)   ω = √(g/4a)", MONO, TYPE_NORMAL, 22, CHARCOAL, 200, true),
  ]),
};

function paintEntry(s, e, y, f) {
  const value = typeof e.text === "function" ? e.text(f) : e.text;
  if (!value) return;
  fillColor(e.color, e.alpha * (e.dims ? live.dim : 1));
  mathText(value, s.x, y, e.font, e.style, e.size, s.align);
}

// The series monospace draws Greek and √ as full-width glyphs, so math symbols
// are set in Georgia (italic for variables) on the monospace baseline.
const MATH_GLYPHS = /([θπωΔ√]|[₀-₉])/;
const SUBSCRIPT = /[₀-₉]/;
const UPRIGHT_GLYPHS = "Δ√";
const mathRuns = [];

function mathStyle(glyph, style) {
  const bold = style === TYPE_BOLD;
  if (UPRIGHT_GLYPHS.includes(glyph)) return bold ? "bold" : "normal";
  return bold ? "bold italic" : "italic";
}

function mathText(value, x, y, font, style, size, align = "left") {
  setType(font, style, size);
  if (!MATH_GLYPHS.test(value)) {
    textAlign(align === "right" ? RIGHT : LEFT, TOP);
    text(value, x, y);
    return;
  }
  const baseline = y + textAscent();
  mathRuns.length = 0;
  let total = 0;
  for (const part of value.split(MATH_GLYPHS)) {
    if (!part) continue;
    const sub = SUBSCRIPT.test(part);
    const math = !sub && MATH_GLYPHS.test(part);
    const glyph = sub ? String.fromCharCode(part.charCodeAt(0) - 0x2080 + 48) : part;
    if (sub) setType(font, style, size * 0.62);
    else if (math) setType(SERIF, mathStyle(part, style), size);
    else setType(font, style, size);
    const w = textWidth(glyph) + (math ? 0.08 * size : 0);
    mathRuns.push({ part: glyph, math, sub, w });
    total += w;
  }
  let cx = align === "right" ? x - total : x;
  textAlign(LEFT, BASELINE);
  for (const run of mathRuns) {
    if (run.sub) setType(font, style, size * 0.62);
    else if (run.math) setType(SERIF, mathStyle(run.part, style), size);
    else setType(font, style, size);
    text(run.part, cx + (run.math ? 0.04 * size : 0), baseline + (run.sub ? 0.2 * size : 0));
    cx += run.w;
  }
}

function drawSlot(s, f) {
  const list = s.entries;
  let j = 0;
  for (let i = 0; i < list.length; i++) if (f >= list[i].at) j = i;
  const current = list[j];
  const p = j === 0 ? 1 : clamp((f - current.at + 1) / current.dur, 0, 1);
  noStroke();
  if (p >= 1) {
    paintEntry(s, current, s.y, f);
    return;
  }
  const previous = list[j - 1];
  const e = easeInOutCubic(p);
  const ctx = drawingContext;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, s.y - 6, W, s.h + 6);
  ctx.clip();
  paintEntry(s, previous, s.y - e * s.h, f);
  paintEntry(s, current, s.y + (1 - e) * s.h, f);
  ctx.restore();
}

function drawHUD() {
  const f = live.f;
  image(grainPg, 0, 0);
  drawCornerGuides();
  noStroke();

  // Header row + top rule.
  setType(MONO, NORMAL, 22);
  textAlign(LEFT, TOP);
  fillColor(INK, 235);
  text("MATHEMATICAL STUDIES", GRID.left, HUD.headerY);
  textAlign(RIGHT, TOP);
  text("TAUTOCHRONE", GRID.right, HUD.headerY);
  hairline(GRID.left, HUD.ruleTopY, GRID.right, HUD.ruleTopY, INK, 200, 1);

  // Hook: line one is constant, line two rolls 1 ARRIVAL TIME. → SAME TIME.
  noStroke();
  setType(SERIF, BOLD, 72);
  textAlign(LEFT, TOP);
  fillColor(INK, 250);
  text("6 HEIGHTS.", GRID.left - 4, HUD.hookY);
  drawSlot(SLOTS.hook, f);
  setType(MONO, NORMAL, 26);
  textAlign(LEFT, TOP);
  fillColor(INK, 235);
  text("THE GEOMETRY OF EQUAL TIME", GRID.left, HUD.subtitleY);

  // Loop track, arrival marked at its exact midpoint.
  const indicatorX = GRID.left + (GRID.right - GRID.left) * f / LOOP;
  const arrivalX = GRID.left + (GRID.right - GRID.left) * TIMELINE.arrival / LOOP;
  hairline(GRID.left, HUD.trackY, GRID.right, HUD.trackY, MUTED, 255, 1);
  hairline(GRID.left, HUD.trackY, indicatorX, HUD.trackY, INK, 230, 2);
  hairline(arrivalX, HUD.trackY - 5, arrivalX, HUD.trackY + 5, ACCENT, 255, 1.4);
  noStroke();
  fillColor(INK, 255);
  rect(indicatorX - 1, HUD.trackY - 7, 2, 14);
  setType(MONO, NORMAL, 22);
  fillColor(CHARCOAL, 220 * live.dim);
  textAlign(LEFT, TOP);
  text(`LOOP / ${(f / LOOP).toFixed(2)}`, GRID.left, HUD.readoutY);
  drawSlot(SLOTS.phase, f);

  drawRegistrationMark(GRID.right - 14, STAGE.top + 14);
  drawRegistrationMark(GRID.left + 14, STAGE.bottom - 14);

  // Lower band: live descent / formula (columns 0–6) + legend (columns 7–11).
  hairline(GRID.left, HUD.ruleBottomY, GRID.right, HUD.ruleBottomY, INK, 200, 1);
  drawSlot(SLOTS.label, f);
  drawSlot(SLOTS.value, f);
  drawSlot(SLOTS.note, f);

  if (sim.layers.notes) {
    const x = gridX(7);
    const a = live.dim;
    hairline(x, HUD.formulaY + 11, x + 30, HUD.formulaY + 11, INK, 255 * a, 2.6);
    hairline(x, HUD.formulaY + 63, x + 30, HUD.formulaY + 63, INK, 230 * a, 1.25);
    hairline(x + 10, HUD.formulaY + 58, x + 10, HUD.formulaY + 68, INK, 230 * a, 1);
    hairline(x + 20, HUD.formulaY + 58, x + 20, HUD.formulaY + 68, INK, 230 * a, 1);
    noStroke();
    setType(MONO, NORMAL, 22);
    textAlign(LEFT, TOP);
    fillColor(INK, 235 * a);
    text("CYCLOID:", x + 42, HUD.formulaY);
    text("EQUAL-TIME TICKS:", x + 42, HUD.formulaY + 52);
    fillColor(CHARCOAL, 200 * a);
    mathText("x = a(θ + sin θ)", x + 42, HUD.formulaY + 24, MONO, TYPE_NORMAL, 22);
    mathText("Δt = T / 8", x + 42, HUD.formulaY + 76, MONO, TYPE_NORMAL, 22);
  }

  drawSlot(SLOTS.citation, f);
  setType(MONO, NORMAL, 22);
  fillColor(CHARCOAL, 200);
  textAlign(RIGHT, TOP);
  text(`${MAX_DURATION} S / ${LOOP} F`, GRID.right, HUD.citationY);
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

// ?frame=240 freezes the preview on one exact frame; ?preview=0.5 on a loop fraction.
const frameParam = urlParam("frame");
const previewParam = urlParam("preview");
let fixedFrame = frameParam !== null ? Number(frameParam)
  : previewParam !== null ? Number(previewParam) * LOOP : NaN;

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
  showLanes: "lanes",
  showTicks: "ticks",
  showGuides: "guides",
  showSpacetime: "spacetime",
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
  onClick("exportBtn", exportAnimation);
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
      if (!isLooping()) redraw();
    };
  }
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.onchange = () => {
      sim.layers[layer] = element.checked;
      syncControls();
      if (!isLooping()) redraw();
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

const CONTROL_IDS = [...Object.keys(SLIDERS), "pauseBtn", "resetBtn", "exportBtn", ...Object.keys(TOGGLES)];

function syncControls() {
  for (const [id, [key, format]] of Object.entries(SLIDERS)) {
    const element = getElement(id);
    if (element) element.value = PARAMS[key];
    setText(id.replace("Slider", "Value"), format(PARAMS[key]));
  }
  setText("pauseBtn", sim.paused ? "Play" : "Pause");
  const math = getElement("math");
  if (math) math.hidden = !sim.layers.math;
  const busy = isBusy();
  for (const id of CONTROL_IDS) setDisabled(id, busy);
  setDisabled("startBtn", busy);
  setDisabled("stopBtn", !recording);
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.checked = sim.layers[layer];
  }
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
  setText("spreadValue", `${live.spread.toExponential(1)} px from lowest · f ${Math.floor(live.f)}`);
  setText("costValue", `${sim.frameCost.toFixed(1)} ms CPU · ${frameRate().toFixed(0)} fps`);
}

function updateStaticUI() {
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

// Frame index for this draw: export and record are driven by index, never by wall clock.
function currentFrame() {
  if (exporting) return exportFrame;
  if (recording) return recFrameCount;
  if (Number.isFinite(fixedFrame)) return ((fixedFrame % LOOP) + LOOP) % LOOP;
  const f = sim.playhead;
  if (!sim.paused) sim.playhead = (sim.playhead + deltaTime * FPS / 1000 * PARAMS.speed) % LOOP;
  return f;
}

function renderAt(f) {
  updateState(f);
  renderFrame();
  drawHUD();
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
    saveCanvas(`tautochrone_curve_${getTimestamp()}`, "png");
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

// Light specks at very low alpha on the dark stage (20261214's grain).
function bakeGrain() {
  grainPg.clear();
  grainPg.noStroke();
  randomSeed(20261214);
  const subtleCount = Math.floor(W * H * 0.0014);
  for (let i = 0; i < subtleCount; i++) {
    const v = random(110, 200);
    grainPg.fill(v, v, v, random(2, 6));
    grainPg.circle(random(W), random(H), random(0.2, 0.85));
  }
  const brightCount = Math.floor(W * H * 0.00003);
  for (let i = 0; i < brightCount; i++) {
    const v = random(210, 255);
    grainPg.fill(v, v, v, random(10, 30));
    grainPg.circle(random(W), random(H), random(0.4, 1.1));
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

if (typeof window !== "undefined") {
  window.showFrame = showFrame;
  window.tautochroneState = () => ({
    f: live.f,
    mode: live.mode,
    spread: live.spread,
    particles: particles.map((p) => ({ x: p.x, y: p.y, s: p.s, x0: p.x0, y0: p.y0 })),
  });
}
