"use strict";

const W = 1080;
const H = 1920;
const FPS = 60;
const REEL = urlParam("reel") === "1";
const CUT = !REEL && urlParam("cut") !== "0";
const MAX_DURATION = loopSeconds();
const MAX_FRAMES = FPS * MAX_DURATION;
const LOOP_FRAMES = MAX_FRAMES;
const TAU = Math.PI * 2;
const BG = { r: 3, g: 3, b: 5 };
const INK = { r: 255, g: 255, b: 255 };
const MUTED = { r: 148, g: 152, b: 162 };
const COLORS = {
  blue: "#5B9DFF", amber: "#F4B860", mint: "#42D9A5",
  violet: "#A78BFA", coral: "#FF647C", cyan: "#42D9E8",
};
const modeColors = [COLORS.blue, COLORS.amber, COLORS.mint, COLORS.violet, COLORS.cyan];
function channels(hex) {
  return hex.slice(1).match(/../g).map(pair => parseInt(pair, 16));
}
const modeRGB = modeColors.map(channels);
const traceRGB = channels(COLORS.mint);
const contrastRGB = channels(COLORS.amber);
const inkRGB = [INK.r, INK.g, INK.b];
const mutedRGB = [MUTED.r, MUTED.g, MUTED.b];
const axisColors = { T: COLORS.blue, V: COLORS.amber, N: COLORS.coral };
const HUD = {
  safeX: 56,
  rightX: W - 56,
  lowRightX: 920,
  metaY: 282,
  ruleTopY: 316,
  titleY: 330,
  subtitleY: 412,
  phaseY: 458,
  trackY: 492,
  stageTop: 512,
  stageBottom: 1110,
  captionY: 1072,
  ruleDataY: 1124,
  dataRow1Y: 1136,
  dataRow2Y: 1198,
  dataCols: [56, 340, 624],
  ruleCompY: 1262,
  compHeaderY: 1274,
  compFirstBarY: 1310,
  compRowStep: 32,
  ruleBotY: 1440,
};

function loopSeconds() {
  const value = typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("sec")) : NaN;
  return Number.isInteger(value) && value >= 8 && value <= 30 ? value : (REEL || CUT ? 12 : 24);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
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

let canvasEl;
let grainPg;
let staticHudPg;
let hudPg;
let loopProgress = 0;
let forcedLoopProgress = NaN;
let muxer = null;
let encoder = null;
let isRecording = false;
let isFinalizing = false;
let recFrameCount = 0;

function urlParam(name) {
  return typeof window !== "undefined" ? new URLSearchParams(window.location.search).get(name) : null;
}

const previewParam = urlParam("preview");
const previewProgress = previewParam === null ? NaN : Number(previewParam);

const DEFAULT_PARAMS = {
  mode: 1, tour: true, radius: 3, width: 2.5, twists: 1, resolution: 288,
  rotation: 1, speed: 1, distance: 36,
  surface: true, wire: true, boundary: true, frame: false,
};
const PARAMS = { ...DEFAULT_PARAMS };
const sliders = {
  radius: ["Central radius", 2.5, 4, 0.05],
  width: ["Strip width", 0.6, 3.6, 0.05],
  twists: ["Half-twists", 0, 6, 1],
  resolution: ["Mesh segments", 144, 480, 48],
  rotation: ["Camera turns / loop", 0, 3, 1],
  speed: ["Marker cycles / scene", 1, 3, 1],
  distance: ["Camera distance", 23, 60, 1],
};
const modes = ["Tour", "Parametric surface", "Single-sided surface", "Orientation reversal",
  "Continuous boundary", "Topological comparison"];
const sim = { paused: false, playhead: 0, dragYaw: 0, dragTilt: 0, frameCost: 0 };
let band, alternateBand, bandShader;
const state = {};
const view = { focal: H / (2 * Math.tan(0.28)), center: REEL ? 810 : 770 };

const BAND_VERT = `#version 300 es
precision highp float;
precision highp int;
in vec3 aPosition;
in vec3 aNormal;
in vec2 aTexCoord;
uniform vec3 rightAxis, upAxis, eyeAxis;
uniform float distanceToEye, focal, centerY;
uniform vec3 markerCenter;
uniform float markerScale;
uniform int markerKind;
out vec2 uv;
out vec3 normal, position;
void main() {
  mat3 basis = transpose(mat3(rightAxis, upAxis, eyeAxis));
  position = basis * (markerKind == 0 ? aPosition : markerCenter);
  normal = basis * aNormal;
  uv = aTexCoord;
  float d = distanceToEye - position.z;
  gl_Position = vec4(position.x * focal / 540.0,
    position.y * focal / 960.0 + (1.0 - centerY / 960.0) * d,
    1.01 * d - 2.0, d);
  if (markerKind != 0) {
    // A fixed pixel footprint, slightly in front of its own patch of the strip.
    gl_Position.xy += (uv - .5) * markerScale * 32.0 * d / vec2(540.,960.);
    gl_Position.z -= 2.0 * 16.0 / focal;
  }
}`;

