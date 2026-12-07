"use strict";

// KEPLER — THE GEOMETRY OF DENSITY
// Interactive 3D sphere packing simulator (SC, BCC, FCC [111], HCP [0001]) in p5.js WEBGL.
// Neo-Swiss × Scientific Editorial × Hyperdimensional Futurism.
// Rendering: custom WebGL2 GLSL sphere/cap shaders with exact plane clipping + 2D composite HUD.

const W = 1080;
const H = 1920;
const FPS = 60;
// ?reel=1 → 10 s Instagram Reel cut: 3 density beats, big-number HUD inside IG safe zones.
const REEL = urlParam("reel") === "1";
// Default → 15 s Reel cut: the full 01–08 tour, time-warped (motion scenes near tour speed, holds faster).
// ?cut=bcc / ?cut=fcc → 15 s single-lattice alt cuts. ?cut=0 → full 24 s tour.
const CUT_KIND = ["bcc", "fcc"].includes(urlParam("cut")) ? urlParam("cut") : "tour";
const CUT = !REEL && urlParam("cut") !== "0";
const MAX_DURATION = loopSeconds();
const MAX_FRAMES = FPS * MAX_DURATION;
const LOOP_FRAMES = MAX_FRAMES;
const TAU = Math.PI * 2;

const KL = window.KeplerLattice;
const { R, DIAMETER, KEPLER_DENSITY, COLORS, RGB, LATTICE_META } = KL;

// Base palette preserved from 20261130/20261207 starter + semantic scientific hues.
const BG = { r: 3, g: 3, b: 5 };
const INK = { r: 255, g: 255, b: 255 };
const MUTED = { r: 148, g: 152, b: 162 };

// Instagram Reels safe layout (1080×1920): all text in y 282–1440 (IG top bar above, caption/audio below);
// lower block ends at lowRightX so the like/comment/share column never covers data.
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

const CAMERA = {
  fov: 0.56,
  near: 0.2,
  far: 150,
  baseAz: 0.58,
  baseEl: 0.34,
  baseDist: 32.5, // pulled back to fit the IG-safe stage (512–1110)
  // Shifts eye & target down in p5 +Y so origin (0,0,0) centers cleanly at stage Y ≈ 780.
  stageShiftY: 2.15,
  // ?reel=1 keeps its own framing (REEL_HUD layout)
  reelDist: 24.5,
  reelShiftY: 1.32,
};

const PARAMS = {
  config: "FCC",         // SC | BCC | FCC | HCP
  colorMode: "config",   // config | layer | analysis
  size: 3,               // 3..5
  revealLayers: 6,       // 1..N
  unitCell: false,
  contacts: false,
  voids: false,
  section: false,
  sectionSweep: 0.0,     // -1..+1
  exploded: 0.0,         // 0..1
  axes: true,
  notes: true,
};

const DEFAULT_PARAMS = { ...PARAMS };

const CONFIG_KEYS = ["SC", "BCC", "FCC", "HCP"];
const COLOR_MODES = ["config", "layer", "analysis"];

