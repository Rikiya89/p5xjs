"use strict";

// Napoleon's theorem — pure geometry, no p5. Points are { x, y } objects that
// are allocated once and rewritten in place every frame.
const SQRT3 = Math.sqrt(3);

// Each vertex: polar angle and radius as sums of integer harmonics of θ = 2π·t,
// so frame 0 and frame LOOP_FRAMES are identical.
const MOTION = {
  vertices: [
    { angle: -105, radius: 0.71, swing: [[1, 15, 0.2], [2, 5, 1.9]], breathe: [[1, 0.16, 2.4]] },
    { angle: 146, radius: 1.29, swing: [[1, 22, 2.3], [3, 4, 0.6]], breathe: [[2, 0.13, 0.8]] },
    { angle: -5, radius: 1.21, swing: [[2, 13, 4.1], [1, 7, 1.2]], breathe: [[1, 0.14, 5.0]] },
  ],
  rotation: [[1, 0.1, 0.7]],
  // Constant turn that lays the loop's widest spread along the stage's long (x) axis.
  orientation: 126,
};

const Napoleon = {
  SQRT3,
  MOTION,

  point(x = 0, y = 0) {
    return { x, y };
  },

  createState() {
    const pts = (n) => Array.from({ length: n }, () => ({ x: 0, y: 0 }));
    return {
      V: pts(3),
      winding: 1,
      area: 0,
      centroid: { x: 0, y: 0 },
      outer: { apex: pts(3), G: pts(3), d: [0, 0, 0], side: 0, area: 0 },
      inner: { apex: pts(3), G: pts(3), d: [0, 0, 0], side: 0, area: 0 },
      fermat: { x: 0, y: 0 },
      sides: [0, 0, 0],
      rotation: 0,
    };
  },

  harmonic(terms, theta) {
    let sum = 0;
    for (const [k, amp, phase] of terms) sum += amp * Math.sin(k * theta + phase);
    return sum;
  },

  // Original triangle at loop progress t ∈ [0, 1), centroid at the origin.
  vertices(out, t) {
    const theta = 2 * Math.PI * t;
    const rot = this.harmonic(MOTION.rotation, theta) + MOTION.orientation * Math.PI / 180;
    let cx = 0;
    let cy = 0;
    MOTION.vertices.forEach((v, i) => {
      const a = (v.angle + this.harmonic(v.swing, theta)) * Math.PI / 180 + rot;
      const r = v.radius * (1 + this.harmonic(v.breathe, theta));
      out.V[i].x = r * Math.cos(a);
      out.V[i].y = r * Math.sin(a);
      cx += out.V[i].x / 3;
      cy += out.V[i].y / 3;
    });
    for (const p of out.V) {
      p.x -= cx;
      p.y -= cy;
    }
    out.rotation = rot;
    return out;
  },

  // Twice the signed area: > 0 when P→Q→R turns counter-clockwise in the
  // same coordinate frame the points live in.
  cross(p, q, r) {
    return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  },

  // D = P + R(sign·π/3)(Q − P)
  apex(out, p, q, sign) {
    const c = 0.5;
    const s = sign * SQRT3 / 2;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    out.x = p.x + c * dx - s * dy;
    out.y = p.y + s * dx + c * dy;
    return out;
  },

  centroid(out, p, q, r) {
    out.x = (p.x + q.x + r.x) / 3;
    out.y = (p.y + q.y + r.y) / 3;
    return out;
  },

  dist(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y);
  },

  // Equilateral triangle on the side opposite each vertex k: (V[k+1], V[k+2]).
  // R(+w·π/3) turns the side toward V[k] (inward); R(−w·π/3) turns away (outward).
  buildFamily(family, V, sign) {
    for (let k = 0; k < 3; k++) {
      const p = V[(k + 1) % 3];
      const q = V[(k + 2) % 3];
      this.apex(family.apex[k], p, q, sign);
      this.centroid(family.G[k], p, q, family.apex[k]);
    }
    for (let k = 0; k < 3; k++) family.d[k] = this.dist(family.G[(k + 1) % 3], family.G[(k + 2) % 3]);
    family.side = (family.d[0] + family.d[1] + family.d[2]) / 3;
    family.area = Math.abs(this.cross(family.G[0], family.G[1], family.G[2])) / 2;
  },

  // Lines V[k] → outward apex D[k] concur at the first isogonic (Fermat) point.
  intersect(out, a, b, c, d) {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const den = rx * sy - ry * sx;
    const u = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    out.x = a.x + u * rx;
    out.y = a.y + u * ry;
    return out;
  },

  construct(state) {
    const { V } = state;
    const twiceArea = this.cross(V[0], V[1], V[2]);
    state.winding = Math.sign(twiceArea) || 1;
    state.area = Math.abs(twiceArea) / 2;
    this.centroid(state.centroid, V[0], V[1], V[2]);
    for (let k = 0; k < 3; k++) state.sides[k] = this.dist(V[(k + 1) % 3], V[(k + 2) % 3]);
    this.buildFamily(state.outer, V, -state.winding);
    this.buildFamily(state.inner, V, state.winding);
    this.intersect(state.fermat, V[0], state.outer.apex[0], V[1], state.outer.apex[1]);
    return state;
  },

  at(state, t) {
    return this.construct(this.vertices(state, t));
  },

  // Closed forms used as an independent check of the construction.
  expectedSides(state) {
    const [a, b, c] = state.sides;
    const mean = (a * a + b * b + c * c) / 6;
    const lift = 2 * state.area / SQRT3;
    return { outer: Math.sqrt(mean + lift), inner: Math.sqrt(Math.max(0, mean - lift)) };
  },

  interiorAngles(state, out = [0, 0, 0]) {
    const { V } = state;
    for (let k = 0; k < 3; k++) {
      const p = V[k];
      const q = V[(k + 1) % 3];
      const r = V[(k + 2) % 3];
      const dot = (q.x - p.x) * (r.x - p.x) + (q.y - p.y) * (r.y - p.y);
      out[k] = Math.acos(clampUnit(dot / (this.dist(p, q) * this.dist(p, r))));
    }
    return out;
  },
};

function clampUnit(v) {
  return Math.max(-1, Math.min(1, v));
}

if (typeof module !== "undefined") module.exports = Napoleon;