const BAND_FRAG = `#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
in vec3 normal, position;
uniform float distanceToEye, trace, strength, widthScale;
uniform vec3 bandRGB, traceRGB;
uniform bool surface, wire, boundary, odd, compare;
uniform int mode, markerKind;
out vec4 color;
void main() {
  if (markerKind != 0) {
    float radius = length(uv - .5) * 32.;
    if (markerKind == 1) {
      if (abs(radius - 14.) > 1.) discard;
      color = vec4(1.);
    } else {
      if (radius > 12.5) discard;
      color = vec4(vec3(1. - smoothstep(8.,9.,radius)),1.);
    }
    return;
  }
  vec3 n = normalize(normal);
  vec3 eye = normalize(vec3(0.,0.,distanceToEye) - position);
  // The two seam normals differ by sign. All shading is invariant under n -> -n.
  float facing = abs(dot(n,eye));
  float diffuse = abs(dot(n,normalize(vec3(-.42,.75,.51))));
  float sheen = pow(abs(dot(n,normalize(vec3(-.25,.45,.86)))), 12.);
  vec3 ink = vec3(1.);
  vec3 pigment = bandRGB / 255.;
  vec3 base = vec3(3.,3.,5.) / 255.;
  float light = .13 + .45 * diffuse + .26 * sheen + .27 * pow(1.-facing,3.);
  vec3 col = mix(base, pigment, light * (.94 + .045 * position.z)) + .16 * sheen;
  // Trim both sides symmetrically so the seam stays closed at every width.
  float across = (uv.y - .5) / max(widthScale, .00001) + .5;
  vec2 grid = vec2(uv.x, across) * vec2(72.,12.);
  vec2 delta = max(fwidth(grid),vec2(.00001));
  vec2 line = (1.-smoothstep(vec2(.05),vec2(.95),abs(fract(grid+.5)-.5)/delta))
            * (1.-smoothstep(vec2(.26),vec2(.85),delta));
  float lattice = wire ? max(line.x,line.y) : 0.;
  float dv = max(fwidth(across),.000001);
  if (across < 0. || across > 1. || widthScale == 0.) discard;
  float edge = min(across,1.-across)/dv;
  float rim = boundary ? 1.-smoothstep(1.3,2.5,edge) : 0.;
  float offset = mode == 2 ? .30 : 0.;
  float path = abs(abs(uv.y-.5)-offset)/dv;
  float lap = uv.x + (uv.y < .5 ? 1. : 0.);
  float highlight = 0.;
  if (mode == 2 || mode == 3) {
    highlight = (1.-smoothstep(.7,1.8,path)) * (mode == 3 || lap <= trace ? 1. : .32);
  }
  if (mode == 4 && boundary && lap <= trace) highlight = 1.-smoothstep(3.,4.5,edge);
  float edgeLight = mode == 4 ? .44 : .93;
  float mark = max(max(lattice * (surface ? .49 : .7),rim * edgeLight),highlight * strength);
  if (!surface && mark < .04) discard;
  vec3 gridColor = mix(pigment, ink, .64);
  vec3 result = mix(surface ? col : base, gridColor, lattice * (surface ? .49 : .7));
  vec3 rimColor = compare && !odd && uv.y < .5 ? traceRGB / 255. : ink;
  result = mix(result, rimColor, rim * edgeLight);
  color = vec4(mix(result, traceRGB / 255., highlight * strength),1.);
}`;

function setup() {
  createCanvas(W, H, WEBGL);
  setAttributes("antialias", true);
  canvasEl = drawingContext.canvas;
  pixelDensity(1);
  frameRate(FPS);
  grainPg = createGraphics(W, H);
  staticHudPg = createGraphics(W, H);
  hudPg = createGraphics(W, H);
  for (const g of [grainPg, staticHudPg, hudPg]) g.pixelDensity(1);
  bandShader = createShader(BAND_VERT, BAND_FRAG);
  bakeGrain();
  bakeStaticHUD();
  bindUI();
  updateStaticUI();
  syncControls();
}

function rebuildBand() {
  if (band) freeGeometry(band);
  if (alternateBand) freeGeometry(alternateBand);
  alternateBand = null;
  band = Mobius.mesh(PARAMS);
}

// The 90-frame opening spans the loop seam. Its final 18 frames in the file
// complete the color transition before playback returns to the first frame.
const SHORT_TOUR = MAX_DURATION === 12 && (CUT || REEL);
const CUT_ENDS = [72, 252, 432, 582, 702];

