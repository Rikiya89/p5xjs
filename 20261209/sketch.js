"use strict";

const W = 1080;
const H = 1920;
const FPS = 60;

// Loop length: 10 s by default. ?sec=8 changes the duration without changing the zoom ratio.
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

// Geometric scale ruler in the left column.
const RULER = {
  x: 112,
  top: 640,
  bottom: 1120,
  tick: 8,
};

// The icosahedral vertex set supports the 12 faces of {5/2, 5}.
// Each vertex normal selects five coplanar neighbours. Taking every second
// neighbour around that plane traces one pentagram.
const PHI = (1 + Math.sqrt(5)) / 2;
const SCALE_FACTOR = 1 / PHI;
const SCHLAFLI = "{5/2, 5}";
const STAR = {
  layers: 6,
  maxLayers: 7,
  rotationPhase: 0.42,
  layerPhase: 0.145,
  surfaceOpacity: 0.045,
  outerStroke: 2.2,
  innerStroke: 1.65,
  hiddenOpacity: 30,
  visibleOpacity: 215,
};

function dot(p, q) {
  return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
}

function cross(p, q) {
  return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
}

function normalize3(p) {
  const length = Math.hypot(...p);
  return p.map((value) => value / length);
}

function subtract(p, q) {
  return p.map((value, i) => value - q[i]);
}

function intersectSegments(a, b, c, d, normal) {
  const r = subtract(b, a);
  const s = subtract(d, c);
  const t = dot(cross(subtract(c, a), s), normal) / dot(cross(r, s), normal);
  return a.map((value, i) => value + t * r[i]);
}

function buildStar() {
  const vertices = [];
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      vertices.push([0, a, b * PHI], [a, b * PHI, 0], [a * PHI, 0, b]);
    }
  }
  const edges = new Map();
  const faces = vertices.map((pole) => {
    const normal = normalize3(pole);
    const ring = vertices.map((_, i) => i).filter((i) => Math.abs(dot(pole, vertices[i]) - PHI) < 1e-10);
    const u = normalize3(cross(normal, vertices[ring[0]]));
    const v = cross(normal, u);
    const angle = (i) => Math.atan2(dot(vertices[i], v), dot(vertices[i], u));
    ring.sort((a, b) => angle(a) - angle(b));

    const pentagram = ring.map((_, i) => ring[(2 * i) % 5]);
    for (let i = 0; i < 5; i++) {
      const from = pentagram[i];
      const to = pentagram[(i + 1) % 5];
      edges.set(Math.min(from, to) * vertices.length + Math.max(from, to), [from, to]);
    }

    // Nonzero winding fill: five star tips and the central pentagon,
    // tessellated once so the winding-two centre doesn't double its opacity.
    const tips = ring.map((i) => vertices[i]);
    const inner = tips.map((tip, i) => intersectSegments(
      tip, tips[(i + 2) % 5], tips[(i + 1) % 5], tips[(i + 4) % 5], normal,
    ));
    const triangles = tips.map((tip, i) => [tip, inner[i], inner[(i + 4) % 5]]);
    for (let i = 1; i < 4; i++) triangles.push([inner[0], inner[i], inner[i + 1]]);
    return { normal, pentagram, triangles };
  });
  return { vertices, faces, edges: [...edges.values()] };
}

const star = buildStar();
const layerScales = Array.from({ length: STAR.maxLayers }, (_, n) => PHI ** -n);
const starRadius = Math.hypot(1, PHI);

// Rotational symmetry axes of the original polyhedron. The recursive
// composition has independent, periodic offsets around the selected axis.
const PRESETS = [
  { key: "c5", label: "C5 VERTEX", order: 5, axis: normalize3([0, 1, PHI]) },
  { key: "c3", label: "C3 FACE", order: 3, axis: normalize3([1, 1, 1]) },
  { key: "c2", label: "C2 EDGE", order: 2, axis: [0, 0, 1] },
];

const MODES = [
  { key: "hybrid", label: "HYBRID" },
  { key: "wire", label: "WIRE" },
  { key: "faces", label: "FACETS" },
];

const PARAMS = {
  depth: STAR.layers,
  twist: STAR.layerPhase,
  opacity: STAR.surfaceOpacity,
  distance: 1,
  tilt: 0.39,
  spinTurns: 1,
  light: 1,
};