function loopSeconds() {
  const value = typeof window !== "undefined" ? Number(new URLSearchParams(window.location.search).get("sec")) : NaN;
  return Number.isInteger(value) && value >= 8 && value <= 30 ? value : (REEL || CUT ? 15 : 24);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp1(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function envelope(p, w) {
  return smoothstep(w[0], w[1], p) * (1 - smoothstep(w[2], w[3], p));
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

// Map right-handed math (X, Y, Z_up) -> p5 WEBGL (X, -Z, Y)
function mathToP5(p) {
  return [p[0], -p[2], p[1]];
}

// ================================================================
// LATTICE CACHE & GEOMETRY
// ================================================================

const LATTICE_CACHE = new Map();

function getLattice(type, size) {
  const key = `${type}_${size}`;
  if (!LATTICE_CACHE.has(key)) {
    const lat = KL.buildLattice(type, size);
    const rep = KL.verifyLattice(lat);
    if (!rep.ok) {
      console.error(`[kepler] Lattice verification failed for ${key}:`, rep);
    }
    LATTICE_CACHE.set(key, { lattice: lat, verification: rep });
  }
  return LATTICE_CACHE.get(key).lattice;
}

let sphereGeo = null;
let diskGeo = null;
let sphereShader = null;

function buildSphereGeometry(latSeg = 26, lonSeg = 40) {
  const g = new p5.Geometry(1, 1);
  g.gid = "kepler-unit-sphere";
  for (let i = 0; i <= latSeg; i++) {
    const theta = (Math.PI * i) / latSeg;
    const st = Math.sin(theta);
    const ct = Math.cos(theta);
    for (let j = 0; j <= lonSeg; j++) {
      const phi = (TAU * j) / lonSeg;
      const nx = st * Math.cos(phi);
      const ny = st * Math.sin(phi);
      const nz = ct;
      g.vertices.push(new p5.Vector(nx, ny, nz));
      g.vertexNormals.push(new p5.Vector(nx, ny, nz));
    }
  }
  for (let i = 0; i < latSeg; i++) {
    for (let j = 0; j < lonSeg; j++) {
      const a = i * (lonSeg + 1) + j;
      const b = a + lonSeg + 1;
      if (i > 0) g.faces.push([a, b, a + 1]);
      if (i < latSeg - 1) g.faces.push([a + 1, b, b + 1]);
    }
  }
  return g;
}

function buildDiskGeometry(segs = 64) {
  const g = new p5.Geometry(1, 1);
  g.gid = "kepler-unit-disk";
  g.vertices.push(new p5.Vector(0, 0, 0));
  g.vertexNormals.push(new p5.Vector(0, 0, 1));
  for (let i = 0; i <= segs; i++) {
    const a = (TAU * i) / segs;
    g.vertices.push(new p5.Vector(Math.cos(a), Math.sin(a), 0));
    g.vertexNormals.push(new p5.Vector(0, 0, 1));
  }
  for (let i = 1; i <= segs; i++) {
    g.faces.push([0, i, i + 1]);
  }
  return g;
}

// ================================================================
// WEBGL2 CUSTOM SHADERS (Phong + Fresnel + Section/Cell Clipping)
// ================================================================

const SPHERE_VERT = `#version 300 es
precision highp float;
precision highp int;

in vec3 aPosition;
in vec3 aNormal;

uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
uniform mat3 uNormalMatrix;

uniform int uIsCap;
uniform vec3 uObjCenter;
uniform float uObjRadius;
uniform vec3 uCapU;
uniform vec3 uCapV;
uniform vec3 uCapNormal;

out vec3 vMathPos;
out vec3 vViewPos;
out vec3 vViewNormal;

void main() {
  vec3 localPos;
  vec3 localNormal;
  if (uIsCap == 1) {
    vMathPos = uObjCenter + (aPosition.x * uCapU + aPosition.y * uCapV) * uObjRadius;
    localPos = vec3(vMathPos.x, -vMathPos.z, vMathPos.y);
    localNormal = vec3(uCapNormal.x, -uCapNormal.z, uCapNormal.y);
  } else {
    vMathPos = uObjCenter + aPosition * uObjRadius;
    localPos = vec3(vMathPos.x, -vMathPos.z, vMathPos.y);
    localNormal = vec3(aNormal.x, -aNormal.z, aNormal.y);
  }
  vec4 viewPos = uModelViewMatrix * vec4(localPos, 1.0);
  vViewPos = viewPos.xyz;
  vViewNormal = normalize(uNormalMatrix * localNormal);
  gl_Position = uProjectionMatrix * viewPos;
}
`;

const SPHERE_FRAG = `#version 300 es
precision highp float;
precision highp int;

in vec3 vMathPos;
in vec3 vViewPos;
in vec3 vViewNormal;

uniform vec3 uColor;
uniform float uAlpha;
uniform float uGhost; // 0 = solid look, 1 = Fresnel ghost (blends analysis transitions)
uniform int uIsCap;
uniform float uHighlight;
uniform vec3 uSectionColor;

uniform int uSectionOn;
uniform vec4 uSectionPlane; // (nx, ny, nz, d) in math coords

uniform int uCellClipOn;
uniform int uNumCellPlanes;
uniform int uSkipPlane;
uniform vec4 uCellPlanes[8];

out vec4 outColor;

void main() {
  if (uSectionOn == 1) {
    float sDist = dot(vMathPos, uSectionPlane.xyz) - uSectionPlane.w;
    if (sDist > 0.0004) discard;
  }

  if (uCellClipOn == 1) {
    for (int k = 0; k < 8; k++) {
      if (k < uNumCellPlanes && k != uSkipPlane) {
        if (dot(vMathPos, uCellPlanes[k].xyz) - uCellPlanes[k].w > 0.0005) discard;
      }
    }
  }

  vec3 N = normalize(vViewNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vViewPos);

  if (uIsCap == 1) {
    // Crisp flat analytical section/cell cap with subtle directional tint
    float ndv = abs(dot(N, V));
    vec3 capCol = mix(uColor * 0.72, uColor * 0.96, 0.35 + 0.65 * ndv);
    if (uHighlight > 0.0) {
      capCol = mix(capCol, uSectionColor, uHighlight * 0.32);
    }
    outColor = vec4(capCol * uAlpha, uAlpha); // p5 WEBGL BLEND expects premultiplied alpha
    return;
  }

  // Scientific studio shading: key light + soft fill + crisp Fresnel rim + subtle depth attenuation
  vec3 L1 = normalize(vec3(-0.55, -0.65, 0.52)); // upper-left front in p5 view space
  vec3 L2 = normalize(vec3(0.62, 0.40, 0.30));   // subtle cool fill
  float diff1 = max(dot(N, L1), 0.0);
  float wrap = max(0.0, (dot(N, L1) + 0.32) / 1.32);
  float diff2 = max(dot(N, L2), 0.0) * 0.22;

  vec3 H1 = normalize(L1 + V);
  float spec = pow(max(dot(N, H1), 0.0), 40.0) * 0.30;

  float fresnel = pow(1.0 - max(dot(N, V), 0.0), 2.5);
  vec3 ambient = uColor * 0.16;
  vec3 lit = ambient + uColor * (0.68 * wrap + 0.24 * diff1 + diff2) + vec3(1.0) * spec;

  // Rim separation so dense 74% spheres remain individually legible
  vec3 rimTint = mix(uColor, vec3(1.0), 0.48);
  lit += rimTint * fresnel * mix(0.38, 0.72, uAlpha < 0.99 ? uGhost : 0.0);

  // Subtle depth attenuation into #030305
  float depthAtten = clamp(1.0 - (-vViewPos.z - 21.5) * 0.08, 0.62, 1.0);
  lit *= depthAtten;

  // Section-cut edge accent
  if (uSectionOn == 1) {
    float edgeDist = abs(dot(vMathPos, uSectionPlane.xyz) - uSectionPlane.w);
    float cutGlow = 1.0 - smoothstep(0.0, 0.035, edgeDist);
    lit = mix(lit, uSectionColor, cutGlow * 0.55);
  }

  float finalAlpha = uAlpha;
  if (uAlpha < 0.99) {
    // Fresnel shell alpha so centers stay transparent while rims define geometry
    finalAlpha = clamp(uAlpha * (0.45 + 0.95 * fresnel), 0.04, 0.88);
  }

  outColor = vec4(lit * finalAlpha, finalAlpha); // premultiplied (p5 blendFunc ONE, ONE_MINUS_SRC_ALPHA)
}
`;

// ================================================================
// 8-SCENE DETERMINISTIC PRESENTATION CHOREOGRAPHY
// ================================================================

const TOUR_SCENES = [
  { from: 0.000, id: 1, label: "01 · SIMPLE CUBIC REVEAL" },
  { from: 0.125, id: 2, label: "02 · SC VOID EXPOSURE" },
  { from: 0.250, id: 3, label: "03 · BODY-CENTERED CUBIC" },
  { from: 0.375, id: 4, label: "04 · CLOSE-PACKED LAYERING" },
  { from: 0.500, id: 5, label: "05 · FCC vs. HCP STACKING" },
  { from: 0.625, id: 6, label: "06 · 12-FOLD COORDINATION" },
  { from: 0.750, id: 7, label: "07 · THE KEPLER LIMIT" },
  { from: 0.875, id: 8, label: "08 · SEAMLESS LOOP RETURN" },
];

const frameState = {
  primaryType: "SC",
  secondaryType: null,
  primaryAlpha: 1,
  secondaryAlpha: 0,
  colorMode: "config",     // config | layer | analysis
  unitCell: false,
  contacts: false,
  voids: false,
  section: false,
  sectionSweep: 0,
  exploded: 0,
  layerCount: 99,
  layerDropIndex: -1,      // layer index currently dropping in
  layerDropZ: 0,           // vertical drop offset in diameters
  layerDropAlpha: 1,       // fade of the dropping layer group (Reel)
  analysisMix: 1,          // 0→1 style blend (colour/alpha/ghost/markers) from mixFromColorMode → colorMode
  mixFromColorMode: "config",
  cellMix: 1,              // 0→1 unit-cell carve: clipping planes slide in from outside the lattice
  sectionMix: 1,           // fade of the section-plane frame & callout
  secondaryLayerCount: 99, // layer limit for the outgoing lattice in a crossfade
  secondaryColorMode: null, // colour mode override for the outgoing lattice
  layerScale: [1, 1, 1, 1, 1, 1], // per-layer sphere radius scale (Reel un-stacking)
  densityValid: true,
  stateTag: "EQUILIBRIUM",
  sceneLabel: TOUR_SCENES[0].label,
  caption1: "",
  caption2: "",
  cam: { az: CAMERA.baseAz, el: CAMERA.baseEl, d: CAMERA.baseDist, lift: 0 },
  reel: { caption: "", numberValue: 0, numberAlpha: 1, barValue: 0, barAlpha: 1, placed: 4, layerTypes: [], lettersAlpha: 0, letterLevel: [1, 1, 1], captionAlpha: 1 },
};

// Tour progress values where the caption text changes; captions dip to 0 there instead of snapping.
// (0/1 is the seamless SC wrap — same caption on both sides, so no dip.)
const CAPTION_CUTS = [0.125, 0.25, 0.285, 0.375, 0.405, 0.5, 0.562, 0.625, 0.75, 0.875, 0.905, 0.96];

function captionFade(p) {
  const cuts = !CUT ? CAPTION_CUTS
    : CUT_KIND === "tour" ? CAPTION_CUTS.map(tourUnwarp)
    : cutBeats().slice(1).map((b) => b.from);
  const width = CUT ? 0.19 / MAX_DURATION : 0.008; // ≈0.19 s dip either side of a text change
  let dist = 1;
  for (const c of cuts) dist = Math.min(dist, Math.abs(p - c));
  return smoothstep(0, width, dist);
}

const SC_ANALYSIS_BLEND = [0.094, 0.16]; // ≈1.6 s at 24 s, straddling the 01 → 02 boundary (out again 0.21–0.25)

function computeSceneState(p) {
  const fs = frameState;
  fs.secondaryType = null;
  fs.primaryAlpha = 1;
  fs.secondaryAlpha = 0;
  fs.unitCell = false;
  fs.contacts = false;
  fs.voids = false;
  fs.section = false;
  fs.sectionSweep = 0;
  fs.exploded = 0;
  fs.layerCount = 99;
  fs.layerDropIndex = -1;
  fs.layerDropZ = 0;
  fs.densityValid = true;
  fs.stateTag = "EQUILIBRIUM";
  fs.analysisMix = 1;
  fs.mixFromColorMode = "config";
  fs.cellMix = 1;
  fs.sectionMix = 1;
  fs.secondaryLayerCount = 99;
  fs.secondaryColorMode = null;
  fs.layerScale.fill(1);

  // Smooth C∞ periodic camera orbit returning identically at p = 0 and p = 1
  fs.cam.az = CAMERA.baseAz + 0.42 * Math.sin(TAU * p);
  fs.cam.el = CAMERA.baseEl + 0.14 * (1 - Math.cos(TAU * p));
  fs.cam.d = CAMERA.baseDist;
  fs.cam.lift = 0;

  let scene = TOUR_SCENES[0];
  for (const s of TOUR_SCENES) if (p >= s.from) scene = s;
  fs.sceneLabel = scene.label;

  if (p < 0.125) {
    // Scene 1: Simple Cubic Reveal (AAA) — calm hold, then ~1 s blend into scene 2's analysis look
    fs.primaryType = "SC";
    fs.colorMode = "config";
    if (p >= SC_ANALYSIS_BLEND[0]) {
      fs.colorMode = "analysis";
      fs.voids = true;
      fs.contacts = true;
      fs.analysisMix = smoothstep(SC_ANALYSIS_BLEND[0], SC_ANALYSIS_BLEND[1], p);
    }
    fs.caption1 = "SIMPLE CUBIC (AAA) · SPHERES STACK DIRECTLY OVERHEAD";
    fs.caption2 = "BASELINE PACKING DENSITY η = π/6 ≈ 52.36%";
  } else if (p < 0.250) {
    // Scene 2: SC Void Exposure
    fs.primaryType = "SC";
    fs.colorMode = "analysis";
    fs.voids = true;
    fs.contacts = true;
    // Blend in across 01 → 02, and back out before 03 so SC → BCC starts from the solid look.
    fs.analysisMix = smoothstep(SC_ANALYSIS_BLEND[0], SC_ANALYSIS_BLEND[1], p) * (1 - smoothstep(0.21, 0.25, p));
    fs.caption1 = "8-COORDINATED CUBIC VOID · RADIUS (√3 − 1)r ≈ 0.732r";
    fs.caption2 = "6 TANGENT NEIGHBORS LEAVE 47.64% EMPTY VOLUME";
  } else if (p < 0.375) {
    // Scene 3: Body-Centered Cubic (transition SC -> BCC, then equilibrium)
    if (p < 0.285) {
      const t = smoothstep(0.250, 0.285, p);
      fs.primaryType = "BCC";
      fs.secondaryType = "SC";
      fs.primaryAlpha = t;
      fs.secondaryAlpha = 1 - t;
      fs.colorMode = "config";
      fs.densityValid = false;
      fs.stateTag = "TRANSITION";
      fs.caption1 = "LATTICE RECONFIGURATION · SC → BCC";
      fs.caption2 = "BODY-CENTER SPHERES ENTER CUBIC HOLLOWS";
    } else {
      fs.primaryType = "BCC";
      // Unit-cell carve (Z = 2) eases in, holds ≈1 s, releases before 04 (amber kept: amber→layer blends via grey)
      fs.colorMode = "config";
      fs.unitCell = true;
      fs.cellMix = smoothstep(0.29, 0.318, p) * (1 - smoothstep(0.355, 0.375, p));
      fs.caption1 = "BODY-CENTERED CUBIC · ABAB SQUARE-OFFSET ALONG [001]";
      fs.caption2 = "8 TANGENT NEIGHBORS · DENSITY RISES TO 68.02%";
    }
  } else if (p < 0.500) {
    // Scene 4: Close-Packed Layering (BCC -> Hexagonal Layer A + dropping Layer B)
    if (p < 0.405) {
      const t = smoothstep(0.375, 0.405, p);
      fs.primaryType = "HCP";
      fs.secondaryType = "BCC";
      fs.primaryAlpha = t;
      fs.secondaryAlpha = 1 - t;
      fs.colorMode = "layer";
      fs.layerCount = 1;            // new lattice: layer A only
      fs.secondaryLayerCount = 99;      // outgoing BCC keeps all layers while it fades
      fs.secondaryColorMode = "config"; // …and its amber
      fs.densityValid = false;
      fs.stateTag = "TRANSITION";
      fs.caption1 = "HEXAGONAL BASAL PLANE · LAYER A";
      fs.caption2 = "EACH SPHERE TOUCHES 6 IN-PLANE NEIGHBORS";
    } else {
      const dropT = smoothstep(0.408, 0.482, p);
      fs.primaryType = "HCP";
      fs.colorMode = "layer";
      fs.layerCount = 2;
      fs.layerDropIndex = 1;
      fs.layerDropZ = (1 - dropT) * 1.1;
      fs.layerScale[1] = smoothstep(0.405, 0.42, p); // grows in instead of popping
      fs.densityValid = false;
      fs.stateTag = dropT < 0.999 ? "ASSEMBLY" : "BILAYER";
      fs.caption1 = "LAYER B SETTLES INTO TRIANGULAR HOLLOW SITES";
      fs.caption2 = "PLANAR GAPS COLLAPSE · 3-FOLD SADDLE NESTING";
    }
  } else if (p < 0.625) {
    // Scene 5: FCC vs. HCP Stacking (ABAB [0001] -> ABCABC [111]); A and B are shared by both lattices
    fs.colorMode = "layer";
    fs.layerCount = 4;
    fs.layerDropIndex = 2;
    if (p < 0.562) {
      fs.primaryType = "HCP";
      const grow = smoothstep(0.5, 0.512, p);
      const dropT = smoothstep(0.502, 0.534, p);
      const lift = smoothstep(0.545, 0.562, p); // HCP's upper A·B lift away before FCC's C·A drop in
      fs.layerDropZ = (1 - dropT) * 1.0 + lift * 1.0;
      fs.layerScale[2] = fs.layerScale[3] = grow * (1 - lift);
      fs.densityValid = dropT >= 0.999 && lift <= 0.001;
      fs.stateTag = fs.densityValid ? "EQUILIBRIUM" : "ASSEMBLY";
      fs.caption1 = "HCP · ABAB STACKING ALONG [0001] (A OVER A)";
      fs.caption2 = "COORDINATION 12 · OPTIMAL DENSITY 74.05%";
    } else {
      fs.primaryType = "FCC";
      const dropT = smoothstep(0.564, 0.596, p);
      fs.layerDropZ = (1 - dropT) * 1.0;
      fs.layerScale[2] = fs.layerScale[3] = smoothstep(0.562, 0.574, p);
      fs.densityValid = dropT >= 0.999;
      fs.stateTag = dropT < 0.999 ? "ASSEMBLY" : "EQUILIBRIUM";
      if (p >= 0.605) {
        // Ease into scene 6's 12-neighbour analysis view
        fs.colorMode = "analysis";
        fs.mixFromColorMode = "layer";
        fs.contacts = true;
        fs.layerCount = 99;
        fs.layerDropIndex = -1;
        fs.layerDropZ = 0;
        fs.analysisMix = smoothstep(0.605, 0.645, p);
      }
      fs.caption1 = "FCC · ABCABC STACKING ALONG [111] (LAYER C HOLLOWS)";
      fs.caption2 = "IDENTICAL LOCAL DENSITY TO HCP · η = π/(3√2) ≈ 74.05%";
    }
  } else if (p < 0.750) {
    // Scene 6: 12-Fold Coordination (FCC Analysis + Contact Network)
    fs.primaryType = "FCC";
    fs.colorMode = "analysis";
    fs.contacts = true;
    fs.mixFromColorMode = p < 0.69 ? "layer" : "config"; // fade in from layer colours, out to config
    fs.analysisMix = smoothstep(0.605, 0.645, p) * (1 - smoothstep(0.725, 0.75, p));
    fs.caption1 = "12-FOLD CUBOCTAHEDRAL COORDINATION (6 + 3 + 3)";
    fs.caption2 = "12 EXACT TANGENT CONTACT POINTS AT MIDPOINT r";
  } else if (p < 0.875) {
    // Scene 7: The Kepler Limit (FCC Unit Cell + Voids + Sweeping Section Plane)
    fs.primaryType = "FCC";
    fs.colorMode = "config";
    fs.unitCell = true;
    fs.cellMix = smoothstep(0.75, 0.775, p);
    fs.voids = p < 0.812;
    fs.analysisMix = smoothstep(0.765, 0.78, p) * (1 - smoothstep(0.798, 0.812, p)); // void markers
    fs.section = p >= 0.805 && p < 0.872;
    if (fs.section) {
      // Plane enters from outside the cell, cuts down, and leaves again — no instant clipping
      const u = (p - 0.805) / (0.872 - 0.805);
      fs.sectionSweep = 1.0 - 1.25 * Math.sin(Math.PI * u);
      fs.sectionMix = smoothstep(0.805, 0.815, p) * (1 - smoothstep(0.862, 0.872, p));
    }
    fs.caption1 = "CONVENTIONAL FCC CUBE ON [111] · Z = 8×(1/8) + 6×(1/2) = 4";
    fs.caption2 = "KEPLER LIMIT η_max = π/(3√2) ≈ 74.05% · 25.95% VOID";
  } else {
    // Scene 8: Seamless Loop Return (FCC -> SC)
    if (p < 0.905) {
      fs.primaryType = "FCC";
      fs.colorMode = "config";
      fs.unitCell = true;
      fs.cellMix = 1 - smoothstep(0.878, 0.905, p); // release the cell before the crossfade
      fs.caption1 = "PERIODIC OPTIMALITY CONFIRMED BY HALES (1998/2005)";
      fs.caption2 = "NO PACKING IN ℝ³ EXCEEDS π/(3√2) ≈ 74.048%";
    } else if (p < 0.960) {
      const t = smoothstep(0.905, 0.960, p);
      fs.primaryType = "SC";
      fs.secondaryType = "FCC";
      fs.primaryAlpha = t;
      fs.secondaryAlpha = 1 - t;
      fs.colorMode = "config";
      fs.densityValid = false;
      fs.stateTag = "TRANSITION";
      fs.caption1 = "RETURNING TO SIMPLE CUBIC BASELINE (52.36%)";
      fs.caption2 = "FROM 6-FOLD CUBIC TO 12-FOLD CLOSE PACKING";
    } else {
      fs.primaryType = "SC";
      fs.colorMode = "config";
      fs.caption1 = "SIMPLE CUBIC (AAA) · SPHERES STACK DIRECTLY OVERHEAD";
      fs.caption2 = "BASELINE PACKING DENSITY η = π/6 ≈ 52.36%";
    }
  }

  // While a layer is in the air the stack is taller: ease the camera back and up so it stays in the IG-safe stage.
  // Drops start at full height, so pre-ramp the pull-back just before each one (otherwise the camera snaps).
  let camZ = fs.layerDropZ;
  if (p >= 0.385 && p < 0.405) camZ = 1.1 * smoothstep(0.385, 0.405, p);
  else if (p >= 0.488 && p < 0.5) camZ = 1.0 * smoothstep(0.488, 0.5, p);
  if (camZ > 0) {
    fs.cam.d *= 1 + 0.26 * camZ;
    fs.cam.lift = 0.3 * camZ * DIAMETER;
  }
}

// ================================================================
// REEL CUT (?reel=1) — 3 density beats, hero 12-neighbour shell at the wrap
// ================================================================

// One simulation: FCC close-packed layers A → B → C, slow. Hero (full stack) holds across the wrap.
const REEL_LAYERS = 3;
const REEL_BEATS = [
  { from: 0.00, to: 0.30, kind: "hero" },
  { from: 0.30, to: 0.43, kind: "clear" },
  { from: 0.43, to: 0.61, kind: "drop", layer: 1, caption: "B FALLS INTO THE HOLLOWS OF A" },
  { from: 0.61, to: 0.78, kind: "drop", layer: 2, caption: "C TAKES THE OTHER HOLLOWS" },
  { from: 0.78, to: 1.00, kind: "hero" },
];
const REEL_DROP_PORTION = 0.62; // ≈1.6 s falling, 1 s resting at 15 s
const REEL_FADE = 0.03;         // caption cross-fade at each beat edge (0.45 s at 15 s)
const REEL_DROP_HEIGHT = 1.15;  // start height in sphere diameters

function computeTourState(p) {
  if (REEL) computeReelState(p);
  else if (CUT && CUT_KIND === "tour") computeTourCutState(p);
  else if (CUT) (CUT_KIND === "fcc" ? computeCutFccState : computeCutBccState)(p);
  else computeSceneState(p);
}

function computeReelState(p) {
  const fs = frameState;
  fs.primaryType = "FCC";
  fs.secondaryType = null;
  fs.primaryAlpha = 1;
  fs.secondaryAlpha = 0;
  fs.colorMode = "layer";
  fs.unitCell = false;
  fs.contacts = false;
  fs.voids = false;
  fs.section = false;
  fs.sectionSweep = 0;
  fs.exploded = 0;
  fs.layerCount = REEL_LAYERS;
  fs.layerDropIndex = -1;
  fs.layerDropZ = 0;
  fs.layerDropAlpha = 1;
  fs.densityValid = true;
  fs.stateTag = "EQUILIBRIUM";
  fs.layerScale.fill(1);
  fs.analysisMix = 1;
  fs.mixFromColorMode = "config";
  fs.cellMix = 1;
  fs.sectionMix = 1;
  fs.secondaryLayerCount = 99;
  fs.secondaryColorMode = null;
  fs.reel.letterLevel.fill(1);

  // Near-static, high camera so the hollows stay readable; integer-k drift keeps the loop seamless.
  fs.cam.az = CAMERA.baseAz + 0.14 * Math.sin(TAU * p);
  fs.cam.el = 0.62 + 0.04 * (1 - Math.cos(TAU * p));
  fs.cam.d = CAMERA.reelDist * 0.9;
  fs.cam.lift = 0;

  let beat = REEL_BEATS[0];
  for (const b of REEL_BEATS) if (p >= b.from) beat = b;
  const local = (p - beat.from) / (beat.to - beat.from);
  const reel = fs.reel;
  reel.barAlpha = 1;

  if (beat.kind === "hero") {
    const lock = beat.from > 0;
    reel.lettersAlpha = lock ? 1 - smoothstep(0.04, 0.16, local) : 0;
    reel.numberAlpha = lock ? smoothstep(0.16, 0.30, local) : 1;
    reel.barValue = KEPLER_DENSITY * (lock ? smoothstep(0.16, 0.45, local) : 1);
    reel.placed = REEL_LAYERS;
    reel.caption = "A B C A B C …  THE TIGHTEST STACK";
  } else if (beat.kind === "clear") {
    // Reverse un-stacking: C shrinks away, then B — opaque, no translucent ghosts.
    const sC = 1 - smoothstep(0.20, 0.62, local);
    const sB = 1 - smoothstep(0.45, 0.88, local);
    fs.layerScale[1] = sB;
    fs.layerScale[2] = sC;
    fs.densityValid = false;
    reel.numberAlpha = 1 - smoothstep(0, 0.12, local);
    reel.lettersAlpha = smoothstep(0.12, 0.24, local);
    reel.barValue = KEPLER_DENSITY;
    reel.barAlpha = 1 - smoothstep(0, 0.16, local);
    reel.letterLevel[1] = sB;
    reel.letterLevel[2] = sC;
    reel.placed = 1;
    reel.caption = "BACK TO ONE FLAT LAYER: A";
  } else {
    const fall = clamp(local / REEL_DROP_PORTION, 0, 1);
    const ease = smoothstep(0, 1, fall); // gentle start and soft landing
    fs.layerCount = beat.layer + 1;
    fs.layerDropIndex = beat.layer;
    fs.layerDropZ = (1 - ease) * REEL_DROP_HEIGHT;
    fs.layerScale[beat.layer] = smoothstep(0, 0.3, fall); // grows in opaque (reverse of the un-stack)
    reel.letterLevel.fill(0);
    reel.letterLevel[beat.layer] = smoothstep(0, 0.3, fall);
    fs.densityValid = false;
    reel.numberAlpha = 0;
    reel.lettersAlpha = 1;
    reel.barValue = 0;
    reel.placed = beat.layer;
    reel.caption = beat.caption;
  }
  const fadeIn = beat.from === 0 ? 1 : smoothstep(0, REEL_FADE, p - beat.from);
  const fadeOut = beat.to === 1 ? 1 : smoothstep(0, REEL_FADE, beat.to - p);
  reel.captionAlpha = fadeIn * fadeOut;
  reel.numberValue = KEPLER_DENSITY;
  reel.layerTypes = REEL_LAYER_TYPES;
  fs.sceneLabel = "FCC";
  fs.caption1 = reel.caption;
  fs.caption2 = "";
}

// ================================================================
// 15 s TOUR CUT (default) — 6 of the 8 tour scenes at ≈ tour speed (02 voids + 06 coordination skipped)
// ================================================================

// Tour-progress segments played back to back. Skips sit where both sides render the same state;
// the one colour change (FCC layer colours → configuration green, replacing scene 06) gets its own blend.
const TOUR_CUT_SEGMENTS = [
  { p0: 0.000, p1: 0.094, sec: 2.0 },  // 01 SC (skip 02: SC looks identical at 0.094 and 0.25)
  { p0: 0.250, p1: 0.375, sec: 2.9 },  // 03 SC → BCC, unit-cell carve
  { p0: 0.375, p1: 0.500, sec: 2.5 },  // 04 layer A, B drops
  { p0: 0.500, p1: 0.6049, sec: 2.5 }, // 05 HCP vs FCC drops (stop before 06's analysis fade)
  { p0: 0.6049, p1: 0.6049, sec: 0.5, blend: true }, // layer colours → config, then jump to 07 (same look)
  { p0: 0.750, p1: 0.875, sec: 2.6 },  // 07 Kepler limit cell + voids + section
  { p0: 0.875, p1: 1.000, sec: 2.0 },  // 08 return to SC
];
const TOUR_CUT_LABELS = { 1: 1, 3: 2, 4: 3, 5: 4, 7: 5, 8: 6 };
const TOUR_CUT_Q = (() => {
  const total = TOUR_CUT_SEGMENTS.reduce((a, s) => a + s.sec, 0);
  const q = [0];
  for (const s of TOUR_CUT_SEGMENTS) q.push(q[q.length - 1] + s.sec / total);
  return q;
})();

function tourCutSegment(q) {
  for (let i = 0; i < TOUR_CUT_SEGMENTS.length; i++) {
    if (q < TOUR_CUT_Q[i + 1] || i === TOUR_CUT_SEGMENTS.length - 1) {
      const seg = TOUR_CUT_SEGMENTS[i];
      const u = clamp((q - TOUR_CUT_Q[i]) / (TOUR_CUT_Q[i + 1] - TOUR_CUT_Q[i]), 0, 1);
      return { seg, u, p: seg.p0 + (seg.p1 - seg.p0) * u };
    }
  }
}

// Tour caption cut p → cut time q (cuts inside a skipped range land on the following segment start)
function tourUnwarp(p) {
  for (let i = 0; i < TOUR_CUT_SEGMENTS.length; i++) {
    const s = TOUR_CUT_SEGMENTS[i];
    if (s.blend) continue;
    if (p < s.p0) return TOUR_CUT_Q[i];
    if (p <= s.p1) return TOUR_CUT_Q[i] + (p - s.p0) / (s.p1 - s.p0) * (TOUR_CUT_Q[i + 1] - TOUR_CUT_Q[i]);
  }
  return 1;
}

function computeTourCutState(q) {
  const { seg, u, p } = tourCutSegment(q);
  computeSceneState(p);
  const fs = frameState;
  if (seg.blend) {
    fs.colorMode = "config";
    fs.mixFromColorMode = "layer";
    fs.analysisMix = smoothstep(0, 1, u);
  }
  const scene = TOUR_SCENES.find((sc) => fs.sceneLabel === sc.label);
  if (scene && TOUR_CUT_LABELS[scene.id]) {
    fs.sceneLabel = `0${TOUR_CUT_LABELS[scene.id]}${scene.label.slice(2)}`;
  }
  // Camera orbit runs on real time (uniform speed), so skipped tour ranges never jump the view
  fs.cam.az = CAMERA.baseAz + 0.42 * Math.sin(TAU * q);
  fs.cam.el = CAMERA.baseEl + 0.14 * (1 - Math.cos(TAU * q));
}

// ================================================================
// SINGLE-LATTICE CUTS (?cut=bcc / ?cut=fcc) — the tour's close-packing build as one 15 s loop, tour HUD unchanged
// ================================================================

function cutBeats() {
  return CUT_KIND === "fcc" ? CUT_FCC_BEATS : CUT_BCC_BEATS;
}

// BCC: carved conventional cell (Z = 2) holds across the wrap → open to the lattice →
// 8 tangent neighbours → carve back in. Camera leans in on the cell while it is carved.
const CUT_BCC_BEATS = [
  { from: 0.00, to: 0.28, kind: "cell" },
  { from: 0.28, to: 0.44, kind: "open" },
  { from: 0.44, to: 0.66, kind: "contacts" },
  { from: 0.66, to: 0.80, kind: "carve" },
  { from: 0.80, to: 1.00, kind: "cell" },
];
const CUT_CELL_ZOOM = 0.5;
const BCC_CELL_CENTER = (() => {
  const b = KL.buildLattice("BCC", 3).unitCell;
  return [0, 1, 2].map((i) => b.vertices.reduce((s, v) => s + v[i], 0) / b.vertices.length);
})(); // fraction of camera distance removed while the cell is fully carved

function computeCutBccState(p) {
  const fs = frameState;
  resetCutState();
  fs.primaryType = "BCC";
  fs.colorMode = "config";

  let beat = CUT_BCC_BEATS[0];
  for (const b of CUT_BCC_BEATS) if (p >= b.from) beat = b;
  const local = (p - beat.from) / (beat.to - beat.from);
  let zoom = 0; // 1 = leaning in on the cell; leads the open and trails the carve so the full lattice always fits

  if (beat.kind === "cell") {
    fs.unitCell = true;
    fs.cellMix = 1;
    zoom = 1;
    fs.sceneLabel = "BODY-CENTERED CUBIC · UNIT CELL";
    fs.caption1 = "8 × 1/8 CORNERS + 1 CENTER = 2 SPHERES PER CELL";
    fs.caption2 = "a = 4r / √3 · DENSITY √3·π / 8 ≈ 68.02%";
  } else if (beat.kind === "open") {
    fs.unitCell = true;
    zoom = 1 - smoothstep(0, 0.4, local);
    fs.cellMix = 1 - smoothstep(0.4, 0.9, local);
    fs.sceneLabel = "STEP 1 · REPEAT THE CELL";
    fs.caption1 = "THE CELL TILES SPACE · ABAB SQUARE-OFFSET ALONG [001]";
    fs.caption2 = "EVERY SPHERE IS A CORNER OR A BODY CENTER";
  } else if (beat.kind === "contacts") {
    fs.colorMode = "analysis";
    fs.mixFromColorMode = "config";
    fs.contacts = true;
    fs.analysisMix = smoothstep(0.04, 0.3, local) * (1 - smoothstep(0.72, 0.96, local));
    fs.sceneLabel = "STEP 2 · 8 TANGENT NEIGHBORS";
    fs.caption1 = "EACH SPHERE TOUCHES 8 OTHERS ALONG THE BODY DIAGONALS";
    fs.caption2 = "SIMPLE CUBIC HAS 6 · CLOSE PACKING HAS 12";
  } else {
    fs.unitCell = true;
    fs.cellMix = smoothstep(0.1, 0.55, local);
    zoom = smoothstep(0.6, 1, local);
    fs.sceneLabel = "STEP 3 · CARVE ONE CELL";
    fs.caption1 = "SLICE THE LATTICE ON THE CUBE FACES";
    fs.caption2 = "CORNERS KEEP 1/8 · THE CENTER STAYS WHOLE";
  }

  fs.cam.az = CAMERA.baseAz + 0.42 * Math.sin(TAU * p);
  fs.cam.el = CAMERA.baseEl + 0.14 * (1 - Math.cos(TAU * p));
  const carve = zoom;
  fs.cam.d = CAMERA.baseDist * (1 - CUT_CELL_ZOOM * carve);
  fs.cam.lift = CAMERA.stageShiftY * CUT_CELL_ZOOM * carve; // stage shift ∝ distance keeps the screen position fixed
  fs.cam.focus = BCC_CELL_CENTER.map((v) => v * carve);
}

function resetCutState() {
  const fs = frameState;
  fs.secondaryType = null;
  fs.primaryAlpha = 1;
  fs.secondaryAlpha = 0;
  fs.unitCell = false;
  fs.contacts = false;
  fs.voids = false;
  fs.section = false;
  fs.sectionSweep = 0;
  fs.exploded = 0;
  fs.layerCount = 99;
  fs.layerDropIndex = -1;
  fs.layerDropZ = 0;
  fs.layerDropAlpha = 1;
  fs.densityValid = true;
  fs.stateTag = "EQUILIBRIUM";
  fs.layerScale.fill(1);
  fs.analysisMix = 1;
  fs.mixFromColorMode = "config";
  fs.cellMix = 1;
  fs.sectionMix = 1;
  fs.secondaryLayerCount = 99;
  fs.secondaryColorMode = null;
}

// FCC: hero (full stack) holds across the wrap, so frame 0 is the payoff.
const CUT_FCC_BEATS = [
  { from: 0.00, to: 0.30, kind: "hero" },
  { from: 0.30, to: 0.43, kind: "clear" },
  { from: 0.43, to: 0.61, kind: "drop", layer: 1 },
  { from: 0.61, to: 0.78, kind: "drop", layer: 2 },
  { from: 0.78, to: 1.00, kind: "hero" },
];
const CUT_DROP_PORTION = 0.62; // ≈1.7 s fall, ≈1 s rest
const CUT_DROP_HEIGHT = 1.0;   // tour drop height: keeps the airborne stack inside the stage

function computeCutFccState(p) {
  const fs = frameState;
  fs.primaryType = "FCC";
  fs.secondaryType = null;
  fs.primaryAlpha = 1;
  fs.secondaryAlpha = 0;
  fs.colorMode = "layer";
  fs.unitCell = false;
  fs.contacts = false;
  fs.voids = false;
  fs.section = false;
  fs.sectionSweep = 0;
  fs.exploded = 0;
  fs.layerCount = 99;
  fs.layerDropIndex = -1;
  fs.layerDropZ = 0;
  fs.layerDropAlpha = 1;
  fs.densityValid = true;
  fs.stateTag = "EQUILIBRIUM";
  fs.layerScale.fill(1);
  fs.analysisMix = 1;
  fs.mixFromColorMode = "config";
  fs.cellMix = 1;
  fs.sectionMix = 1;
  fs.secondaryLayerCount = 99;
  fs.secondaryColorMode = null;

  // Tour orbit, k = 1 over the loop → seamless wrap
  fs.cam.az = CAMERA.baseAz + 0.42 * Math.sin(TAU * p);
  fs.cam.el = CAMERA.baseEl + 0.14 * (1 - Math.cos(TAU * p));
  fs.cam.d = CAMERA.baseDist;
  fs.cam.lift = 0;

  let beat = CUT_FCC_BEATS[0];
  for (const b of CUT_FCC_BEATS) if (p >= b.from) beat = b;
  const local = (p - beat.from) / (beat.to - beat.from);
  // Camera pull-back follows the drop height, but ramps up ahead of each drop so it never snaps
  let camZ = 0;

  if (beat.kind === "hero") {
    fs.sceneLabel = "THE KEPLER LIMIT · FCC [111]";
    fs.caption1 = "FCC · ABCABC STACKING ALONG [111]";
    fs.caption2 = "NO PACKING IN ℝ³ EXCEEDS π/(3√2) ≈ 74.05%";
  } else if (beat.kind === "clear") {
    // Opaque staggered shrink, C·A first then B (reverse of the build) — no translucent ghosts
    const sCA = 1 - smoothstep(0.20, 0.62, local);
    const sB = 1 - smoothstep(0.45, 0.88, local);
    fs.layerScale[1] = sB;
    fs.layerScale[2] = fs.layerScale[3] = sCA;
    fs.densityValid = false;
    fs.stateTag = "RESET";
    camZ = smoothstep(0.6, 1, local) * CUT_DROP_HEIGHT;
    fs.sceneLabel = "STEP 1 · LAYER A";
    fs.caption1 = "ONE HEXAGONAL LAYER · A";
    fs.caption2 = "EACH SPHERE TOUCHES 6 IN-PLANE NEIGHBORS";
  } else {
    const fall = clamp(local / CUT_DROP_PORTION, 0, 1);
    const ease = smoothstep(0, 1, fall);
    fs.layerCount = beat.layer === 1 ? 2 : 4;
    fs.layerDropIndex = beat.layer;
    fs.layerDropZ = (1 - ease) * CUT_DROP_HEIGHT;
    const grow = smoothstep(0, 0.3, fall);
    for (let i = beat.layer; i < fs.layerCount; i++) fs.layerScale[i] = grow;
    camZ = fs.layerDropZ + (beat.layer === 1 ? smoothstep(0.75, 1, local) * CUT_DROP_HEIGHT : 0);
    fs.densityValid = false;
    fs.stateTag = fall < 1 ? "ASSEMBLY" : (beat.layer === 1 ? "BILAYER" : "ABCA STACK");
    if (beat.layer === 1) {
      fs.sceneLabel = "STEP 2 · LAYER B";
      fs.caption1 = "LAYER B SETTLES INTO THE HOLLOWS OF A";
      fs.caption2 = "3-FOLD SADDLE NESTING · PLANAR GAPS COLLAPSE";
    } else {
      fs.sceneLabel = "STEP 3 · LAYER C";
      fs.caption1 = "C TAKES THE OTHER HOLLOWS · THEN A REPEATS";
      fs.caption2 = "NOT OVER A (THAT WOULD BE HCP) · ABC = FCC";
    }
  }

  fs.cam.d *= 1 + 0.26 * camZ;
  fs.cam.lift = 0.3 * camZ * DIAMETER;
}

const REEL_LAYER_TYPES = (() => {
  const lat = KL.buildLattice("FCC", 3);
  const types = [];
  for (const s of lat.spheres) types[s.layer] = s.layerType;
  return types.slice(0, REEL_LAYERS);
})();

function computeInteractiveState() {
  const fs = frameState;
  fs.layerScale.fill(1);
  fs.analysisMix = 1;
  fs.mixFromColorMode = "config";
  fs.cellMix = 1;
  fs.sectionMix = 1;
  fs.secondaryLayerCount = 99;
  fs.secondaryColorMode = null;
  const lat = getLattice(PARAMS.config, PARAMS.size);
  fs.primaryType = PARAMS.config;
  fs.secondaryType = null;
  fs.primaryAlpha = 1;
  fs.secondaryAlpha = 0;
  fs.colorMode = PARAMS.colorMode;
  fs.unitCell = PARAMS.unitCell;
  fs.contacts = PARAMS.contacts;
  fs.voids = PARAMS.voids;
  fs.section = PARAMS.section;
  fs.sectionSweep = PARAMS.sectionSweep;
  fs.exploded = PARAMS.exploded;
  fs.layerCount = clamp(PARAMS.revealLayers, 1, lat.numLayers);
  fs.layerDropIndex = -1;
  fs.layerDropZ = 0;

  const partialLayers = fs.layerCount < lat.numLayers;
  const explodedActive = fs.exploded > 0.005;
  fs.densityValid = !partialLayers && !explodedActive;
  fs.stateTag = explodedActive ? "EXPLODED VIEW" : (partialLayers ? "LAYER BUILD" : "INTERACTIVE");
  fs.sceneLabel = `EXPLORE · ${lat.meta.name}`;

  fs.cam.az = CAMERA.baseAz + (isRecording ? 0.35 * Math.sin(TAU * loopProgress) : 0);
  fs.cam.el = CAMERA.baseEl;
  fs.cam.d = CAMERA.baseDist;
  fs.cam.lift = 0;

  if (explodedActive) {
    fs.caption1 = "EXPLODED SEPARATION EXPOSES INTERIOR GEOMETRY";
    fs.caption2 = "THEORETICAL DENSITY SUPPRESSED WHILE LATTICE IS EXPANDED";
  } else if (fs.contacts) {
    fs.caption1 = `${lat.meta.shortName} CONTACT NETWORK · ${lat.meta.coordination} NEAREST NEIGHBORS`;
    fs.caption2 = "CORAL MARKERS INDICATE EXACT TANGENT MIDPOINTS AT r";
  } else if (fs.voids) {
    fs.caption1 = `${lat.meta.shortName} INTERSTITIAL VOIDS · ${lat.primaryVoids.map((v) => v.kind.toUpperCase()).join(" & ")}`;
    fs.caption2 = `REMAINING ANALYTICAL VOID FRACTION: ${(lat.meta.voidFraction * 100).toFixed(2)}%`;
  } else if (fs.unitCell) {
    fs.caption1 = `${lat.meta.cellType} · ${lat.meta.cellFormula}`;
    fs.caption2 = `EXACT CLIPPED CELL VOLUME DETERMINES η = ${(lat.meta.density * 100).toFixed(2)}%`;
  } else if (fs.section) {
    fs.caption1 = `CROSS-SECTION PLANE · ANALYTICAL CAPS r_sec = √(r² − d²)`;
    fs.caption2 = `PLANE OFFSET ${(fs.sectionSweep * 1.4).toFixed(2)} DIAMETERS`;
  } else if (fs.colorMode === "layer") {
    fs.caption1 = `STACKING SEQUENCE ${lat.meta.stacking} ALONG ${lat.meta.stackingDir}`;
    fs.caption2 = "REPEATED LAYERS RETAIN IDENTICAL HUES TO SHOW PERIODICITY";
  } else {
    fs.caption1 = `${lat.meta.name} · ${lat.meta.stacking} ${lat.meta.stackingDir}`;
    fs.caption2 = `PACKING DENSITY ${lat.meta.densityExpr} ≈ ${(lat.meta.density * 100).toFixed(2)}%`;
  }
}

// ================================================================
// CAMERA & PROJECTION
// ================================================================

function cameraBasis(cam) {
  const shift = [0, (REEL ? CAMERA.reelShiftY : CAMERA.stageShiftY) - (cam.lift || 0), 0];
  const target = [shift[0], shift[1], shift[2]];
  if (cam.focus) {
    // Optional look-at offset (math coords) — ?cut=1 centres the carved BCC cell
    const fp = mathToP5(cam.focus);
    for (let i = 0; i < 3; i++) target[i] += fp[i];
  }
  const ce = Math.cos(cam.el);
  const offset = [Math.sin(cam.az) * ce, -Math.sin(cam.el), Math.cos(cam.az) * ce];
  const eye = [target[0] + cam.d * offset[0], target[1] + cam.d * offset[1], target[2] + cam.d * offset[2]];
  const fwd = normalize3([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  const side = normalize3(cross(fwd, [0, 1, 0]));
  const up = cross(side, fwd);
  return { eye, target, fwd, side, up, f: 1 / Math.tan(CAMERA.fov / 2) };
}

function projectMathPoint(basis, mathPt) {
  const p5p = mathToP5(mathPt);
  const q = [p5p[0] - basis.eye[0], p5p[1] - basis.eye[1], p5p[2] - basis.eye[2]];
  const depth = dot(q, basis.fwd);
  const k = ((H / 2) * basis.f) / depth;
  return [W / 2 + k * dot(q, basis.side), H / 2 + k * dot(q, basis.up), depth];
}

function currentCamera() {
  const cam = { ...frameState.cam };
  const lat = getLattice(frameState.primaryType, PARAMS.size);
  const sizeScale = Math.max(1.0, lat.boundRadius / 2.65);
  cam.d *= sizeScale;
  if (!isRecording && !Number.isFinite(previewProgress)) {
    cam.az += sim.dragYaw;
    cam.el = clamp(cam.el + sim.dragTilt, -1.25, 1.25);
    cam.d = clamp(cam.d * sim.zoomScale, 8.0, 48.0);
  }
  return cam;
}

// ================================================================
// STATE & LIFECYCLE
// ================================================================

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

const sim = {
  mode: "tour", // "tour" | "interactive"
  paused: false,
  playhead: 0,
  dragYaw: 0,
  dragTilt: 0,
  zoomScale: 1.0,
  frameCost: 0,
};

// Preallocated render scratch arrays (avoid per-frame allocations)
const renderItems = [];
const capItems = [];
const sectionCaps = [];
const cellPlaneFlat = new Float32Array(32);
const activeCellPlanes = [];
const projectedCallouts = [];

function setup() {
  createCanvas(W, H, WEBGL);
  setAttributes("antialias", true);
  canvasEl = drawingContext.canvas;
  pixelDensity(1);
  frameRate(FPS);
  colorMode(RGB, 255, 255, 255, 255);
  strokeCap(ROUND);

  grainPg = createGraphics(W, H);
  staticHudPg = createGraphics(W, H);
  hudPg = createGraphics(W, H);
  for (const g of [grainPg, staticHudPg, hudPg]) g.pixelDensity(1);

  sphereGeo = buildSphereGeometry(26, 40);
  diskGeo = buildDiskGeometry(64);
  sphereShader = createShader(SPHERE_VERT, SPHERE_FRAG);

  // Warm cache & run mathematical assertions across all 4 lattices
  for (const k of CONFIG_KEYS) getLattice(k, 3);
  logMathVerification();

  bakeGrain();
  bakeStaticHUD();
  applyUrlParams();
  bindUI();
  updateStaticUI();
  syncControls();

  if (auditParam !== null) window.keplerAudit = runAudit();
  window.kepler = {
    PARAMS, frameState, sim, getLattice, verifyLattice: KL.verifyLattice,
    setLoop, renderAt, runAudit,
  };
}

function logMathVerification() {
  for (const k of CONFIG_KEYS) {
    const entry = LATTICE_CACHE.get(`${k}_3`);
    const r = entry.verification;
    console.log(
      `[kepler math] ${k}: spheres=${r.spheres} CN=${r.cnActual}/${r.cnExpected} ` +
      `d_min=${r.minPairDist.toFixed(6)} (err=${r.distErr.toExponential(1)}) ` +
      `voids=${r.voidCount} ok=${r.ok}`
    );
  }
}

// ================================================================
// SPHERE POSITIONING, COLORING & OCCLUSION LOGIC
// ================================================================

function layerSemanticRgb(layerType) {
  if (layerType === 0) return RGB.LAYER_A;
  if (layerType === 1) return RGB.LAYER_B;
  return RGB.LAYER_C;
}

function spherePosWithTransforms(sphere, lat, fs) {
  const p = sphere.pos;
  let x = p[0];
  let y = p[1];
  let z = p[2];

  // Radial + axial exploded view
  if (fs.exploded > 0.001) {
    const radialScale = 1 + fs.exploded * 0.52;
    x *= radialScale;
    y *= radialScale;
    z = z * (1 + fs.exploded * 0.65);
  }

  // Layer drop animation (Scene 4 / Scene 5)
  if (fs.layerDropIndex >= 0 && sphere.layer >= fs.layerDropIndex && fs.layerDropZ > 0) {
    z += fs.layerDropZ * DIAMETER;
  }

  return [x, y, z];
}

function resolveSphereStyle(sphere, lat, fs, latticeAlpha, basis) {
  const colorMode = fs.secondaryColorMode && lat.type === fs.secondaryType ? fs.secondaryColorMode : fs.colorMode;
  const isFocal = fs.contacts && sphere.id === lat.focalId;
  const isNeighbor = fs.contacts && lat.focalNeighbors.includes(sphere.id);
  const isVoidBound = fs.voids && lat.primaryVoids.some((v) => v.neighbors.includes(sphere.id));

  let rgb = lat.meta.rgb;
  if (colorMode === "layer") {
    rgb = layerSemanticRgb(sphere.layerType);
  } else if (colorMode === "analysis") {
    if (isFocal) {
      rgb = INK;
    } else if (isNeighbor || isVoidBound) {
      rgb = lat.meta.rgb;
    } else {
      rgb = { r: 115, g: 122, b: 138 };
    }
  }

  let alpha = latticeAlpha;
  let radiusScale = fs.layerScale[sphere.layer] ?? 1;
  if (radiusScale < 0.02) return null;

  // Occlusion management for interior analysis modes
  if (fs.unitCell && fs.exploded < 0.01 && fs.layerDropZ < 0.01) {
    if (!sphere.inUnitCell && fs.cellMix >= 0.999) {
      return null; // Clipped exterior spheres hidden cleanly so unit-cell wedges shine
    }
  } else if (fs.contacts) {
    if (isFocal) {
      alpha *= 0.92;
    } else if (isNeighbor) {
      // Translucent Fresnel shell so inner #FF647C tangent points & vectors stay unobstructed
      alpha *= 0.34;
    } else {
      alpha *= 0.07;
    }
  } else if (fs.voids) {
    if (isVoidBound) {
      alpha *= 0.28;
    } else {
      alpha *= 0.07;
    }
  } else if (colorMode === "analysis") {
    alpha *= 0.25;
  }
  // Analysis blend (tour 01 → 02): ease colour and transparency in from the plain configuration look.
  const m = fs.analysisMix;
  if (m < 1) {
    const base = fs.mixFromColorMode === "layer" ? layerSemanticRgb(sphere.layerType) : lat.meta.rgb;
    rgb = { r: lerp1(base.r, rgb.r, m), g: lerp1(base.g, rgb.g, m), b: lerp1(base.b, rgb.b, m) };
    alpha = latticeAlpha > 0 ? latticeAlpha * lerp1(1, alpha / latticeAlpha, m) : alpha;
  }
  if (fs.layerDropIndex >= 0 && sphere.layer >= fs.layerDropIndex) alpha *= fs.layerDropAlpha;

  // Compute view-space depth for painter sorting of translucent items
  const pos = spherePosWithTransforms(sphere, lat, fs);
  const p5p = mathToP5(pos);
  const viewDepth = dot(
    [p5p[0] - basis.eye[0], p5p[1] - basis.eye[1], p5p[2] - basis.eye[2]],
    basis.fwd
  );

  // Ghost look: full for analysis translucency, eased in with crossfades (no pop when alpha leaves 1).
  const mul = latticeAlpha > 0 ? alpha / latticeAlpha : 1;
  let ghost = mul < 0.999 ? m : 0;
  if (latticeAlpha < 1) ghost = Math.max(ghost, Math.min(1, (1 - latticeAlpha) * 2));
  return { pos, rgb, alpha, radiusScale, viewDepth, isFocal, isNeighbor, ghost };
}

function getSectionPlaneMath(lat, fs, basis) {
  // Orient section plane tilted cleanly toward viewer (+Z + slight +X/+Y) so caps face camera clearly
  const n = normalize3([0.32, 0.24, 0.915]);
  const span = lat.boundRadius * 0.85;
  const d = fs.sectionSweep * span;
  return { n, d, vec4: [n[0], n[1], n[2], d] };
}

function planeTangentBasis(n) {
  const helper = Math.abs(n[2]) > 0.85 ? [1, 0, 0] : [0, 0, 1];
  const u = normalize3(cross(n, helper));
  const v = cross(n, u);
  return { u, v };
}

// ================================================================
// WEBGL RENDERING PASS
// ================================================================

function renderFrame() {
  background(BG.r, BG.g, BG.b);
  if (sim.mode === "tour") computeTourState(loopProgress);
  else computeInteractiveState();

  const fs = frameState;
  const cam = currentCamera();
  const basis = cameraBasis(cam);

  perspective(CAMERA.fov, W / H, CAMERA.near, CAMERA.far);
  linePerspective(false);
  camera(...basis.eye, ...basis.target, 0, 1, 0);

  const latA = getLattice(fs.primaryType, PARAMS.size);
  const latB = fs.secondaryType ? getLattice(fs.secondaryType, PARAMS.size) : null;

  const gl = drawingContext;
  renderItems.length = 0;
  capItems.length = 0;
  sectionCaps.length = 0;

  const cellClipActive = fs.unitCell && fs.exploded < 0.01 && fs.layerDropZ < 0.01 && !latB;
  const secPlane = fs.section ? getSectionPlaneMath(latA, fs, basis) : null;

  const collectLattice = (lat, baseAlpha, maxLayers) => {
    for (let i = 0; i < lat.spheres.length; i++) {
      const s = lat.spheres[i];
      if (s.layer >= maxLayers) continue;
      const styled = resolveSphereStyle(s, lat, fs, baseAlpha, basis);
      if (!styled || styled.alpha <= 0.01) continue;
      renderItems.push({
        sphere: s,
        lat,
        ...styled,
        useCellClip: cellClipActive,
      });
    }
  };

  collectLattice(latA, fs.primaryAlpha, fs.layerCount);
  if (latB && fs.secondaryAlpha > 0.01) {
    collectLattice(latB, fs.secondaryAlpha, fs.secondaryLayerCount);
  }

  // Unit-cell planes, pushed outward by (1 − cellMix) so the carve slides in continuously
  activeCellPlanes.length = 0;
  if (cellClipActive) {
    const off = (1 - fs.cellMix) * (latA.boundRadius + R + 0.1);
    for (const pl of latA.unitCell.planes) activeCellPlanes.push([pl[0], pl[1], pl[2], pl[3] + off]);
  }

  // Prepare unit cell plane uniforms
  if (cellClipActive) {
    const planes = activeCellPlanes;
    for (let k = 0; k < 8; k++) {
      const pl = k < planes.length ? planes[k] : [0, 0, 0, 0];
      cellPlaneFlat[k * 4] = pl[0];
      cellPlaneFlat[k * 4 + 1] = pl[1];
      cellPlaneFlat[k * 4 + 2] = pl[2];
      cellPlaneFlat[k * 4 + 3] = pl[3];
    }
  }

  // Collect analytical Unit-Cell flat slice caps & Cross-Section caps
  if (cellClipActive) {
    const planes = activeCellPlanes;
    for (const item of renderItems) {
      if (item.alpha < 0.95) continue;
      for (let k = 0; k < planes.length; k++) {
        const pl = planes[k];
        const signed = item.pos[0] * pl[0] + item.pos[1] * pl[1] + item.pos[2] * pl[2] - pl[3];
        if (Math.abs(signed) < R - 1e-4) {
          const rCap = Math.sqrt(Math.max(0, R * R - signed * signed));
          const cCap = [
            item.pos[0] - signed * pl[0],
            item.pos[1] - signed * pl[1],
            item.pos[2] - signed * pl[2],
          ];
          const tb = planeTangentBasis([pl[0], pl[1], pl[2]]);
          capItems.push({
            center: cCap,
            radius: rCap,
            normal: [pl[0], pl[1], pl[2]],
            u: tb.u,
            v: tb.v,
            rgb: item.rgb,
            alpha: item.alpha,
            skipPlane: k,
            highlight: 0.0,
          });
        }
      }
    }
  }

  if (secPlane) {
    const tb = planeTangentBasis(secPlane.n);
    for (const item of renderItems) {
      if (item.lat !== latA || item.alpha < 0.4) continue;
      const signed = dot(item.pos, secPlane.n) - secPlane.d;
      if (Math.abs(signed) < R - 1e-4) {
        const rSec = Math.sqrt(Math.max(0, R * R - signed * signed));
        const cSec = [
          item.pos[0] - signed * secPlane.n[0],
          item.pos[1] - signed * secPlane.n[1],
          item.pos[2] - signed * secPlane.n[2],
        ];
        sectionCaps.push({
          center: cSec,
          radius: rSec,
          normal: secPlane.n,
          u: tb.u,
          v: tb.v,
          rgb: item.rgb,
          alpha: item.alpha,
        });
      }
    }
  }

  // 1. OPAQUE SPHERE PASS
  noStroke();
  fill(255); // model() is skipped while _doFill is false (noFill leaks from overlay pass)
  shader(sphereShader);
  sphereShader.setUniform("uSectionColor", [RGB.SECTION.r / 255, RGB.SECTION.g / 255, RGB.SECTION.b / 255]);
  sphereShader.setUniform("uSectionOn", secPlane ? 1 : 0);
  sphereShader.setUniform("uSectionPlane", secPlane ? secPlane.vec4 : [0, 0, 1, 0]);
  sphereShader.setUniform("uCellClipOn", cellClipActive ? 1 : 0);
  sphereShader.setUniform("uNumCellPlanes", cellClipActive ? latA.unitCell.planes.length : 0);
  sphereShader.setUniform("uSkipPlane", -1);
  if (cellClipActive) sphereShader.setUniform("uCellPlanes", Array.from(cellPlaneFlat));

  gl.enable(gl.CULL_FACE);
  gl.cullFace(gl.BACK);
  gl.depthMask(true);

  sphereShader.setUniform("uIsCap", 0);
  sphereShader.setUniform("uHighlight", 0.0);
  for (const item of renderItems) {
    if (item.alpha < 0.99) continue;
    drawShaderSphere(item.pos, R * item.radiusScale, item.rgb, 1.0);
  }

  // 2. ANALYTICAL CAPS PASS (Unit-cell wedge caps & Cross-section plane caps)
  if (capItems.length > 0 || sectionCaps.length > 0) {
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(-1, -1);
    sphereShader.setUniform("uIsCap", 1);

    for (const cap of capItems) {
      sphereShader.setUniform("uSkipPlane", cap.skipPlane);
      sphereShader.setUniform("uHighlight", 0.0);
      drawShaderCap(cap);
    }

    if (secPlane && sectionCaps.length > 0) {
      sphereShader.setUniform("uSkipPlane", -1);
      sphereShader.setUniform("uSectionOn", 0); // Caps lie directly on the section plane
      for (const cap of sectionCaps) {
        sphereShader.setUniform("uHighlight", 1.0);
        drawShaderCap(cap);
      }
      sphereShader.setUniform("uSectionOn", 1);
    }

    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.enable(gl.CULL_FACE);
  }

  // 3. OPAQUE INTERIOR MARKERS (Contact points & Void spheres)
  sphereShader.setUniform("uSectionOn", 0);
  sphereShader.setUniform("uCellClipOn", 0);
  sphereShader.setUniform("uIsCap", 0);
  sphereShader.setUniform("uHighlight", 0.0);

  if (fs.contacts && !latB) {
    for (const c of latA.focalContacts) {
      const pA = spherePosWithTransforms(latA.spheres[c.i], latA, fs);
      const pB = spherePosWithTransforms(latA.spheres[c.j], latA, fs);
      const mid = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
      drawShaderSphere(mid, 0.072 * fs.analysisMix, RGB.CONTACT, 1.0);
    }
  }

  if (fs.voids && !latB) {
    for (const v of latA.primaryVoids) {
      const voidCol = v.kind === "tetrahedral" ? RGB.BCC : (v.kind === "octahedral" ? RGB.SECTION : RGB.CONTACT);
      const scaledPos = [
        v.pos[0] * (1 + fs.exploded * 0.52),
        v.pos[1] * (1 + fs.exploded * 0.52),
        v.pos[2] * (1 + fs.exploded * 0.65),
      ];
      drawShaderSphere(scaledPos, v.radius * 0.94 * fs.analysisMix, voidCol, 1.0);
    }
  }

  // 5. TRANSLUCENT / GHOST SPHERE PASS (Sorted back-to-front)
  const translucent = renderItems.filter((item) => item.alpha < 0.99);
  if (translucent.length > 0) {
    translucent.sort((a, b) => b.viewDepth - a.viewDepth);
    noStroke();
    fill(255);
    shader(sphereShader);
    sphereShader.setUniform("uSectionColor", [RGB.SECTION.r / 255, RGB.SECTION.g / 255, RGB.SECTION.b / 255]);
    sphereShader.setUniform("uSectionOn", secPlane ? 1 : 0);
    sphereShader.setUniform("uSectionPlane", secPlane ? secPlane.vec4 : [0, 0, 1, 0]);
    sphereShader.setUniform("uCellClipOn", cellClipActive ? 1 : 0);
    sphereShader.setUniform("uNumCellPlanes", cellClipActive ? latA.unitCell.planes.length : 0);
    sphereShader.setUniform("uSkipPlane", -1);
    sphereShader.setUniform("uIsCap", 0);
    sphereShader.setUniform("uHighlight", 0.0);

    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    for (const item of translucent) {
      gl.depthMask(item.alpha > 0.9); // near-opaque (crossfade start) must occlude correctly
      drawShaderSphere(item.pos, R * item.radiusScale, item.rgb, item.alpha, item.ghost);
    }
    gl.depthMask(true);
    resetShader();
  }

  gl.disable(gl.CULL_FACE);

  // 6. CRISP 3D LINE OVERLAYS — after the ghost pass so faint lines never block spheres behind them
  resetShader();
  noFill();
  draw3DOverlays(latA, latB, fs, secPlane, sectionCaps);

  // Compute projected 3D -> 2D callout anchors for HUD
  computeProjectedCallouts(latA, fs, basis, secPlane);
}

function drawShaderSphere(mathPos, radius, rgb, alpha, ghost = 1) {
  sphereShader.setUniform("uGhost", ghost);
  sphereShader.setUniform("uObjCenter", mathPos);
  sphereShader.setUniform("uObjRadius", radius);
  sphereShader.setUniform("uColor", [rgb.r / 255, rgb.g / 255, rgb.b / 255]);
  sphereShader.setUniform("uAlpha", alpha);
  model(sphereGeo);
}

function drawShaderCap(cap) {
  sphereShader.setUniform("uObjCenter", cap.center);
  sphereShader.setUniform("uObjRadius", cap.radius);
  sphereShader.setUniform("uCapU", cap.u);
  sphereShader.setUniform("uCapV", cap.v);
  sphereShader.setUniform("uCapNormal", cap.normal);
  sphereShader.setUniform("uColor", [cap.rgb.r / 255, cap.rgb.g / 255, cap.rgb.b / 255]);
  sphereShader.setUniform("uAlpha", cap.alpha);
  model(diskGeo);
}

function draw3DLine(aMath, bMath) {
  const pa = mathToP5(aMath);
  const pb = mathToP5(bMath);
  vertex(pa[0], pa[1], pa[2]);
  vertex(pb[0], pb[1], pb[2]);
}

function draw3DOverlays(latA, latB, fs, secPlane, secCaps) {
  if (latB) return;

  // Unit-cell wireframe
  if (fs.unitCell) {
    const col = latA.meta.rgb;
    stroke(col.r, col.g, col.b, 220 * fs.cellMix);
    strokeWeight(2.0);
    beginShape(LINES);
    const verts = latA.unitCell.vertices;
    for (const [i, j] of latA.unitCell.edges) {
      draw3DLine(verts[i], verts[j]);
    }
    endShape();
  }

  // Contact network: coordination vectors + polyhedron edges
  if (fs.contacts) {
    const center = spherePosWithTransforms(latA.spheres[latA.focalId], latA, fs);
    stroke(RGB.CONTACT.r, RGB.CONTACT.g, RGB.CONTACT.b, 220 * fs.analysisMix);
    strokeWeight(2.0);
    beginShape(LINES);
    for (const nid of latA.focalNeighbors) {
      const np = spherePosWithTransforms(latA.spheres[nid], latA, fs);
      draw3DLine(center, np);
    }
    endShape();

    // Coordination polyhedron outline
    const c = latA.meta.rgb;
    stroke(c.r, c.g, c.b, 170 * fs.analysisMix);
    strokeWeight(1.4);
    beginShape(LINES);
    for (const [u, v] of latA.coordPolyEdges) {
      draw3DLine(
        spherePosWithTransforms(latA.spheres[u], latA, fs),
        spherePosWithTransforms(latA.spheres[v], latA, fs)
      );
    }
    endShape();
  }

  // Void polyhedra
  if (fs.voids) {
    for (const v of latA.primaryVoids) {
      const vc = v.kind === "tetrahedral" ? RGB.BCC : (v.kind === "octahedral" ? RGB.SECTION : RGB.CONTACT);
      stroke(vc.r, vc.g, vc.b, 225 * fs.analysisMix);
      strokeWeight(2.0);
      beginShape(LINES);
      for (const [u, w] of v.edges) {
        draw3DLine(
          spherePosWithTransforms(latA.spheres[u], latA, fs),
          spherePosWithTransforms(latA.spheres[w], latA, fs)
        );
      }
      endShape();
    }
  }

  // Cross-section plane frame & analytical intersection rings
  if (secPlane) {
    const tb = planeTangentBasis(secPlane.n);
    const halfSpan = latA.boundRadius * 0.92;
    const origin = [secPlane.n[0] * secPlane.d, secPlane.n[1] * secPlane.d, secPlane.n[2] * secPlane.d];
    const corner = (su, sv) => [
      origin[0] + su * halfSpan * tb.u[0] + sv * halfSpan * tb.v[0],
      origin[1] + su * halfSpan * tb.u[1] + sv * halfSpan * tb.v[1],
      origin[2] + su * halfSpan * tb.u[2] + sv * halfSpan * tb.v[2],
    ];
    const c0 = corner(-1, -1);
    const c1 = corner(1, -1);
    const c2 = corner(1, 1);
    const c3 = corner(-1, 1);

    stroke(RGB.SECTION.r, RGB.SECTION.g, RGB.SECTION.b, 200 * fs.sectionMix);
    strokeWeight(1.6);
    beginShape(LINES);
    draw3DLine(c0, c1);
    draw3DLine(c1, c2);
    draw3DLine(c2, c3);
    draw3DLine(c3, c0);
    endShape();

    // Analytical circular rings on the plane
    stroke(RGB.SECTION.r, RGB.SECTION.g, RGB.SECTION.b, 245);
    strokeWeight(2.4);
    const segs = 48;
    const clipPlanes = activeCellPlanes.length ? activeCellPlanes : null;
    for (const cap of secCaps) {
      beginShape(LINES);
      for (let k = 0; k < segs; k++) {
        const a0 = (TAU * k) / segs;
        const a1 = (TAU * (k + 1)) / segs;
        const p0 = [
          cap.center[0] + cap.radius * (Math.cos(a0) * cap.u[0] + Math.sin(a0) * cap.v[0]),
          cap.center[1] + cap.radius * (Math.cos(a0) * cap.u[1] + Math.sin(a0) * cap.v[1]),
          cap.center[2] + cap.radius * (Math.cos(a0) * cap.u[2] + Math.sin(a0) * cap.v[2]),
        ];
        const p1 = [
          cap.center[0] + cap.radius * (Math.cos(a1) * cap.u[0] + Math.sin(a1) * cap.v[0]),
          cap.center[1] + cap.radius * (Math.cos(a1) * cap.u[1] + Math.sin(a1) * cap.v[1]),
          cap.center[2] + cap.radius * (Math.cos(a1) * cap.u[2] + Math.sin(a1) * cap.v[2]),
        ];
        if (clipPlanes && (KL.pointDistToUnitCell(p0, clipPlanes) > 1e-4 || KL.pointDistToUnitCell(p1, clipPlanes) > 1e-4)) continue;
        draw3DLine(p0, p1);
      }
      endShape();
    }
  }

  // Stacking axis guide line through origin when in Layer mode
  // Fades with the colour blend so it never pops on/off.
  const axisA = fs.layerDropIndex >= 0 ? 1
    : fs.colorMode === "layer" ? fs.analysisMix
    : fs.mixFromColorMode === "layer" ? 1 - fs.analysisMix : 0;
  if (!REEL && axisA > 0.01) {
    const h = latA.boundRadius * 1.05;
    stroke(INK.r, INK.g, INK.b, 95 * axisA);
    strokeWeight(1.2);
    beginShape(LINES);
    draw3DLine([0, 0, -h], [0, 0, h]);
    endShape();
  }
}

// ================================================================
// PROJECTED 3D->2D CALLOUTS & AXIS TRIPOD
// ================================================================

function computeProjectedCallouts(lat, fs, basis, secPlane) {
  projectedCallouts.length = 0;
  if (!PARAMS.notes) return;

  if (fs.contacts && !fs.secondaryType && lat.focalContacts.length > 0) {
    const c = lat.focalContacts[0];
    const pA = spherePosWithTransforms(lat.spheres[c.i], lat, fs);
    const pB = spherePosWithTransforms(lat.spheres[c.j], lat, fs);
    const mid = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
    const sp = projectMathPoint(basis, mid);
    projectedCallouts.push({
      x: sp[0], y: sp[1],
      dx: 135, dy: -115,
      color: RGB.CONTACT,
      label: `CN = ${lat.meta.coordination} · TANGENT CONTACT`,
      fade: fs.analysisMix,
    });
  }

  if (fs.voids && !fs.secondaryType && lat.primaryVoids.length > 0) {
    const v = lat.primaryVoids[0];
    const sp = projectMathPoint(basis, v.pos);
    const vc = v.kind === "tetrahedral" ? RGB.BCC : (v.kind === "octahedral" ? RGB.SECTION : RGB.CONTACT);
    projectedCallouts.push({
      x: sp[0], y: sp[1],
      dx: -155, dy: 120,
      color: vc,
      label: `${v.label} · r = ${(v.radius / R).toFixed(3)}r`,
      fade: fs.analysisMix,
    });
  }

  if (fs.unitCell && !fs.secondaryType) {
    const vTop = lat.unitCell.vertices[lat.unitCell.vertices.length - 1];
    const sp = projectMathPoint(basis, vTop);
    projectedCallouts.push({
      x: sp[0], y: sp[1],
      dx: 95, dy: -65,
      color: lat.meta.rgb,
      label: lat.meta.cellType,
      fade: fs.cellMix,
    });
  }

  if (secPlane) {
    const edgePt = [
      secPlane.n[0] * secPlane.d + 0.8 * lat.boundRadius,
      secPlane.n[1] * secPlane.d,
      secPlane.n[2] * secPlane.d,
    ];
    const sp = projectMathPoint(basis, edgePt);
    projectedCallouts.push({
      x: sp[0], y: sp[1],
      dx: 70, dy: 190,
      color: RGB.SECTION,
      label: "SECTION PLANE · r_sec = √(r²−d²)",
      fade: fs.sectionMix,
    });
  }
}

function drawAxisTripod(graphics, lat, basis) {
  if (!PARAMS.axes) return;
  const ox = HUD.safeX + 74;
  const oy = HUD.stageBottom - 140;
  const len = 48;

  graphics.strokeWeight(1.6);
  graphics.textFont("monospace");
  graphics.textStyle(NORMAL);
  graphics.textSize(19);

  // Project origin and unit axis tips onto camera basis side/up
  for (let i = 0; i < lat.axes.length; i++) {
    const ax = lat.axes[i];
    const p5d = mathToP5(ax.dir);
    const sx = dot(p5d, basis.side);
    const sy = dot(p5d, basis.up);
    const isHeroAxis = ax.label === "[111]" || ax.label === "c [0001]";
    const isStackAxis = isHeroAxis || ax.label === "[001]";
    const axLen = isHeroAxis ? len * 1.42 : len;
    const ex = ox + sx * axLen;
    const ey = oy + sy * axLen;
    const col = isStackAxis ? lat.meta.rgb : INK;
    graphics.stroke(col.r, col.g, col.b, isStackAxis ? 240 : 150);
    graphics.line(ox, oy, ex, ey);
    graphics.noStroke();
    graphics.fill(col.r, col.g, col.b, isStackAxis ? 245 : 185);
    graphics.textAlign(sx >= 0 ? LEFT : RIGHT, sy >= 0 ? TOP : BOTTOM);
    graphics.text(ax.label, ex + (sx >= 0 ? 5 : -5), ey + (sy >= 0 ? 3 : -3));
  }
  graphics.noStroke();
  graphics.fill(INK.r, INK.g, INK.b, 200);
  graphics.circle(ox, oy, 5);
}

// ================================================================
// 2D EDITORIAL OVERLAY (NEO-SWISS POSTER + COMPOSITE HUD)
// ================================================================

function bakeGrain() {
  grainPg.clear();
  grainPg.noStroke();
  randomSeed(20261207);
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
  g.text("SPHERE PACKING / ℝ³", HUD.rightX, HUD.metaY);

  // Hero Title (Georgia Bold 72) & Subtitle (monospace 34)
  g.textFont("Georgia");
  g.textStyle(BOLD);
  g.textSize(72);
  g.textAlign(LEFT, TOP);
  g.fill(INK.r, INK.g, INK.b, 250);
  g.text("KEPLER", HUD.safeX - 3, HUD.titleY);

  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(32);
  g.fill(INK.r, INK.g, INK.b, 232);
  g.text("THE GEOMETRY OF DENSITY", HUD.safeX, HUD.subtitleY);

  // Right technical callouts in header
  g.textAlign(RIGHT, TOP);
  g.textSize(22);
  g.fill(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 235);
  g.text("η_max = π / (3√2) ≈ 74.05%", HUD.rightX, HUD.titleY + 6);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230);
  g.text("OPTIMAL VOID FRACTION · 25.95%", HUD.rightX, HUD.titleY + 38);

  // Comparative Density section title
  g.textAlign(LEFT, TOP);
  g.textSize(22);
  g.fill(INK.r, INK.g, INK.b, 225);
  g.text("COMPARATIVE DENSITY · η = Z·(4/3)πr³ / V_cell", HUD.safeX, HUD.compHeaderY);
  g.textAlign(RIGHT, TOP);
  g.fill(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 230);
  g.text("KEPLER LIMIT 74.05%", HUD.lowRightX, HUD.compHeaderY);

}

// IG safe zone: no text above y≈300 or below y≈1440 (Reels UI covers both).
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
  g.text("KEPLER", HUD.safeX - 3, REEL_HUD.titleY);

  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(32);
  g.fill(INK.r, INK.g, INK.b, 232);
  g.text("THE GEOMETRY OF DENSITY", HUD.safeX, REEL_HUD.subtitleY);

  g.textAlign(RIGHT, TOP);
  g.textSize(22);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230);
  g.text("SPHERE PACKING / ℝ³", HUD.rightX, REEL_HUD.titleY + 8);
  g.fill(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 235);
  g.text("η_max = π / (3√2)", HUD.rightX, REEL_HUD.titleY + 40);

  g.stroke(INK.r, INK.g, INK.b, 110);
  g.strokeWeight(1);
  g.line(HUD.safeX, REEL_HUD.ruleTopY, HUD.rightX, REEL_HUD.ruleTopY);
  g.line(HUD.safeX, REEL_HUD.ruleY, HUD.rightX, REEL_HUD.ruleY);
}

function drawReelHUD() {
  const g = hudPg;
  const fs = frameState;
  const meta = LATTICE_META[fs.primaryType];
  const reel = fs.reel;
  const tour = sim.mode === "tour";
  if (!tour) {
    reel.caption = meta.name;
    reel.numberValue = meta.density;
    reel.numberAlpha = fs.densityValid ? 1 : 0;
    reel.barValue = fs.densityValid ? meta.density : 0;
  }

  g.clear();
  g.image(staticHudPg, 0, 0);
  g.noStroke();
  g.textFont("monospace");
  g.textStyle(NORMAL);

  // One-line beat caption under the stage
  g.textAlign(LEFT, BOTTOM);
  g.textSize(24);
  g.fill(INK.r, INK.g, INK.b, 235 * (tour ? reel.captionAlpha : 1));
  g.text(reel.caption, HUD.safeX, REEL_HUD.captionY + 30);

  // Label row
  g.textAlign(LEFT, TOP);
  g.textSize(22);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230);
  g.text(tour ? "STACKING SEQUENCE" : `${meta.shortName} · ${meta.name}`, HUD.safeX, REEL_HUD.nameY);
  g.textAlign(RIGHT, TOP);
  g.fill(meta.rgb.r, meta.rgb.g, meta.rgb.b, 240);
  g.text(tour ? "FCC · 12 NEIGHBOURS" : `${meta.coordination} NEIGHBOURS`, HUD.rightX, REEL_HUD.nameY);

  const na = reel.numberAlpha;
  g.textFont("Georgia");
  g.textStyle(BOLD);
  g.textSize(140);
  g.textAlign(LEFT, TOP);

  // Big row: stacking letters while assembling → density once the stack is complete
  const la = tour ? reel.lettersAlpha : 0;
  if (la > 0.01) {
    const step = 150;
    for (let i = 0; i < reel.layerTypes.length; i++) {
      const lt = reel.layerTypes[i];
      const c = layerSemanticRgb(lt);
      const level = i < reel.placed ? 1 : (reel.letterLevel[i] ?? 0);
      g.fill(c.r, c.g, c.b, lerp1(34, 255, level) * la);
      g.text("ABC"[lt], HUD.safeX - 4 + i * step, REEL_HUD.numberY);
    }
    g.textFont("monospace");
    g.textStyle(NORMAL);
    g.textAlign(RIGHT, TOP);
    g.textSize(20);
    g.fill(MUTED.r, MUTED.g, MUTED.b, 225 * la);
    g.text("LAYER", HUD.rightX, REEL_HUD.numberY + 34);
    g.textSize(24);
    g.fill(INK.r, INK.g, INK.b, 220 * la);
    let shown = 0;
    for (let i = 0; i < reel.layerTypes.length; i++) if (i < reel.placed || (reel.letterLevel[i] ?? 0) > 0.5) shown++;
    g.text(`${shown} / ${reel.layerTypes.length}`, HUD.rightX, REEL_HUD.numberY + 64);
  }
  if (na > 0.01) {
    g.textFont("Georgia");
    g.textStyle(BOLD);
    g.textSize(140);
    g.textAlign(LEFT, TOP);
    g.fill(meta.rgb.r, meta.rgb.g, meta.rgb.b, 255 * na);
    g.text(`${(reel.numberValue * 100).toFixed(2)}%`, HUD.safeX - 6, REEL_HUD.numberY);
    g.textFont("monospace");
    g.textStyle(NORMAL);
    g.textAlign(RIGHT, TOP);
    g.textSize(20);
    g.fill(MUTED.r, MUTED.g, MUTED.b, 225 * na);
    g.text("SPACE FILLED", HUD.rightX, REEL_HUD.numberY + 34);
    g.textSize(24);
    g.fill(INK.r, INK.g, INK.b, 240 * na);
    g.text(`η = ${meta.densityExpr}`, HUD.rightX, REEL_HUD.numberY + 64);
  }

  // Single density bar with the Kepler limit tick
  g.textFont("monospace");
  g.textStyle(NORMAL);
  const barW = HUD.rightX - HUD.safeX;
  const keplerX = HUD.safeX + barW * KEPLER_DENSITY;
  g.fill(INK.r, INK.g, INK.b, 22);
  g.rect(HUD.safeX, REEL_HUD.barY, barW, 12);
  g.fill(meta.rgb.r, meta.rgb.g, meta.rgb.b, 245 * reel.barAlpha);
  g.rect(HUD.safeX, REEL_HUD.barY, barW * reel.barValue, 12);
  g.stroke(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 220);
  g.strokeWeight(2);
  g.line(keplerX, REEL_HUD.barY - 10, keplerX, REEL_HUD.barY + 22);
  g.noStroke();
  g.textSize(18);
  g.textAlign(LEFT, CENTER);
  g.fill(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 230);
  g.text("MAX 74.05%", keplerX + 10, REEL_HUD.barY + 6);

  compositeHUD(g);
}

function drawMarkerShape(g, kind, cx, cy, size, rgb, alpha) {
  g.push();
  g.fill(rgb.r, rgb.g, rgb.b, alpha);
  g.noStroke();
  const r = size * 0.5;
  if (kind === "square") {
    g.rect(cx - r, cy - r, size, size);
  } else if (kind === "diamond") {
    g.quad(cx, cy - r * 1.2, cx + r * 1.2, cy, cx, cy + r * 1.2, cx - r * 1.2, cy);
  } else if (kind === "triangle") {
    g.triangle(cx, cy - r * 1.15, cx + r * 1.1, cy + r * 0.95, cx - r * 1.1, cy + r * 0.95);
  } else if (kind === "hexagon") {
    g.beginShape();
    for (let k = 0; k < 6; k++) {
      const a = (TAU * k) / 6 - Math.PI / 6;
      g.vertex(cx + r * 1.1 * Math.cos(a), cy + r * 1.1 * Math.sin(a));
    }
    g.endShape(CLOSE);
  } else {
    g.circle(cx, cy, size);
  }
  g.pop();
}

function drawLegend(g, lat, fs) {
  const x = HUD.safeX + 18;
  let y = HUD.stageTop + 18;
  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textAlign(LEFT, CENTER);
  g.textSize(20);

  const items = [];
  if (fs.colorMode === "config") {
    items.push([lat.meta.marker, lat.meta.rgb, `${lat.meta.shortName} LATTICE`]);
  } else if (fs.colorMode === "layer") {
    items.push(["circle", RGB.LAYER_A, "LAYER A"]);
    items.push(["circle", RGB.LAYER_B, "LAYER B"]);
    if (lat.type === "FCC") items.push(["circle", RGB.LAYER_C, "LAYER C"]);
  } else {
    items.push(["circle", INK, "FOCAL SPHERE"]);
    items.push(["circle", lat.meta.rgb, "NEIGHBORS / SHELL"]);
  }
  if (fs.contacts) items.push(["diamond", RGB.CONTACT, "TANGENT CONTACT"]);
  if (fs.voids) {
    if (lat.type === "SC") items.push(["square", RGB.CONTACT, "CUBIC VOID"]);
    else {
      items.push(["diamond", RGB.SECTION, "OCTAHEDRAL VOID"]);
      items.push(["triangle", RGB.BCC, "TETRAHEDRAL VOID"]);
    }
  }
  if (fs.section) items.push(["square", RGB.SECTION, "SECTION PLANE"]);

  for (const [shape, col, text] of items) {
    drawMarkerShape(g, shape, x + 7, y + 10, 11, col, 240);
    g.noStroke();
    g.fill(INK.r, INK.g, INK.b, 215);
    g.text(text, x + 22, y + 10);
    y += 28;
  }
}

function drawScreenFinish() {
  if (REEL) {
    drawReelHUD();
    return;
  }
  const g = hudPg;
  const fs = frameState;
  const lat = getLattice(fs.primaryType, PARAMS.size);
  const cam = currentCamera();
  const basis = cameraBasis(cam);
  const meta = lat.meta;

  g.clear();
  g.image(staticHudPg, 0, 0);

  // Header dynamic mode tag
  g.noStroke();
  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(22);
  g.textAlign(RIGHT, TOP);
  g.fill(meta.rgb.r, meta.rgb.g, meta.rgb.b, 240);
  const modeLabel = fs.colorMode === "config" ? "COLOR · CONFIGURATION" : (fs.colorMode === "layer" ? "COLOR · STACKING LAYER" : "COLOR · ANALYSIS");
  g.text(modeLabel, HUD.rightX, HUD.titleY + 70);

  // Phase / status strip & loop track
  g.textAlign(LEFT, TOP);
  g.fill(INK.r, INK.g, INK.b, 240 * (CUT && CUT_KIND !== "tour" && sim.mode === "tour" ? captionFade(loopProgress) : 1));
  g.text(fs.sceneLabel, HUD.safeX, HUD.phaseY);
  g.textAlign(RIGHT, TOP);
  g.fill(fs.densityValid ? RGB.FCC.r : RGB.BCC.r, fs.densityValid ? RGB.FCC.g : RGB.BCC.g, fs.densityValid ? RGB.FCC.b : RGB.BCC.b, 235);
  g.text(fs.stateTag, HUD.rightX, HUD.phaseY);

  const progress = sim.mode === "tour"
    ? clamp(Math.round(loopProgress * LOOP_FRAMES) / (LOOP_FRAMES - 1), 0, 1)
    : loopProgress;
  const trackX = HUD.safeX + (HUD.rightX - HUD.safeX) * progress;
  g.stroke(INK.r, INK.g, INK.b, 70);
  g.strokeWeight(1);
  g.line(HUD.safeX, HUD.trackY, HUD.rightX, HUD.trackY);
  g.stroke(meta.rgb.r, meta.rgb.g, meta.rgb.b, 230);
  g.strokeWeight(2.4);
  g.line(HUD.safeX, HUD.trackY, trackX, HUD.trackY);
  g.noStroke();
  g.fill(INK.r, INK.g, INK.b, 245);
  g.circle(trackX, HUD.trackY, 8);

  // Stage overlays: axis tripod, legend, projected callouts, captions
  drawAxisTripod(g, lat, basis);
  drawLegend(g, lat, fs);

  if (PARAMS.notes) {
    for (const c of projectedCallouts) {
      g.textSize(20);
      const labelW = g.textWidth(c.label) + 6;
      let dx = c.dx;
      if (dx > 0 && c.x + dx + labelW > HUD.rightX) dx = -Math.abs(dx);
      else if (dx < 0 && c.x + dx - labelW < HUD.safeX) dx = Math.abs(dx);
      const tx = clamp(c.x + dx, HUD.safeX + 12, HUD.rightX - 12);
      const ty = clamp(c.y + c.dy, HUD.stageTop + 26, HUD.captionY - 46);
      const fade = c.fade ?? 1;
      g.stroke(c.color.r, c.color.g, c.color.b, 210 * fade);
      g.strokeWeight(1.4);
      g.line(c.x, c.y, tx, ty);
      g.noStroke();
      g.fill(c.color.r, c.color.g, c.color.b, 245 * fade);
      g.circle(c.x, c.y, 7);
      g.textAlign(tx >= c.x ? LEFT : RIGHT, BOTTOM);
      g.text(c.label, tx + (tx >= c.x ? 6 : -6), ty - 4);
    }
  }

  // Stage editorial caption
  g.noStroke();
  g.textAlign(CENTER, CENTER);
  const capA = sim.mode === "tour" ? captionFade(loopProgress) : 1;
  g.textSize(24);
  g.fill(INK.r, INK.g, INK.b, 235 * capA);
  g.text(fs.caption1, W / 2, HUD.captionY - 14);
  g.textSize(21);
  g.fill(MUTED.r, MUTED.g, MUTED.b, 230 * capA);
  g.text(fs.caption2, W / 2, HUD.captionY + 18);

  // Structured Data Section (3x2 grid)
  const cols = HUD.dataCols;
  const valid = fs.densityValid;
  const rows = [
    [
      ["PACKING CONFIGURATION", `${meta.shortName} · ${meta.name.split(" ")[0]}`, meta.rgb],
      ["PACKING DENSITY", valid ? `${meta.densityExpr} ≈ ${(meta.density * 100).toFixed(2)}%` : "---", valid ? meta.rgb : MUTED],
      ["VOID FRACTION", valid ? `${(meta.voidFraction * 100).toFixed(2)}%` : "---", valid ? INK : MUTED],
    ],
    [
      ["COORDINATION NUMBER", valid ? `${meta.coordination}` : "---", valid ? INK : MUTED],
      ["STACKING SEQUENCE", `${meta.stacking} · ${meta.stackingDir}`, INK],
      ["LATTICE PARAMETERS", meta.latticeParamText, INK],
    ],
  ];

  const rowYs = [HUD.dataRow1Y, HUD.dataRow2Y];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 3; c++) {
      const [label, val, valCol] = rows[r][c];
      g.textAlign(LEFT, TOP);
      g.textSize(19);
      g.fill(MUTED.r, MUTED.g, MUTED.b, 220);
      g.text(label, cols[c], rowYs[r]);
      g.textSize(23);
      g.fill(valCol.r, valCol.g, valCol.b, 245);
      g.text(val, cols[c], rowYs[r] + 26);
    }
  }

  // Lower Section: Comparative Density Bars + Kepler Limit Line
  const barLeft = 328;
  const barWidth = HUD.lowRightX - barLeft - 14;
  const keplerX = barLeft + barWidth * KEPLER_DENSITY;
  const topBarY = HUD.compFirstBarY;
  const botBarY = HUD.compFirstBarY + 3 * HUD.compRowStep + 22;

  g.stroke(RGB.FCC.r, RGB.FCC.g, RGB.FCC.b, 140);
  g.strokeWeight(1.2);
  for (let y = topBarY - 6; y < botBarY + 4; y += 8) {
    g.line(keplerX, y, keplerX, Math.min(y + 4, botBarY + 4));
  }

  for (let i = 0; i < CONFIG_KEYS.length; i++) {
    const key = CONFIG_KEYS[i];
    const m = LATTICE_META[key];
    const y = HUD.compFirstBarY + i * HUD.compRowStep;
    const isActive = key === fs.primaryType && !fs.secondaryType;
    const alpha = isActive ? 255 : 130;

    drawMarkerShape(g, m.marker, HUD.safeX + 8, y + 11, 11, m.rgb, alpha);
    g.noStroke();
    g.textAlign(LEFT, CENTER);
    g.textSize(22);
    g.fill(isActive ? INK.r : MUTED.r, isActive ? INK.g : MUTED.g, isActive ? INK.b : MUTED.b, alpha);
    g.text(`${m.shortName.padEnd(3, " ")} — ${(m.density * 100).toFixed(2)}%`, HUD.safeX + 26, y + 11);

    // Track & filled bar
    g.fill(INK.r, INK.g, INK.b, 18);
    g.rect(barLeft, y + 5, barWidth, 12);
    g.fill(m.rgb.r, m.rgb.g, m.rgb.b, isActive ? 245 : 120);
    g.rect(barLeft, y + 5, barWidth * m.density, 12);

    if (isActive) {
      g.fill(INK.r, INK.g, INK.b, 240);
      g.rect(barLeft + barWidth * m.density - 1.5, y + 2, 3, 18);
    }
  }

  compositeHUD(g);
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
// AUDIT & DETERMINISTIC VERIFICATION (?audit=1)
// ================================================================