function shortScene(frame) {
  const end = CUT_ENDS[4];
  if (frame >= end) return (frame - end) / 90;
  if (frame < CUT_ENDS[0]) return (frame + LOOP_FRAMES - end) / 90;
  const index = CUT_ENDS.findIndex(limit => frame < limit);
  const start = CUT_ENDS[index - 1];
  return index + (frame - start) / (CUT_ENDS[index] - start);
}

function animate(p) {
  const frame = Math.floor(p * LOOP_FRAMES + 1e-7) % LOOP_FRAMES;
  let scene = p;
  if (PARAMS.tour) scene = SHORT_TOUR ? shortScene(frame) : (p * 5 + 0.5) % 5;
  const mode = PARAMS.tour ? 1 + Math.floor(scene) : PARAMS.mode;
  const secondsFromCut = SHORT_TOUR ? (frame - CUT_ENDS[4]) / FPS : (p - .9) * MAX_DURATION;
  // Sweep one ruling at u = 0, ending at the start of the off-center path.
  state.sweep = mode === 1 ? smoothstep(0, 1, scene) : 0;
  // Only change topology at the center circle. The last scene already has
  // one half-twist when its color returns to the opening blue.
  const comparison = PARAMS.tour && mode === 5;
  const comparisonSeconds = SHORT_TOUR ? 2 : MAX_DURATION / 5;
  const sinceStart = (scene - 4) * comparisonSeconds;
  const sinceMiddle = sinceStart - comparisonSeconds / 2;
  const transition = Math.min(.32, comparisonSeconds * .2);
  state.widthScale = comparison ? smoothstep(0, transition, Math.abs(sinceMiddle)) : 1;
  if (PARAMS.tour && mode === 4) {
    const boundarySeconds = SHORT_TOUR ? 2.5 : comparisonSeconds;
    state.widthScale = smoothstep(0, Math.min(transition, .06 * boundarySeconds), (4 - scene) * boundarySeconds);
  } else if (comparison) {
    state.widthScale *= smoothstep(0, transition, sinceStart);
  }
  state.accent = modeRGB[mode - 1];
  if (PARAMS.tour && Math.abs(secondsFromCut) < .3) {
    const mix = smoothstep(-.3, .3, secondsFromCut);
    state.accent = modeRGB[4].map((value,i) => value + mix * (modeRGB[0][i] - value));
  }
  if (PARAMS.tour) {
    const twists = comparison && scene < 4.5 ? 2 : 1;
    if (twists !== PARAMS.twists) {
      PARAMS.twists = twists;
      if (!alternateBand) alternateBand = Mobius.mesh(PARAMS);
      [band, alternateBand] = [alternateBand, band];
      getElement("twists").value = twists;
      setText("twistsValue", twists);
    }
  }
  const phase = (scene % 1 * PARAMS.speed) % 1;
  const showFrame = PARAMS.tour ? mode === 3 : PARAMS.frame;
  const needsReturn = mode === 2 || mode === 3 || mode === 4 || (showFrame && PARAMS.twists % 2 === 1);
  const turns = needsReturn ? smoothstep(0, .44, phase) + smoothstep(.5, .94, phase) : phase;
  state.showFrame = showFrame;
  state.mode = mode;
  state.turns = turns;
  state.u = turns * TAU;
  state.strength = 1 - smoothstep(.96, 1, phase);
  const az = .58 - TAU * PARAMS.rotation * p + sim.dragYaw;
  const el = .42 + .075 * Math.sin(TAU * p) + sim.dragTilt;
  const c = Math.cos(az), s = Math.sin(az);
  view.eye = [c * Math.cos(el), s * Math.cos(el), Math.sin(el)];
  view.right = [-s, c, 0];
  view.up = cross(view.eye, view.right);
}

// At fixed u a ruling projects to a line segment. Its endpoints bound the
// whole strip, even when tilted. Reserve space for the marker and captions.
function fittedDistance(mesh) {
  const stride = PARAMS.resolution / 12 + 1;
  const halfHeight = REEL ? 282 : 244;
  let fit = 0;
  function include(vertex) {
    const depth = vertex.dot(...view.eye);
    const dx = Math.abs(vertex.dot(...view.right)) / 460;
    const dy = Math.abs(vertex.dot(...view.up)) / halfHeight;
    fit = Math.max(fit, depth + view.focal * Math.max(dx,dy));
  }
  for (let i = 0; i < mesh.vertices.length; i += stride) {
    include(mesh.vertices[i]);
    include(mesh.vertices[i + stride - 1]);
  }
  return fit * PARAMS.distance / DEFAULT_PARAMS.distance;
}

