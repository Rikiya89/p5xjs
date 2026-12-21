"use strict";

// Tautochrone — pure mechanics, no p5. Inverted cycloid in screen coordinates
// (y points down, gravity points down), measured relative to (cx, cy):
//   x(θ) = a (θ + sin θ),   y(θ) = a (1 + cos θ),   θ ∈ [−π, π], θ = 0 lowest.
// Signed arc length from the lowest point:  s(θ) = 4a sin(θ/2).
// Released from rest:  s(t) = s₀ cos(ωt),  ω = √(g / 4a),  arrival T = π√(a/g).

// Six releases ordered by starting height, highest first (P₁ … P₆).
// Signed arc-length fractions σ = s₀ / 4a; height above the lowest point = 2a σ².
// P₁ sits at −0.90 so its release circle stays inside the 84 px margin.
const RELEASES = [-0.90, 0.84, -0.68, 0.55, -0.36, 0.24];

// Frame timeline of the 480-frame loop. The true release instant sits PREROLL
// frames before frame 0 (at frame RELEASE = FRAMES − PREROLL), so the descent
// is already moving on frame 0 and runs continuously across the loop seam.
const TIMELINE = {
  fps: 60,
  frames: 480,
  arrival: 240,
  preroll: 36,
  holdEnd: 390,
  release: 444,
};
TIMELINE.descentFrames = TIMELINE.arrival + TIMELINE.preroll;

const Tautochrone = {
  RELEASES,
  TIMELINE,

  point(out, a, theta) {
    out.x = a * (theta + Math.sin(theta));
    out.y = a * (1 + Math.cos(theta));
    return out;
  },

  // Unit normal pointing into the bowl (towards the centre of curvature).
  inwardNormal(out, theta) {
    out.x = -Math.sin(theta / 2);
    out.y = -Math.cos(theta / 2);
    return out;
  },

  arcLength(a, theta) {
    return 4 * a * Math.sin(theta / 2);
  },

  thetaFromArc(a, s) {
    return 2 * Math.asin(Math.max(-1, Math.min(1, s / (4 * a))));
  },

  heightAboveLowest(a, theta) {
    return a * (1 - Math.cos(theta));
  },

  omega(a, g) {
    return Math.sqrt(g / (4 * a));
  },

  arrivalTime(a, g) {
    return Math.PI * Math.sqrt(a / g);
  },

  // Gravity that makes the common arrival time equal `seconds`: T = π√(a/g).
  gravityFor(a, seconds) {
    return a * (Math.PI / seconds) ** 2;
  },

  // Exact release-from-rest solution at physical time t ≥ 0 since release.
  arcAt(s0, a, g, t) {
    return s0 * Math.cos(this.omega(a, g) * t);
  },

  // Physical time since release for loop frame f ∈ [0, frames), or null outside
  // the descent window. One map shared by every particle: no per-particle timing.
  descentTime(f) {
    const { fps, arrival, release, frames } = TIMELINE;
    if (f >= release) return (f - release) / fps;
    if (f <= arrival) return (f + frames - release) / fps;
    return null;
  },

  // Common arrival time in seconds (release → frame 240).
  descentSeconds() {
    return TIMELINE.descentFrames / TIMELINE.fps;
  },
};

if (typeof module !== "undefined") module.exports = Tautochrone;