function auditTypography() {
  const g = hudPg;
  const maxWidth = HUD.rightX - HUD.safeX;
  g.textFont("Georgia");
  g.textStyle(BOLD);
  g.textSize(72);
  const titleW = g.textWidth("KEPLER");

  g.textFont("monospace");
  g.textStyle(NORMAL);
  g.textSize(32);
  const subW = g.textWidth("THE GEOMETRY OF DENSITY");

  g.textSize(23);
  const paramChecks = CONFIG_KEYS.map((k) => g.textWidth(LATTICE_META[k].latticeParamText));
  const maxParamW = Math.max(...paramChecks);

  return {
    titleW: Math.round(titleW),
    subW: Math.round(subW),
    maxParamW: Math.round(maxParamW),
    col3Width: HUD.lowRightX - HUD.dataCols[2],
    availableWidth: maxWidth,
    fits: titleW <= maxWidth && subW <= maxWidth && maxParamW <= (HUD.lowRightX - HUD.dataCols[2]),
  };
}

function auditFraming() {
  const results = [];
  for (const key of CONFIG_KEYS) {
    const lat = getLattice(key, 3);
    let top = Infinity;
    let bottom = -Infinity;
    let left = Infinity;
    let right = -Infinity;
    for (let f = 0; f < 12; f++) {
      const p = f / 12;
      const basis = cameraBasis({
        az: CAMERA.baseAz + 0.42 * Math.sin(TAU * p),
        el: CAMERA.baseEl + 0.14 * (1 - Math.cos(TAU * p)),
        d: CAMERA.baseDist,
      });
      for (const s of lat.spheres) {
        const pt = projectMathPoint(basis, s.pos);
        const rPx = ((H / 2) * basis.f * R) / pt[2];
        top = Math.min(top, pt[1] - rPx);
        bottom = Math.max(bottom, pt[1] + rPx);
        left = Math.min(left, pt[0] - rPx);
        right = Math.max(right, pt[0] + rPx);
      }
    }
    results.push({
      type: key,
      top: Math.round(top),
      bottom: Math.round(bottom),
      left: Math.round(left),
      right: Math.round(right),
      clearsStage: top > HUD.stageTop && bottom < HUD.captionY - 26 && left > HUD.safeX && right < HUD.rightX,
    });
  }
  return results;
}