const STAGE = {
  left: 216,
  right: GRID.right,
  top: 543,
  bottom: 1264,
  centerY: 920,
  edgePadding: 8,
};
// With orthographic projection, the shell's radius bounds every rotated vertex.
const stageRadius = Math.min(
  (STAGE.right - STAGE.left) / 2,
  STAGE.centerY - STAGE.top,
  STAGE.bottom - STAGE.centerY,
) - STAGE.edgePadding;
const stageFadeStart = stageRadius * 0.94;
const REEL = {
  centerY: 915,
  diameter: 840,
  ladderY: 1350,
  ladderStep: 48,
};
const STYLE = {
  studio: { line: 1, hud: 1, grain: 1 },
  reel: { line: 1.7, hud: 1.5, grain: 0.35 },
};

function style() {
  return sim.layers.reel ? STYLE.reel : STYLE.studio;
}

function preset() {
  return PRESETS[presetIndex];
}

let canvasEl;
let starRenderer;
let grainPg;
let hudPg;
let starShader;
let facetMesh;
let edgeMesh;
let coverFacets;
let coverEdges;
let presetIndex = 0;
let modeIndex = 0;
let loopProgress = 0;
let muxer = null;
let encoder = null;
let isRecording = false;
let isFinalizing = false;
let recFrameCount = 0;

const DEFAULT_LAYERS = { guides: true, notes: true, math: true, reel: false };

const sim = {
  paused: false,
  playhead: 0,
  dragYaw: 0,
  dragTilt: 0,
  layers: { ...DEFAULT_LAYERS },
  frameCost: 0,
};

function setup() {
  setAttributes("antialias", true);
  starRenderer = createCanvas(W, H, WEBGL);
  canvasEl = drawingContext.canvas;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);
  grainPg = createGraphics(W, H);
  hudPg = createGraphics(W, H);
  for (const graphics of [grainPg, hudPg]) graphics.pixelDensity(1);
  applyUrlParams();
  buildMeshes();
  starShader = createShader(STAR_VERTEX, STAR_FRAGMENT);
  bindUI();
  updateStaticUI();
  syncControls();
}

const STAR_VERTEX = `#version 300 es
in vec3 aPosition;
in vec3 aNormal;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
out vec3 vNormal;
out vec3 vEye;

void main() {
  vec4 eye = uModelViewMatrix * vec4(aPosition, 1.0);
  vEye = eye.xyz;
  vNormal = mat3(uModelViewMatrix) * aNormal;
  gl_Position = uProjectionMatrix * eye;
}
`;

const STAR_FRAGMENT = `#version 300 es
precision highp float;
in vec3 vNormal;
in vec3 vEye;
uniform vec3 uFacetTint;
uniform vec3 uLightDirection;
uniform float uLight;
uniform float uOpacity;
out vec4 fragColor;

void main() {
  vec3 normal = normalize(vNormal);
  vec3 view = normalize(-vEye);
  normal *= sign(dot(normal, view));
  float diffuse = max(0.0, dot(normal, normalize(uLightDirection)));
  float highlight = pow(diffuse, 9.0);
  float opacity = uOpacity * clamp(1.0 - uLight * (0.37 * diffuse + 0.20 * highlight), 0.16, 1.0);
  fragColor = vec4(uFacetTint * opacity, opacity);
}
`;

const fit = { scale: 0, tx: 0, ty: 0, distance: 0 };
const facetTint = [COBALT.r / 255, COBALT.g / 255, COBALT.b / 255];
const lightDirection = [-0.5, -0.75, 0.62];
const coverFace = star.faces.find(({ normal }) => dot(normal, PRESETS[0].axis) > 0.999999);
const coverTips = coverFace.pentagram.map((index) => star.vertices[index]);

function fitStage() {
  fit.distance = 3500;
  if (sim.layers.reel) {
    fit.scale = REEL.diameter / (2 * starRadius * PARAMS.distance);
    fit.tx = 0;
    fit.ty = REEL.centerY - H / 2;
    return;
  }
  fit.scale = stageFadeStart / (starRadius * PARAMS.distance);
  fit.tx = (STAGE.left + STAGE.right - W) / 2;
  fit.ty = STAGE.centerY - H / 2;
}

