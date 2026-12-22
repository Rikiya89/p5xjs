"use strict";

// The nine-point circle — pure geometry, no p5. Points are { x, y } objects that
// are allocated once and rewritten in place every frame.

// The triangle is parameterised by its interior angles, so it can be kept acute by
// construction instead of by clamping. Every term is [harmonic k, amplitude, phase] of
// θ = 2π·t with integer k: frame 0 and frame LOOP are identical, with equal velocity.
// The order A < B < C never changes. Any swap would pass through an isosceles triangle,
// where a midpoint and an altitude foot merge.
const MOTION = {
  // Smallest angle: lowest at 7 s, the most distorted triangle.
  angleA: { mean: 40.96, terms: [[1, 7.53, 0.784], [2, 2.2, 1.544]] },      // degrees
  // Largest angle, out of phase with A so the shape path is a loop, not a there-and-back.
  angleC: { mean: 76.48, terms: [[1, 2.76, 4.701], [2, 3.46, 4.803]] },     // degrees; B = 180° − A − C
  radius: { mean: 1, terms: [[1, 0.107, 0.29], [2, 0.024, 5.729]] },        // circumradius R, relative units
  orientation: { mean: 34.8, terms: [[1, 5.57, 0.203], [2, 3.1, 3.932]] },  // degrees
};

const NinePoint = {
  MOTION,
  GROUPS: ["mid", "foot", "euler"],

  createState() {
    const pt = () => ({ x: 0, y: 0 });
    const pts = () => [pt(), pt(), pt()];
    return {
      V: pts(),       // A, B, C
      mid: pts(),     // midpoint of the side opposite vertex k
      foot: pts(),    // foot of the altitude from vertex k
      euler: pts(),   // midpoint of vertex k and the orthocentre
      circum: pt(),   // O
      ortho: pt(),    // H
      centre: pt(),   // N
      R: 0,
      r: 0,
    };
  },

  harmonic(track, theta) {
    let sum = track.mean;
    for (const [k, amp, phase] of track.terms) sum += amp * Math.sin(k * theta + phase);
    return sum;
  },

  // Triangle at loop progress t. By the inscribed-angle theorem, vertices placed on a
  // circle with arcs 2A, 2B, 2C between them have exactly the interior angles A, B, C.
  vertices(out, t) {
    const theta = 2 * Math.PI * t;
    const rad = Math.PI / 180;
    const a = this.harmonic(MOTION.angleA, theta) * rad;
    const c = this.harmonic(MOTION.angleC, theta) * rad;
    const R = this.harmonic(MOTION.radius, theta);
    // Vertex C sits at the orientation angle; A and B are one arc away on either side.
    const base = this.harmonic(MOTION.orientation, theta) * rad;
    const b = Math.PI - a - c;
    const polar = [base + 2 * b, base - 2 * a, base];
    // The circumcentre stays put, so the nine-point centre drifts as the shape changes.
    for (let k = 0; k < 3; k++) {
      out.V[k].x = R * Math.cos(polar[k]);
      out.V[k].y = R * Math.sin(polar[k]);
    }
    return out;
  },

  dist(p, q) {
    return Math.hypot(p.x - q.x, p.y - q.y);
  },

  midpoint(out, p, q) {
    out.x = (p.x + q.x) / 2;
    out.y = (p.y + q.y) / 2;
    return out;
  },

  // Orthogonal projection of p onto the line a–b.
  project(out, p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const u = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    out.x = a.x + u * dx;
    out.y = a.y + u * dy;
    return out;
  },

  intersect(out, a, b, c, d) {
    const rx = b.x - a.x;
    const ry = b.y - a.y;
    const sx = d.x - c.x;
    const sy = d.y - c.y;
    const u = ((c.x - a.x) * sy - (c.y - a.y) * sx) / (rx * sy - ry * sx);
    out.x = a.x + u * rx;
    out.y = a.y + u * ry;
    return out;
  },

  // Equidistance |P−A| = |P−B| = |P−C| written as a 2×2 linear system.
  circumcentre(out, [a, b, c]) {
    const bx = b.x - a.x;
    const by = b.y - a.y;
    const cx = c.x - a.x;
    const cy = c.y - a.y;
    const den = 2 * (bx * cy - by * cx);
    const b2 = bx * bx + by * by;
    const c2 = cx * cx + cy * cy;
    out.x = a.x + (cy * b2 - by * c2) / den;
    out.y = a.y + (bx * c2 - cx * b2) / den;
    return out;
  },

  // Everything below is derived from the three vertices alone. The nine points never
  // use N or r, so their agreement with the circle is a result, not an input.
  construct(state) {
    const { V, mid, foot, euler } = state;
    for (let k = 0; k < 3; k++) {
      const p = V[(k + 1) % 3];
      const q = V[(k + 2) % 3];
      this.midpoint(mid[k], p, q);
      this.project(foot[k], V[k], p, q);
    }
    this.intersect(state.ortho, V[0], foot[0], V[1], foot[1]);
    for (let k = 0; k < 3; k++) this.midpoint(euler[k], V[k], state.ortho);

    this.circumcentre(state.circum, V);
    this.midpoint(state.centre, state.circum, state.ortho); // N = (O + H) / 2
    state.R = this.dist(state.circum, V[0]);
    state.r = state.R / 2;
    return state;
  },

  at(state, t) {
    return this.construct(this.vertices(state, t));
  },

  // ---- Validation helpers: measure a constructed state, never modify it.

  interiorAngles({ V }) {
    return V.map((p, k) => {
      const q = V[(k + 1) % 3];
      const s = V[(k + 2) % 3];
      const dot = (q.x - p.x) * (s.x - p.x) + (q.y - p.y) * (s.y - p.y);
      const cross = (q.x - p.x) * (s.y - p.y) - (q.y - p.y) * (s.x - p.x);
      return Math.atan2(Math.abs(cross), dot) * 180 / Math.PI;
    });
  },

  // Largest | |P − N| − r | over the nine points.
  circleError(state) {
    let worst = 0;
    for (const group of this.GROUPS) {
      for (const p of state[group]) worst = Math.max(worst, Math.abs(this.dist(p, state.centre) - state.r));
    }
    return worst;
  },

  // Smallest distance between any two of the nine points.
  minSeparation(state) {
    const pts = [...state.mid, ...state.foot, ...state.euler];
    let least = Infinity;
    for (let i = 0; i < 9; i++) for (let j = i + 1; j < 9; j++) least = Math.min(least, this.dist(pts[i], pts[j]));
    return least;
  },
};

if (typeof module !== "undefined") module.exports = NinePoint;