function renderFrame() {
  if (!band) rebuildBand();
  animate(loopProgress);
  hudPg.clear();
  view.distance = fittedDistance(band);
  if (state.widthScale < 1) {
    if (!alternateBand) alternateBand = Mobius.mesh({ ...PARAMS, twists: 3 - PARAMS.twists });
    const otherDistance = fittedDistance(alternateBand);
    view.distance += (1 - state.widthScale) * Math.max(0, otherDistance - view.distance);
  }
  renderBand(band, state.mode, PARAMS.twists);
}

function renderBand(mesh, mode, twists) {
  background(BG.r, BG.g, BG.b);
  noStroke();
  shader(bandShader);
  bandShader.setUniform("rightAxis", view.right);
  bandShader.setUniform("upAxis", view.up);
  bandShader.setUniform("eyeAxis", view.eye);
  bandShader.setUniform("focal", view.focal);
  bandShader.setUniform("centerY", view.center);
  bandShader.setUniform("distanceToEye", view.distance);
  bandShader.setUniform("mode", mode);
  bandShader.setUniform("bandRGB", state.accent);
  bandShader.setUniform("widthScale", state.widthScale);
  bandShader.setUniform("traceRGB", mode === 2 || mode === 4 ? traceRGB : contrastRGB);
  bandShader.setUniform("odd", twists % 2 === 1);
  bandShader.setUniform("compare", mode === 5);
  bandShader.setUniform("trace", state.turns);
  bandShader.setUniform("strength", state.strength);
  for (const name of ["wire", "surface", "boundary"]) bandShader.setUniform(name, PARAMS[name]);
  bandShader.setUniform("markerKind", 0);
  // Keep close-ups inside the stage, clear of the title and caption.
  const gl = drawingContext;
  const bottom = REEL ? 1110 : 1036;
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(0, H - bottom, W, bottom - HUD.stageTop);
  model(mesh);
  drawMarker(mode);
  gl.disable(gl.SCISSOR_TEST);
  resetShader();
}

function project(point) {
  const scale = view.focal / (view.distance - dot(point, view.eye));
  return [W / 2 + dot(point, view.right) * scale, view.center - dot(point, view.up) * scale];
}

function arrow(g, origin, direction, name, length) {
  const [x,y] = project(origin);
  const [tx,ty] = project(origin.map((v,i) => v + direction[i] * length));
  const angle = Math.atan2(ty-y, tx-x);
  if (Math.hypot(tx-x,ty-y) < 9) return;
  g.push();
  g.translate(tx,ty);
  g.rotate(angle);
  for (const weight of [7,3]) {
    g.stroke(weight === 7 ? 3 : axisColors[name]);
    g.strokeWeight(weight);
    g.line(-Math.hypot(tx-x,ty-y),0,0,0);
    g.line(-10,-5,0,0);
    g.line(-10,5,0,0);
  }
  g.pop();
  g.textAlign(CENTER,CENTER);
  g.textSize(19);
  g.stroke(3);
  g.strokeWeight(4);
  g.fill(axisColors[name]);
  g.text(name,tx+16*Math.cos(angle),ty+16*Math.sin(angle));
}

function drawMarker(mode) {
  const { u, showFrame } = state;
  const { radius, width, twists } = PARAMS;
  const tracing = mode === 2 || mode === 4;
  const opening = mode === 1 && SHORT_TOUR && PARAMS.tour;
  if (!showFrame && !tracing && !opening) return;
  let v = width * (mode === 2 ? .3 : mode === 4 ? .5 : 0);
  if (opening) v = width * (-.5 + .8 * state.sweep);
  v *= state.widthScale;
  const markerScale = opening ? smoothstep(0, .10, state.sweep) : smoothstep(0, .4, state.widthScale);
  bandShader.setUniform("markerScale", markerScale);
  if (tracing) {
    bandShader.setUniform("markerKind", 1);
    bandShader.setUniform("markerCenter", Mobius.point(0,v,radius,twists));
    plane(1,1);
  }
  state.point = Mobius.point(opening ? 0 : u,v,radius,twists);
  state.offset = v;
  bandShader.setUniform("markerKind", 2);
  bandShader.setUniform("markerCenter", state.point);
  plane(1,1);
}

function drawLocalFrame(g) {
  const axes = Mobius.frame(state.u,state.offset,PARAMS.radius,PARAMS.twists);
  arrow(g,state.point,axes.tangent,"T",.64);
  arrow(g,state.point,axes.transverse,"V",.92);
  arrow(g,state.point,axes.normal,"N",.78);
  g.noStroke();
}