function buildFacetMesh(faces) {
  return buildGeometry(() => {
    noStroke();
    beginShape(TRIANGLES);
    for (const face of faces) {
      normal(...face.normal);
      for (const triangle of face.triangles) {
        for (const point of triangle) vertex(...point);
      }
    }
    endShape();
  });
}

function buildEdgeMesh(edges) {
  return buildGeometry(() => {
    noFill();
    stroke(0);
    beginShape(LINES);
    for (const [a, b] of edges) {
      vertex(...star.vertices[a]);
      vertex(...star.vertices[b]);
    }
    endShape();
  });
}

function buildMeshes() {
  facetMesh = buildFacetMesh(star.faces);
  edgeMesh = buildEdgeMesh(star.edges);
  coverFacets = buildFacetMesh([coverFace]);
  const ring = coverFace.pentagram;
  coverEdges = buildEdgeMesh(ring.map((a, i) => [a, ring[(i + 1) % ring.length]]));
}

function drawFacets(mesh, opacity) {
  noStroke();
  fill(255);
  shader(starShader);
  starShader.setUniform("uFacetTint", facetTint);
  starShader.setUniform("uLightDirection", lightDirection);
  starShader.setUniform("uLight", PARAMS.light);
  starShader.setUniform("uOpacity", opacity);
  model(mesh);
  resetShader();
}

function drawEdges(mesh, ink, weight, alpha) {
  noFill();
  stroke(ink.r, ink.g, ink.b, alpha);
  strokeWeight(weight * style().line);
  model(mesh);
}

function stageEdgeOpacity(points) {
  // The p5 model matrix gives canvas offsets directly in this orthographic view.
  const matrix = starRenderer.uModelMatrix;
  const halfWidth = (STAGE.right - STAGE.left) / 2 - STAGE.edgePadding;
  const roomAbove = STAGE.centerY - STAGE.top - STAGE.edgePadding;
  const roomBelow = STAGE.bottom - STAGE.centerY - STAGE.edgePadding;
  let reach = 0;
  for (const point of points) {
    const [x, y] = matrix.multiplyVec4(...point, 1);
    const dy = y - fit.ty;
    reach = Math.max(reach, Math.abs(x - fit.tx) / halfWidth, dy / roomBelow, -dy / roomAbove);
  }
  return 1 - smoothstep(stageFadeStart / stageRadius, 1, reach);
}

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  const reel = sim.layers.reel;
  const { axis, order } = preset();
  const [ax, ay, az] = axis;
  const motion = loopProgress === 1 ? 0 : loopProgress;
  const theta = TAU * motion;
  const orbit = Math.sin(theta / 2) ** 2;
  const edgeSeconds = Math.min(motion, 1 - motion) * MAX_DURATION;
  const cover = !reel && order === 5 ? 1 - smoothstep(0.3, 1.5, edgeSeconds) : 0;
  const baseRadius = fit.scale * starRadius;
  // Open up the tilted view while keeping the largest continuing shell inside the stage.
  const studioZoom = Math.min(
    1 + 0.2 * smoothstep(0, 1.5, edgeSeconds),
    stageRadius / (baseRadius * PHI ** (loopProgress - 1)),
  );
  const frameScale = reel ? fit.scale : fit.scale * studioZoom;
  // Hold the alternating colors through the orbit, then pass them to the next rung.
  const inkHandoff = smoothstep(0.9, 0.98, loopProgress);
  ortho(-W / 2, W / 2, -H / 2, H / 2, fit.distance * 0.5, fit.distance * 2);
  const free = !isRecording && !Number.isFinite(previewProgress);
  camera(0, 0, fit.distance, 0, 0, 0, 0, 1, 0);
  push();
  translate(fit.tx, fit.ty, 0);
  rotateY((reel ? 0.24 : 0.24 * Math.sin(theta) * orbit) + (free ? sim.dragYaw : 0));
  rotateX(PARAMS.tilt * (reel ? 1 : orbit) + (free ? sim.dragTilt : 0));
  if (!reel) {
    rotateX(Math.atan2(ay, Math.hypot(ax, az)));
    rotateY(-Math.atan2(ax, az));
  }

  const gl = drawingContext;
  const modeKey = MODES[modeIndex].key;
  if (!reel) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(STAGE.left, H - STAGE.bottom, STAGE.right - STAGE.left, STAGE.bottom - STAGE.top);
  }
  // Multiplicative transmission is order-independent at intersections.
  // Each layer uses its own depth prepass to distinguish front and rear
  // edges while its transparent faces transmit the other layers.
  blendMode(MULTIPLY);
  for (let n = 0; n <= PARAMS.depth; n++) {
    // At progress 1, layer n + 1 has exactly the pose and style of layer n at progress 0.
    const level = n - loopProgress;
    const size = PHI ** -level;
    const exitFade = reel
      ? smoothstep(-0.62, -0.08, level)
      : n === 0 ? 1 - smoothstep(0.82, 0.94, loopProgress) : 1;
    const opacity = exitFade * (1 - smoothstep(PARAMS.depth - 1, PARAMS.depth, level));
    if (opacity === 0) continue;
    const accent = n % 2 === 0 ? inkHandoff : 1 - inkHandoff;
    const ink = mixColor(INK, COBALT, accent);
    const facetFade = Math.min(1, size);
    const depthFade = facetFade ** 0.75;
    const weight = reel
      ? STAR.innerStroke + (STAR.outerStroke - STAR.innerStroke) * (1 - smoothstep(0, 1, level))
      : 0.48 + 2.45 * facetFade;
    const spin = reel ? STAR.rotationPhase : PARAMS.spinTurns * Math.sin(theta) * orbit * TAU / order;
    push();
    rotate(spin + level * PARAMS.twist, axis);
    scale(frameScale * size);
    const outgoing = !reel && n === 0;
    if (cover > 0) {
      const coverOpacity = opacity * cover * (outgoing ? stageEdgeOpacity(coverTips) : 1);
      if (coverOpacity > 0) {
        drawLayer(coverFacets, coverEdges, modeKey, ink, weight, coverOpacity, facetFade, depthFade, 0);
      }
    }
    if (cover < 1) {
      const starOpacity = opacity * (1 - cover) * (outgoing ? stageEdgeOpacity(star.vertices) : 1);
      const guides = reel || level <= 0
        ? 1
        : smoothstep(0.5, 1, loopProgress) * (1 - smoothstep(0, 0.5, level));
      if (starOpacity > 0) {
        drawLayer(facetMesh, edgeMesh, modeKey, ink, weight, starOpacity, facetFade, depthFade, guides);
      }
    }
    pop();
  }
  if (!reel) gl.disable(gl.SCISSOR_TEST);
  gl.enable(gl.DEPTH_TEST);
  pop();
}