function auditLoopSeam() {
  const snap = (p) => {
    computeTourState(p);
    const fs = frameState;
    return [
      fs.primaryAlpha, fs.secondaryAlpha, fs.sectionSweep, fs.exploded, fs.layerDropZ,
      fs.cam.az, fs.cam.el, fs.cam.d,
      fs.primaryType === "SC" ? 1 : 0,
    ];
  };
  const s0 = snap(0);
  const s1 = snap(1);
  const seamExact = Math.max(...s0.map((v, i) => Math.abs(v - s1[i])));
  computeTourState(0);
  const phase0 = frameState.sceneLabel;
  computeTourState(0.99999);
  const phaseEnd = frameState.sceneLabel;
  return { seamExact, phase0, phaseEnd, ok: seamExact < 1e-9 };
}

function runAudit() {
  const typography = auditTypography();
  const framing = auditFraming();
  const seam = auditLoopSeam();
  const math = CONFIG_KEYS.map((k) => LATTICE_CACHE.get(`${k}_3`).verification);
  const report = {
    typography,
    framing,
    seam,
    math,
    ok: typography.fits && framing.every((f) => f.clearsStage) && seam.ok && math.every((m) => m.ok),
  };
  console.log("[kepler audit]", JSON.stringify(report, null, 2));
  return report;
}