function explanation() {
  const {mode, turns} = state;
  const odd = PARAMS.twists % 2;
  if (mode === 2) return ["Follow the white point off the centerline.",
    turns === 2 ? "Two turns · back at the starting point." :
    turns >= 1 ? "At one turn, +v became −v." : "One turn takes +v to −v."];
  if (mode === 3) return ["T follows the circle. V crosses the band. N is normal.",
    turns === 2 ? "After two turns, V and N are restored." :
    turns >= 1 ? "At one turn, V and N both reversed." : "Watch V and N reverse after one turn."];
  if (mode === 4) return ["Both rims belong to one continuous curve.",
    turns === 2 ? "Two turns complete the boundary." :
    turns >= 1 ? "The same curve continues along the other rim." : "The trace starts at v = w/2."];
  if (mode === 5) return [odd ? "Odd half-twists join the rims into one curve." :
    PARAMS.twists ? "Even half-twists preserve two distinct rims." : "Zero twists give a flat annulus, topologically a cylinder.",
    odd ? "(0, v) ≡ (2π, −v) · transverse direction reverses" :
      "(0, v) ≡ (2π, v) · transverse direction returns"];
  return ["Each straight cross-section spans the width w.",
    "As u goes from 0 to 2π, the cross-section turns through nπ."];
}

function drawScreenFinish() {
  const g = hudPg;
  g.image(staticHudPg,0,0);
  g.textFont("monospace");
  g.textStyle(NORMAL);
  if (state.widthScale < .1 && (PARAMS.surface || PARAMS.wire || PARAMS.boundary)) {
    // Keep a continuous centerline visible as the two rims meet.
    g.noFill();
    g.stroke(255, 245 * (1 - smoothstep(0, .1, state.widthScale)));
    g.strokeWeight(3);
    g.beginShape();
    const stride = PARAMS.resolution / 12 + 1;
    for (let i = (stride - 1) / 2; i < band.vertices.length; i += stride) {
      g.vertex(...project(band.vertices[i].array()));
    }
    g.endShape();
    g.noStroke();
  }
  if (state.showFrame) drawLocalFrame(g);
  const { mode, turns } = state;
  const n = PARAMS.twists;
  const odd = n % 2;
  const showMotion = mode !== 1 && mode !== 5;
  const angle = Math.floor(turns * 360) % 360 + "°";
  const revolutions = Math.floor(turns);
  const orientation = odd ? "NON-ORIENTABLE" : "ORIENTABLE";
  const label = "0" + mode + " · " + modes[mode].toUpperCase();
  const [caption, detail] = explanation();
  const equations = ["x = (R + v cos(nu/2)) cos u", "y = (R + v cos(nu/2)) sin u", "z = v sin(nu/2)"];
  const accent = state.accent;
  const textAlpha = 235 * smoothstep(0, .25, state.widthScale);
  function print(value,x,y,size,align = LEFT,tint = inkRGB,alpha = textAlpha) {
    g.fill(...tint,alpha);
    g.textAlign(align,TOP);
    g.textSize(size);
    g.text(value,x,y);
  }
  const y = REEL ? 476 : HUD.phaseY;
  print(label,HUD.safeX,y,22,LEFT,accent,235);
  print("n = " + n + (showMotion ? "  ·  u = " + angle : ""),HUD.rightX,y,22,RIGHT);
  const trackY = REEL ? REEL_HUD.barY : HUD.trackY;
  const end = HUD.safeX + (HUD.rightX-HUD.safeX)*loopProgress;
  const trackAlpha = smoothstep(0,.025,loopProgress) * (1-smoothstep(.975,1,loopProgress));
  g.stroke(255,70);
  g.strokeWeight(1);
  g.line(HUD.safeX,trackY,HUD.rightX,trackY);
  g.stroke(...accent,230*trackAlpha);
  g.strokeWeight(2.4);
  g.line(HUD.safeX,trackY,end,trackY);
  g.noStroke();
  g.fill(255,255*trackAlpha);
  g.circle(end,trackY,8);
  print(caption,W/2,REEL ? 1120 : HUD.captionY-26,24,CENTER);
  print(detail,W/2,REEL ? 1154 : HUD.captionY+8,21,CENTER,mutedRGB);
  if (REEL) {
    print(orientation,HUD.safeX,REEL_HUD.nameY,22,LEFT,accent);
    print("BOUNDARY COMPONENTS " + (odd ? 1 : 2) + (showMotion ? "  ·  REV " + revolutions : ""),HUD.rightX,REEL_HUD.nameY,22,RIGHT);
    equations.forEach((eq,i) => print(eq,HUD.rightX,1266+i*34,22,RIGHT,inkRGB,235));
    g.textFont("Georgia");
    g.textStyle(BOLD);
    print(showMotion ? angle : "n = " + n,HUD.safeX,REEL_HUD.numberY,140,LEFT,accent);
  } else {
    const values = [["ORIENTABILITY",orientation],["BOUNDARY COMPONENTS",odd ? 1 : 2],
      ["EULER CHARACTERISTIC",0],["HALF-TWISTS",n]];
    if (showMotion) values.push(["ANGLE u",angle],["REVOLUTIONS",revolutions]);
    values.forEach(([key,value],i) => {
      const x = HUD.dataCols[i%3];
      const row = i < 3 ? HUD.dataRow1Y : HUD.dataRow2Y;
      print(key,x,row,19,LEFT,mutedRGB,235);
      print(String(value),x,row+26,23,LEFT,i < 2 ? accent : inkRGB,i === 2 ? 235 : textAlpha);
    });
    print("PARAMETRIC SURFACE",HUD.safeX,HUD.compHeaderY,22,LEFT,inkRGB,235);
    print(odd ? "(0, v) ≡ (2π, −v)" : "(0, v) ≡ (2π, v)",HUD.lowRightX,HUD.compHeaderY,22,RIGHT);
    equations.forEach((eq,i) => print(eq,HUD.safeX,HUD.compFirstBarY+i*HUD.compRowStep,22,LEFT,inkRGB,235));
    print("R = "+PARAMS.radius.toFixed(2),HUD.lowRightX,1310,22,RIGHT,mutedRGB,235);
    print("w = "+(PARAMS.width * state.widthScale).toFixed(2),HUD.lowRightX,1342,22,RIGHT,mutedRGB,235);
  }
  compositeHUD(g);
}