function drawLayer(facets, edges, mode, ink, weight, opacity, facetFade, depthFade, guides) {
  const gl = drawingContext;
  gl.disable(gl.DEPTH_TEST);
  if (mode !== "wire" && PARAMS.opacity > 0) drawFacets(facets, PARAMS.opacity * opacity * facetFade);
  if (mode === "faces") return;
  const edgeOpacity = opacity * depthFade;
  if (sim.layers.guides && guides > 0) drawEdges(edges, ink, weight, STAR.hiddenOpacity * edgeOpacity * guides);
  gl.enable(gl.DEPTH_TEST);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.colorMask(false, false, false, false);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(1, 2);
  noStroke();
  fill(255);
  model(facets);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.colorMask(true, true, true, true);
  drawEdges(edges, ink, weight, STAR.visibleOpacity * edgeOpacity);
}

function setType(graphics, font, style, size) {
  graphics.textFont(font);
  graphics.textStyle(style);
  graphics.textSize(size);
}

function fillColor(graphics, colorValue, alpha) {
  graphics.fill(colorValue.r, colorValue.g, colorValue.b, alpha);
}

function mixColor(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function smoothstep(start, end, value) {
  const t = clamp((value - start) / (end - start), 0, 1);
  return t * t * (3 - 2 * t);
}

function drawReelHUD(graphics) {
  graphics.noStroke();
  graphics.textAlign(LEFT, TOP);
  setType(graphics, "Georgia", BOLD, 68);
  fillColor(graphics, INK, 255);
  graphics.text("RECURSIVE STRUCTURE", GRID.left, 224);

  setType(graphics, "monospace", BOLD, 136);
  fillColor(graphics, COBALT, 255);
  graphics.text(`×${SCALE_FACTOR.toFixed(3)}`, GRID.left - 8, 302);

  const x = GRID.left + 10;
  const top = REEL.ladderY;
  const step = REEL.ladderStep;
  const rungs = Math.max(2, PARAMS.depth);
  hairline(graphics, x, top, x, top + (rungs - 1) * step, MUTED, 255, 2);
  setType(graphics, "monospace", NORMAL, 40);
  graphics.textAlign(LEFT, CENTER);
  for (let n = 0; n < rungs; n++) {
    const y = top + n * step;
    hairline(graphics, x - 7, y, x + 12, y, INK, 235, 1.5);
    graphics.noStroke();
    fillColor(graphics, INK, 235);
    graphics.text(layerScales[n].toFixed(3), x + 30, y);
  }

  // Hand the marker back to the first rung as the next loop takes over.
  const handoff = smoothstep(0.84, 1, loopProgress);
  fillColor(graphics, COBALT, 255 * (1 - handoff));
  graphics.circle(x, top + loopProgress * step, 22);
  fillColor(graphics, COBALT, 255 * handoff);
  graphics.circle(x, top, 22);
}

function drawScreenFinish() {
  const graphics = hudPg;
  graphics.clear();
  if (!sim.layers.reel) {
    const ctx = graphics.drawingContext;
    const paper = `rgb(${BG.r}, ${BG.g}, ${BG.b})`;
    const clear = `rgba(${BG.r}, ${BG.g}, ${BG.b}, 0)`;
    ctx.save();
    for (const [edge, inside] of [[STAGE.top, STAGE.top + 8], [STAGE.bottom, STAGE.bottom - 8]]) {
      const fade = ctx.createLinearGradient(0, edge, 0, inside);
      fade.addColorStop(0, paper);
      fade.addColorStop(1, clear);
      ctx.fillStyle = fade;
      ctx.fillRect(0, Math.min(edge, inside), W, Math.abs(edge - inside));
    }
    ctx.restore();
  }
  graphics.image(grainPg, 0, 0);
  if (sim.layers.reel) {
    drawReelHUD(graphics);
    compositeHUD(graphics);
    return;
  }
  drawCornerGuides(graphics);
  graphics.noStroke();

  // Header row + top rule.
  setType(graphics, "monospace", NORMAL, 22);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, INK, 235);
  graphics.text("MATHEMATICAL STUDIES / 005", GRID.left, HUD.headerY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text("STELLATION / 005", GRID.right, HUD.headerY);
  hairline(graphics, GRID.left, HUD.ruleTopY, GRID.right, HUD.ruleTopY, INK, 200, 1);

  // Title block, flush left on column 0, subtitle below it.
  setType(graphics, "Georgia", BOLD, 72);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, INK, 250);
  graphics.text("RECURSIVE", GRID.left - 4, HUD.titleY);
  graphics.text("STRUCTURE", GRID.left - 4, HUD.titleY + HUD.titleLead);
  setType(graphics, "monospace", NORMAL, 26);
  fillColor(graphics, INK, 235);
  graphics.text("EACH STAR IS ×0.618 OF THE LAST", GRID.left, HUD.subtitleY);

  // Technical column, flush left on column 7, beside the first title line.
  if (sim.layers.notes) {
    setType(graphics, "monospace", NORMAL, 22);
    fillColor(graphics, INK, 235);
    graphics.text("ICOSAHEDRAL SYMMETRY", gridX(7), HUD.columnY);
    fillColor(graphics, CHARCOAL, 235);
    graphics.text(`RECURSION DEPTH: ${PARAMS.depth}`, gridX(7), HUD.columnY + HUD.columnLead);
  }

  const indicatorX = GRID.left + (GRID.right - GRID.left) * loopProgress;
  hairline(graphics, GRID.left, HUD.trackY, GRID.right, HUD.trackY, MUTED, 255, 1);
  hairline(graphics, GRID.left, HUD.trackY, indicatorX, HUD.trackY, INK, 230, 2);
  graphics.noStroke();
  fillColor(graphics, COBALT, 255);
  graphics.rect(indicatorX - 1, HUD.trackY - 7, 2, 14);
  setType(graphics, "monospace", NORMAL, 22);
  graphics.textAlign(LEFT, TOP);
  fillColor(graphics, CHARCOAL, 220);
  graphics.text(`ZOOM / φ^${loopProgress.toFixed(2)}`, GRID.left, HUD.readoutY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text(`ROTATION / ${preset().label} AXIS`, GRID.right, HUD.readoutY);

  drawScaleRuler(graphics);
  drawRegistrationMark(graphics, GRID.right - 14, STAGE.top);
  drawRegistrationMark(graphics, gridX(0) + 14, HUD.ruleBottomY - 40);

  // Lower band: relation (columns 0–6) + legend (columns 7–11).
  hairline(graphics, GRID.left, HUD.ruleBottomY, GRID.right, HUD.ruleBottomY, INK, 200, 1);
  graphics.noStroke();
  graphics.textAlign(LEFT, TOP);
  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 230);
  graphics.text("SMALL STELLATED DODECAHEDRON", GRID.left, HUD.formulaY);
  setType(graphics, "monospace", BOLD, 64);
  fillColor(graphics, COBALT, 255);
  graphics.text(`×${SCALE_FACTOR.toFixed(3)}`, GRID.left, HUD.formulaY + 30);
  setType(graphics, "monospace", NORMAL, 23);
  fillColor(graphics, INK, 235);
  graphics.text("sₙ = φ⁻ⁿ", GRID.left, HUD.formulaY + 99);

  if (sim.layers.notes) {
    const x = gridX(7);
    hairline(graphics, x, HUD.formulaY + 11, x + 30, HUD.formulaY + 11, INK, 255, 2);
    hairline(graphics, x, HUD.formulaY + 63, x + 30, HUD.formulaY + 63, COBALT, 255, 2.4);
    graphics.noStroke();
    setType(graphics, "monospace", NORMAL, 22);
    fillColor(graphics, INK, 235);
    graphics.text("SCHLÄFLI SYMBOL:", x + 42, HUD.formulaY);
    graphics.text("GOLDEN RATIO:", x + 42, HUD.formulaY + 52);
    fillColor(graphics, CHARCOAL, 200);
    graphics.text(SCHLAFLI, x + 42, HUD.formulaY + 24);
    graphics.text("φ = (1 + √5) / 2", x + 42, HUD.formulaY + 76);
  }

  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 200);
  graphics.textAlign(LEFT, TOP);
  graphics.text("Pₙ = sₙ Rₙ P₀", GRID.left, HUD.citationY);
  graphics.textAlign(RIGHT, TOP);
  graphics.text(`${MAX_DURATION} S / ${LOOP_FRAMES} F`, GRID.right, HUD.citationY);
  compositeHUD(graphics);
}