function renderAt(p) {
  sim.mode = "tour";
  forcedLoopProgress = p;
  redraw();
  forcedLoopProgress = NaN;
}

// ================================================================
// UI, URL PARAMS & LOOP CLOCK
// ================================================================

function urlParam(name) {
  return typeof window !== "undefined" ? new URLSearchParams(window.location.search).get(name) : null;
}

const previewParam = urlParam("preview");
const previewProgress = previewParam === null ? NaN : Number(previewParam);
const auditParam = urlParam("audit");

function applyUrlParams() {
  const cfg = urlParam("config");
  if (cfg && LATTICE_META[cfg.toUpperCase()]) {
    PARAMS.config = cfg.toUpperCase();
    sim.mode = "interactive";
  }
  const col = urlParam("color");
  if (col && COLOR_MODES.includes(col)) {
    PARAMS.colorMode = col;
    sim.mode = "interactive";
  }
  for (const flag of ["unitCell", "contacts", "voids", "section"]) {
    if (urlParam(flag) === "1") {
      PARAMS[flag] = true;
      sim.mode = "interactive";
    }
  }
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

function enterInteractive() {
  if (sim.mode !== "interactive") {
    sim.mode = "interactive";
    const lat = getLattice(PARAMS.config, PARAMS.size);
    PARAMS.revealLayers = lat.numLayers;
  }
}

function bindUI() {
  const startBtn = getElement("startBtn");
  const stopBtn = getElement("stopBtn");
  if (startBtn) startBtn.onclick = startRecording;
  if (stopBtn) stopBtn.onclick = stopRecording;

  const onClick = (id, fn) => {
    const el = getElement(id);
    if (el) el.onclick = fn;
  };

  onClick("tourBtn", () => {
    if (isRecording) return;
    sim.mode = sim.mode === "tour" ? "interactive" : "tour";
    if (sim.mode === "tour") sim.paused = false;
    syncControls();
  });
  onClick("reelBtn", () => {
    if (isRecording) return;
    const q = new URLSearchParams(window.location.search);
    if (REEL) q.delete("reel");
    else q.set("reel", "1");
    window.location.search = q.toString();
  });
  onClick("cutBtn", () => {
    if (isRecording) return;
    const q = new URLSearchParams(window.location.search);
    q.delete("reel");
    if (CUT) q.set("cut", "0");
    else q.delete("cut");
    window.location.search = q.toString();
  });
  onClick("pauseBtn", togglePause);
  onClick("cameraBtn", resetCamera);
  onClick("resetBtn", resetSimulator);

  for (const key of CONFIG_KEYS) {
    onClick(`cfg-${key}`, () => {
      if (isRecording) return;
      PARAMS.config = key;
      enterInteractive();
      PARAMS.revealLayers = getLattice(key, PARAMS.size).numLayers;
      syncControls();
    });
  }

  for (const mode of COLOR_MODES) {
    onClick(`col-${mode}`, () => {
      if (isRecording) return;
      PARAMS.colorMode = mode;
      enterInteractive();
      syncControls();
    });
  }

  const bindSlider = (id, key, onChange) => {
    const el = getElement(id);
    if (!el) return;
    el.oninput = () => {
      PARAMS[key] = Number(el.value);
      enterInteractive();
      if (onChange) onChange();
      syncControls();
    };
  };

  bindSlider("sizeSlider", "size", () => {
    const lat = getLattice(PARAMS.config, PARAMS.size);
    PARAMS.revealLayers = lat.numLayers;
  });
  bindSlider("layersSlider", "revealLayers");
  bindSlider("sectionSlider", "sectionSweep", () => { PARAMS.section = true; });
  bindSlider("explodedSlider", "exploded");

  const bindToggle = (id, key, entersInteractive = true) => {
    const el = getElement(id);
    if (!el) return;
    el.onchange = () => {
      PARAMS[key] = el.checked;
      if (entersInteractive) enterInteractive();
      syncControls();
    };
  };

  bindToggle("toggleUnitCell", "unitCell");
  bindToggle("toggleContacts", "contacts");
  bindToggle("toggleVoids", "voids");
  bindToggle("toggleSection", "section");
  bindToggle("toggleAxes", "axes", false);
  bindToggle("toggleNotes", "notes", false);
}

function togglePause() {
  if (isRecording) return;
  sim.paused = !sim.paused;
  syncControls();
}

function resetCamera() {
  if (isRecording) return;
  sim.dragYaw = 0;
  sim.dragTilt = 0;
  sim.zoomScale = 1.0;
}

function resetSimulator() {
  if (isRecording) return;
  Object.assign(PARAMS, DEFAULT_PARAMS);
  sim.mode = "tour";
  sim.paused = false;
  sim.playhead = 0;
  resetCamera();
  setLoop(0);
  syncControls();
}

function syncControls() {
  const lat = getLattice(PARAMS.config, PARAMS.size);
  const reelBtn = getElement("reelBtn");
  if (reelBtn) {
    reelBtn.classList.toggle("active", REEL);
    reelBtn.textContent = REEL ? "Reel: On" : "Reel: Off";
  }
  const cutBtn = getElement("cutBtn");
  if (cutBtn) {
    cutBtn.classList.toggle("active", CUT);
    cutBtn.textContent = CUT ? "15s Cut: On" : "15s Cut: Off";
  }
  const tourBtn = getElement("tourBtn");
  if (tourBtn) {
    tourBtn.classList.toggle("active", sim.mode === "tour");
    tourBtn.textContent = sim.mode === "tour" ? "Tour: On" : "Tour: Off";
  }
  setText("pauseBtn", sim.paused ? "Play" : "Pause");

  for (const key of CONFIG_KEYS) {
    const btn = getElement(`cfg-${key}`);
    if (!btn) continue;
    btn.className = PARAMS.config === key && sim.mode === "interactive" ? `active-${key.toLowerCase()}` : "";
    btn.disabled = isRecording;
  }

  for (const mode of COLOR_MODES) {
    const btn = getElement(`col-${mode}`);
    if (!btn) continue;
    btn.className = PARAMS.colorMode === mode && sim.mode === "interactive" ? "active" : "";
    btn.disabled = isRecording;
  }

  const sizeEl = getElement("sizeSlider");
  if (sizeEl) sizeEl.value = PARAMS.size;
  setText("sizeValue", `${PARAMS.size}`);

  const layersEl = getElement("layersSlider");
  if (layersEl) {
    layersEl.max = lat.numLayers;
    layersEl.value = clamp(PARAMS.revealLayers, 1, lat.numLayers);
  }
  setText("layersValue", `${clamp(PARAMS.revealLayers, 1, lat.numLayers)} / ${lat.numLayers}`);

  const secEl = getElement("sectionSlider");
  if (secEl) secEl.value = PARAMS.sectionSweep;
  setText("sectionValue", PARAMS.sectionSweep.toFixed(2));

  const expEl = getElement("explodedSlider");
  if (expEl) expEl.value = PARAMS.exploded;
  setText("explodedValue", PARAMS.exploded.toFixed(2));

  const setCheck = (id, val) => {
    const el = getElement(id);
    if (el) el.checked = val;
  };
  setCheck("toggleUnitCell", PARAMS.unitCell);
  setCheck("toggleContacts", PARAMS.contacts);
  setCheck("toggleVoids", PARAMS.voids);
  setCheck("toggleSection", PARAMS.section);
  setCheck("toggleAxes", PARAMS.axes);
  setCheck("toggleNotes", PARAMS.notes);

  for (const id of [
    "tourBtn", "reelBtn", "pauseBtn", "cameraBtn", "resetBtn",
    "sizeSlider", "layersSlider", "sectionSlider", "explodedSlider",
    "toggleUnitCell", "toggleContacts", "toggleVoids", "toggleSection",
  ]) {
    setDisabled(id, isRecording);
  }
}

function updateLiveUI() {
  if (frameCount % 6 !== 0) return;
  const fs = frameState;
  const lat = getLattice(fs.primaryType, PARAMS.size);
  setText("stateValue", `${fs.primaryType} · ${fs.stateTag}`);
  setText("densityValue", fs.densityValid ? `${(lat.meta.density * 100).toFixed(2)}% (CN ${lat.meta.coordination})` : "---");
  setText("spheresValue", `${lat.spheres.length}`);
  setText("costValue", sim.frameCost.toFixed(1));
}

function updateStaticUI() {
  setText("maxDuration", MAX_DURATION);
  setText("canvasSize", `${W} × ${H}`);
  setText("maxFrames", MAX_FRAMES);
}

function updateLoopTime() {
  if (Number.isFinite(forcedLoopProgress)) {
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
  sim.dragTilt = clamp(sim.dragTilt + dy * 0.0045, -1.1, 1.1);
  return false;
}

function mouseWheel(event) {
  if (isRecording || !event || event.target !== canvasEl) return true;
  sim.zoomScale = clamp(sim.zoomScale * (1 + event.deltaY * 0.0008), 0.55, 1.8);
  return false;
}

function keyReleased() {
  if (key === "h" || key === "H") {
    const c = getElement("controls");
    if (c) c.hidden = !c.hidden;
    return false;
  }
  if (key === "r" || key === "R") {
    if (isRecording) stopRecording();
    else startRecording();
    return false;
  }
  if (key === "s" || key === "S") {
    saveCanvas(`kepler_density${REEL ? "_reel" : (CUT ? `_cut_${CUT_KIND}` : "")}_${getTimestamp()}`, "png");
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
  if (key >= "1" && key <= "4") {
    PARAMS.config = CONFIG_KEYS[Number(key) - 1];
    enterInteractive();
    PARAMS.revealLayers = getLattice(PARAMS.config, PARAMS.size).numLayers;
    syncControls();
    return false;
  }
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
    anchor.download = `kepler_density${REEL ? "_reel" : (CUT ? `_cut_${CUT_KIND}` : "")}_${getTimestamp()}.mp4`;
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