function selectMode(mode) {
  PARAMS.tour = mode === 0;
  PARAMS.mode = mode || 1;
  PARAMS.frame = mode === 3;
  if (mode !== 5 && PARAMS.twists !== 1) {
    PARAMS.twists = 1;
    rebuildBand();
  }
  sim.playhead = 0;
  syncControls();
}

function bindUI() {
  getElement("startBtn").onclick = startRecording;
  getElement("stopBtn").onclick = stopRecording;
  getElement("pauseBtn").onclick = togglePause;
  getElement("cameraBtn").onclick = resetCamera;
  getElement("tourBtn").onclick = () => selectMode(PARAMS.tour ? state.mode : 0);
  getElement("resetBtn").onclick = () => {
    Object.assign(PARAMS, DEFAULT_PARAMS);
    sim.paused = false;
    sim.playhead = 0;
    rebuildBand();
    resetCamera();
  };
  getElement("controls").hidden = innerWidth < 760 + innerHeight * W / H;
  getElement("panelBtn").onclick = () => {
    const panel = getElement("controls");
    panel.hidden = !panel.hidden;
  };
  for (const key of ["cut","reel"]) {
    getElement(key+"Btn").onclick = () => {
      const query = new URLSearchParams(location.search);
      if (key === "reel") {
        if (REEL) query.delete("reel");
        else query.set("reel","1");
      } else {
        query.delete("reel");
        if (CUT) query.set("cut","0");
        else query.delete("cut");
      }
      location.search = query.toString();
    };
  }
  modes.slice(1).forEach((name,i) => {
    const button = document.createElement("button");
    button.id = "mode"+(i+1);
    button.textContent = ["Surface","One side","Frame","Boundary","Compare"][i];
    button.title = name;
    button.style.setProperty("--accent",modeColors[i]);
    button.onclick = () => selectMode(i+1);
    getElement("modes").append(button);
  });
  for (const [key,[name,min,max,step]] of Object.entries(sliders)) {
    const label = document.createElement("label");
    label.className = "slider";
    label.innerHTML = name + '<span id="'+key+'Value"></span>';
    const input = document.createElement("input");
    Object.assign(input,{type:"range",min,max,step,id:key});
    input.oninput = () => {
      PARAMS[key] = input.valueAsNumber;
      if (key === "twists") selectMode(5);
      if (["radius","width","twists","resolution"].includes(key)) rebuildBand();
      syncControls();
    };
    label.append(input);
    getElement("sliders").append(label);
  }
  for (const [key,name] of Object.entries({surface:"Surface",wire:"Wireframe",boundary:"Boundary",frame:"Local frame"})) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = key;
    input.onchange = () => {
      const checked = input.checked;
      if (key === "frame" && PARAMS.tour) selectMode(state.mode);
      input.checked = checked;
      PARAMS[key] = input.checked;
    };
    label.append(input,name);
    getElement("toggles").append(label);
  }
}