function hairline(graphics, x0, y0, x1, y1, colorValue, alpha, weight) {
  graphics.stroke(colorValue.r, colorValue.g, colorValue.b, alpha);
  graphics.strokeWeight(weight * style().hud);
  graphics.line(x0, y0, x1, y1);
}

function drawScaleRuler(graphics) {
  const { x, top, bottom, tick } = RULER;
  const spacing = (bottom - top) / STAR.maxLayers;
  const labelX = x + 18;
  hairline(graphics, x, top, x, bottom, MUTED, 210, 1);
  graphics.noStroke();
  setType(graphics, "monospace", NORMAL, 22);
  fillColor(graphics, CHARCOAL, 220);
  graphics.textAlign(LEFT, BOTTOM);
  graphics.text("sₙ", GRID.left, top - 12);
  const rungs = Math.max(2, PARAMS.depth);
  const crossing = smoothstep(0, 1, loopProgress);
  const handoff = smoothstep(0.98 * MAX_DURATION - 0.15, 0.98 * MAX_DURATION, loopProgress * MAX_DURATION);
  for (let n = 0; n < rungs; n++) {
    const y = top + n * spacing;
    const highlight = n === 0 ? 1 - crossing : n === 1 ? crossing : 0;
    const ink = mixColor(INK, COBALT, highlight);
    const resetInk = n === 0 ? COBALT : INK;
    hairline(graphics, x - tick, y, x + tick, y, mixColor(ink, resetInk, handoff), 235, 1.4);
    graphics.noStroke();
    graphics.textAlign(LEFT, CENTER);
    fillColor(graphics, ink, 235 * (1 - handoff));
    graphics.text(layerScales[n].toFixed(3), labelX, y);
    fillColor(graphics, resetInk, 235 * handoff);
    graphics.text(layerScales[n].toFixed(3), labelX, y - (1 - handoff) * spacing);
  }
  graphics.noStroke();
  fillColor(graphics, COBALT, 255 * (1 - handoff));
  graphics.circle(x, top + loopProgress * spacing, 13);
  fillColor(graphics, COBALT, 255 * handoff);
  graphics.circle(x, top, 13);
}

function drawRegistrationMark(graphics, x, y) {
  graphics.noFill();
  graphics.stroke(INK.r, INK.g, INK.b, 170);
  graphics.strokeWeight(0.8 * style().hud);
  graphics.circle(x, y, 14);
  graphics.line(x - 13, y, x + 13, y);
  graphics.line(x, y - 13, x, y + 13);
}

function urlParam(name) {
  return typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get(name)
    : null;
}

const previewParam = urlParam("preview");
const previewProgress = previewParam === null ? NaN : Number(previewParam);

function applyUrlParams() {
  const presetValue = Number(urlParam("preset")) - 1;
  const modeValue = Number(urlParam("mode")) - 1;
  if (PRESETS[presetValue]) presetIndex = presetValue;
  if (MODES[modeValue]) modeIndex = modeValue;
  const reel = urlParam("reel");
  sim.layers.reel = reel !== null && reel !== "0";
  applyLayout();
}

function applyLayout() {
  fitStage();
  bakeGrain();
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
}

const SLIDERS = {
  depthSlider: ["depth", (v) => String(v)],
  twistSlider: ["twist", (v) => `${(v * 180 / Math.PI).toFixed(0)}°`],
  opacitySlider: ["opacity", (v) => `${(v * 100).toFixed(0)}%`],
  distanceSlider: ["distance", (v) => `${v.toFixed(2)} ×`],
  tiltSlider: ["tilt", (v) => `${(v * 180 / Math.PI).toFixed(0)}°`],
  spinSlider: ["spinTurns", (v) => `${(v * 360 / preset().order).toFixed(0)}°`],
  lightSlider: ["light", (v) => v.toFixed(2)],
};