function syncControls() {
  for (const input of document.querySelectorAll("#sim input, #sim button")) {
    input.disabled = isRecording || isFinalizing;
    if (input.type === "range") {
      input.value = PARAMS[input.id];
      setText(input.id+"Value",input.value);
    }
    if (input.type === "checkbox") input.checked = PARAMS[input.id];
  }
  const active = {tourBtn:PARAMS.tour,cutBtn:CUT,reelBtn:REEL};
  for (let i=1;i<=5;i++) active["mode"+i] = !PARAMS.tour && PARAMS.mode === i;
  for (const [id,on] of Object.entries(active)) getElement(id).classList.toggle("active",on);
  setText("pauseBtn",sim.paused ? "Resume" : "Pause");
}

function togglePause() {
  sim.paused = !sim.paused;
  syncControls();
}

function resetCamera() {
  sim.dragYaw = sim.dragTilt = 0;
  PARAMS.distance = DEFAULT_PARAMS.distance;
  syncControls();
}

function updateLiveUI() {
  if (PARAMS.tour) getElement("frame").checked = state.mode === 3;
  if (frameCount % 15 === 0) setText("costValue",sim.frameCost.toFixed(1));
}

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

function drawCornerGuides(g) {
  g.noFill();
  g.stroke(INK.r, INK.g, INK.b, 85);
  g.strokeWeight(0.8);
  const m = 34;
  const l = 24;
  g.line(m, m, m + l, m); g.line(m, m, m, m + l);
  g.line(W - m, m, W - m - l, m); g.line(W - m, m, W - m, m + l);
  g.line(m, H - m, m + l, H - m); g.line(m, H - m, m, H - m - l);
  g.line(W - m, H - m, W - m - l, H - m); g.line(W - m, H - m, W - m, H - m - l);
}

function bakeStaticHUD() {
  if (REEL) {
    bakeReelStaticHUD();
    return;
  }
  const g = staticHudPg;
  g.clear();
  g.image(grainPg, 0, 0);
  drawCornerGuides(g);

  // Structural hairlines
  g.stroke(INK.r, INK.g, INK.b, 110);
  g.strokeWeight(1);
  g.line(HUD.safeX, HUD.ruleTopY, HUD.rightX, HUD.ruleTopY);
  g.line(HUD.safeX, HUD.ruleDataY, HUD.lowRightX, HUD.ruleDataY);
  g.line(HUD.safeX, HUD.ruleCompY, HUD.lowRightX, HUD.ruleCompY);
  g.line(HUD.safeX, HUD.ruleBotY, HUD.lowRightX, HUD.ruleBotY);

  // Stage corner brackets
  g.stroke(INK.r, INK.g, INK.b, 70);
  const b = 18;
  g.line(HUD.safeX, HUD.stageTop, HUD.safeX + b, HUD.stageTop);
  g.line(HUD.safeX, HUD.stageTop, HUD.safeX, HUD.stageTop + b);
  g.line(HUD.rightX, HUD.stageTop, HUD.rightX - b, HUD.stageTop);
  g.line(HUD.rightX, HUD.stageTop, HUD.rightX, HUD.stageTop + b);
  g.line(HUD.safeX, HUD.stageBottom, HUD.safeX + b, HUD.stageBottom);
  g.line(HUD.safeX, HUD.stageBottom, HUD.safeX, HUD.stageBottom - b);
  g.line(HUD.rightX, HUD.stageBottom, HUD.rightX - b, HUD.stageBottom);
  g.line(HUD.rightX, HUD.stageBottom, HUD.rightX, HUD.stageBottom - b);

  // Upper Meta Bar
  g.noStroke();
  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(22);
  g.fill(INK.r, INK.g, INK.b, 210);
  g.textAlign(RIGHT, TOP);
  g.text("SURFACE TOPOLOGY / ℝ³", HUD.rightX, HUD.metaY);

  // Hero Title (Georgia Bold 72) & Subtitle (monospace 34)
  g.textFont("Georgia");
  g.textStyle(BOLD);
  g.textSize(72);
  g.textAlign(LEFT, TOP);
  g.fill(INK.r, INK.g, INK.b, 250);
  g.text("MÖBIUS", HUD.safeX - 3, HUD.titleY);

  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(32);
  g.fill(INK.r, INK.g, INK.b, 232);
  g.text("THE GEOMETRY OF NON-ORIENTABILITY", HUD.safeX, HUD.subtitleY);

  // Right technical callouts in header
  g.textAlign(RIGHT, TOP);
  g.textSize(22);
  g.fill(INK.r, INK.g, INK.b, 235);
  g.text("u ∈ [0, 2π]", HUD.rightX, HUD.titleY + 6);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230);
  g.text("v ∈ [−w/2, w/2]", HUD.rightX, HUD.titleY + 38);
}

const REEL_HUD = {
  titleY: 318,
  subtitleY: 404,
  ruleTopY: 456,
  captionY: 1150,
  ruleY: 1194,
  nameY: 1212,
  numberY: 1250,
  barY: 1410,
};