function applyParams() {
  fitStage();
  syncControls();
}

function toggleControls() {
  const controls = getElement("controls");
  controls.hidden = !controls.hidden;
  getElement("openControls").hidden = !controls.hidden;
  getElement(controls.hidden ? "openControls" : "closeControls").focus();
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
  onClick("openControls", toggleControls);
  onClick("closeControls", toggleControls);
  getElement("depthSlider").max = STAR.maxLayers;
  onClick("pauseBtn", togglePause);
  onClick("resetBtn", resetSimulator);
  for (const [id, layer] of Object.entries(TOGGLES)) {
    const element = getElement(id);
    if (element) element.onchange = () => {
      sim.layers[layer] = element.checked;
      if (layer === "reel") applyLayout();
      syncControls();
    };
  }
}

const TOGGLES = {
  showGuides: "guides",
  showNotes: "notes", showMath: "math", showReel: "reel",
};
const DEFAULT_PARAMS = { ...PARAMS };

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
  presetIndex = 0;
  modeIndex = 0;
  Object.assign(sim, { paused: false, playhead: 0, dragYaw: 0, dragTilt: 0 });
  Object.assign(sim.layers, DEFAULT_LAYERS);
  applyLayout();
  syncControls();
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
  if (sim.layers.reel) {
    for (const id of ["spinSlider", "showNotes"]) setDisabled(id, true);
  }
  for (const [id, layer] of Object.entries(TOGGLES)) {
    getElement(id).checked = sim.layers[layer];
  }
  setText("combinatoricsValue", `${star.vertices.length} vertices · ${star.edges.length} edges · ${star.faces.length} faces`);
}

function updateLiveUI() {
  if (frameCount % 6 !== 0 || !sim.layers.math) return;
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
      sim.playhead += deltaTime * FPS / 1000;
    }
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
    toggleControls();
    return false;
  }
  if (key === "r" || key === "R") {
    if (isRecording) stopRecording();
    else startRecording();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`golden_stars_${getTimestamp()}`, "png");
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
    anchor.download = `golden_stars_${getTimestamp()}.mp4`;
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