function bakeReelStaticHUD() {
  const g = staticHudPg;
  g.clear();
  g.image(grainPg, 0, 0);
  drawCornerGuides(g);

  g.noStroke();
  g.textFont("Georgia");
  g.textStyle(BOLD);
  g.textSize(72);
  g.textAlign(LEFT, TOP);
  g.fill(INK.r, INK.g, INK.b, 250);
  g.text("MÖBIUS", HUD.safeX - 3, REEL_HUD.titleY);

  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(32);
  g.fill(INK.r, INK.g, INK.b, 232);
  g.text("THE GEOMETRY OF NON-ORIENTABILITY", HUD.safeX, REEL_HUD.subtitleY);

  g.textAlign(RIGHT, TOP);
  g.textSize(22);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230);
  g.text("SURFACE TOPOLOGY / ℝ³", HUD.rightX, REEL_HUD.titleY + 8);
  g.fill(INK.r, INK.g, INK.b, 235);
  g.text("χ = 0", HUD.rightX, REEL_HUD.titleY + 40);

  g.stroke(INK.r, INK.g, INK.b, 110);
  g.strokeWeight(1);
  g.line(HUD.safeX, REEL_HUD.ruleTopY, HUD.rightX, REEL_HUD.ruleTopY);
  g.line(HUD.safeX, REEL_HUD.ruleY, HUD.rightX, REEL_HUD.ruleY);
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

function getElement(id) {
  return document.getElementById(id);
}

function setText(id, val) {
  const el = getElement(id);
  if (el) el.textContent = val;
}

function setDisabled(id, disabled) {
  const el = getElement(id);
  if (el) el.disabled = disabled;
}

function setProgress(pct) {
  const el = getElement("progressFill");
  if (el) el.style.width = `${pct.toFixed(1)}%`;
}

function setLoop(p) {
  loopProgress = p;
}

function updateStaticUI() {
  if (CUT) setText("cutBtn", MAX_DURATION + "s Cut");
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

function updateLoopTime() {
  if (!isRecording && Number.isFinite(forcedLoopProgress)) {
    setLoop(clamp(forcedLoopProgress, 0, 0.999999));
  } else if (Number.isFinite(previewProgress) && !isRecording) {
    setLoop(clamp(previewProgress, 0, 0.999999));
  } else if (isRecording) {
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

function mouseDragged(event) {
  if (isRecording || !event || event.target !== canvasEl) return true;
  const touch = typeof TouchEvent !== "undefined" && event instanceof TouchEvent;
  const dx = touch || !Number.isFinite(movedX) ? mouseX - pmouseX : movedX;
  const dy = touch || !Number.isFinite(movedY) ? mouseY - pmouseY : movedY;
  sim.dragYaw += dx * 0.0055;
  sim.dragTilt = clamp(sim.dragTilt + dy * 0.0045, -1, 1);
  return false;
}

function mouseWheel(event) {
  if (isRecording || !event || event.target !== canvasEl) return true;
  const [, min, max] = sliders.distance;
  PARAMS.distance = clamp(PARAMS.distance + event.deltaY * 0.02, min, max);
  syncControls();
  return false;
}

function keyReleased() {
  if (key === "h" || key === "H") {
    const c = getElement("controls");
    const button = getElement("panelBtn");
    c.hidden = button.hidden = !button.hidden;
    return false;
  }
  if (key === "r" || key === "R") {
    if (isRecording) stopRecording();
    else startRecording();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`mobius${REEL ? "_reel" : (CUT ? "_cut_tour" : "")}_${getTimestamp()}`, "png");
    return false;
  }
  if (isRecording || isFinalizing) return true;
  if (key === "p" || key === "P") togglePause();
  if (key === "c" || key === "C") resetCamera();
  if (key >= "1" && key <= "5") selectMode(Number(key));
  return true;
}

// ================================================================
// RECORDING — mp4-muxer + WebCodecs pipeline
// ================================================================

function updateRecordingUI() {
  setText("duration", (recFrameCount / FPS).toFixed(1));
  setText("frameCount", recFrameCount);
  setProgress((recFrameCount / MAX_FRAMES) * 100);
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
      if (isFinalizing) return; // flush() rejects and the finalizer restores controls.
      isRecording = false;
      encoder = null;
      muxer = null;
      setDisabled("startBtn", false);
      setDisabled("stopBtn", true);
      syncControls();
      setStatus("Error", "#f44");
    },
  });
  encoder.configure({
    codec: "avc1.64002A",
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
    anchor.download = `mobius${REEL ? "_reel" : (CUT ? "_cut_tour" : "")}_${getTimestamp()}.mp4`;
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
  const timestamp = Math.round((recFrameCount * 1_000_000) / FPS);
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
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
