"use strict";

// KEPLER — THE GEOMETRY OF DENSITY
// Pure crystallographic lattice generator & mathematical verifier (zero p5 dependency).
// All coordinates are right-handed R³ with +Z as the vertical stacking axis:
//   SC  -> [001] AAA square stacking
//   BCC -> [001] ABAB square-offset stacking
//   FCC -> [111] ABCABC hexagonal close-packed stacking (conventional cube tilted on corner)
//   HCP -> [0001] ABAB hexagonal close-packed stacking

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.KeplerLattice = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const SQRT2 = Math.SQRT2;
  const SQRT3 = Math.sqrt(3);
  const SQRT6 = Math.sqrt(6);
  const KEPLER_DENSITY = Math.PI / (3 * SQRT2); // ≈ 0.740480489693061

  // Sphere radius in model units (diameter 2r = 1.0).
  const R = 0.5;
  const DIAMETER = 2 * R;
  const DIST_EPS = 1e-5;

  const COLORS = {
    SC: "#5B9DFF",
    BCC: "#F4B860",
    FCC: "#42D9A5",
    HCP: "#A78BFA",
    CONTACT: "#FF647C",
    SECTION: "#42D9E8",
    LAYER_A: "#5B9DFF",
    LAYER_B: "#42D9A5",
    LAYER_C: "#F4B860",
  };

  function hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const n = parseInt(clean, 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  const RGB = Object.fromEntries(
    Object.entries(COLORS).map(([k, v]) => [k, hexToRgb(v)])
  );

  // Analytical crystal metadata (computed from periodic unit cell, never finite cluster bbox).
  const LATTICE_META = {
    SC: {
      key: "SC",
      name: "SIMPLE CUBIC",
      shortName: "SC",
      density: Math.PI / 6,
      densityExpr: "π / 6",
      voidFraction: 1 - Math.PI / 6,
      coordination: 6,
      stacking: "AAA",
      stackingDir: "[001]",
      cellType: "PRIMITIVE CUBIC (Z = 1)",
      cellFormula: "8×(1/8) = 1 SPHERE",
      latticeParamText: "a = 2r",
      aOverR: 2,
      colorHex: COLORS.SC,
      rgb: RGB.SC,
      marker: "square",
    },
    BCC: {
      key: "BCC",
      name: "BODY-CENTERED CUBIC",
      shortName: "BCC",
      density: (SQRT3 * Math.PI) / 8,
      densityExpr: "√3·π / 8",
      voidFraction: 1 - (SQRT3 * Math.PI) / 8,
      coordination: 8,
      stacking: "ABAB (SQ)",
      stackingDir: "[001]",
      cellType: "CONVENTIONAL CUBIC (Z = 2)",
      cellFormula: "8×(1/8) + 1 = 2 SPHERES",
      latticeParamText: "a = 4r / √3",
      aOverR: 4 / SQRT3,
      colorHex: COLORS.BCC,
      rgb: RGB.BCC,
      marker: "diamond",
    },
    FCC: {
      key: "FCC",
      name: "FACE-CENTERED CUBIC",
      shortName: "FCC",
      density: KEPLER_DENSITY,
      densityExpr: "π / (3√2)",
      voidFraction: 1 - KEPLER_DENSITY,
      coordination: 12,
      stacking: "ABCABC",
      stackingDir: "[111]",
      cellType: "CONVENTIONAL CUBIC (Z = 4)",
      cellFormula: "8×(1/8) + 6×(1/2) = 4 SPHERES",
      latticeParamText: "a = 2√2 r",
      aOverR: 2 * SQRT2,
      colorHex: COLORS.FCC,
      rgb: RGB.FCC,
      marker: "triangle",
    },
    HCP: {
      key: "HCP",
      name: "HEXAGONAL CLOSE-PACKED",
      shortName: "HCP",
      density: KEPLER_DENSITY,
      densityExpr: "π / (3√2)",
      voidFraction: 1 - KEPLER_DENSITY,
      coordination: 12,
      stacking: "ABAB (HEX)",
      stackingDir: "[0001]",
      cellType: "HEXAGONAL PRISM (Z = 6)",
      cellFormula: "12×(1/6) + 2×(1/2) + 3 = 6 SPHERES",
      latticeParamText: "a = 2r · c/a = √(8/3)",
      aOverR: 2,
      colorHex: COLORS.HCP,
      rgb: RGB.HCP,
      marker: "hexagon",
    },
  };

  function dist3(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }

  function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function normalize3(v) {
    const n = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / n, v[1] / n, v[2] / n];
  }

  function add3(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }

  function sub3(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function scale3(v, s) {
    return [v[0] * s, v[1] * s, v[2] * s];
  }

  // Exact orthonormal basis mapping cubic [100],[010],[001] into R³ with [111] along +Z:
  //   e_x = (1, -1, 0)/√2   ([1-10])
  //   e_y = (1,  1,-2)/√6   ([11-2])
  //   e_z = (1,  1, 1)/√3   ([111])
  const EX_111 = [1 / SQRT2, -1 / SQRT2, 0];
  const EY_111 = [1 / SQRT6, 1 / SQRT6, -2 / SQRT6];
  const EZ_111 = [1 / SQRT3, 1 / SQRT3, 1 / SQRT3];

  function cubicTo111(p) {
    return [dot3(p, EX_111), dot3(p, EY_111), dot3(p, EZ_111)];
  }

  // Build convex polyhedron (vertices, edges, outward clip planes [nx, ny, nz, d])
  // for a box [minX..maxX] x [minY..maxY] x [minZ..maxZ], optionally transformed by fn.
  function buildBoxCell(minV, maxV, transformFn) {
    const rawVerts = [
      [minV[0], minV[1], minV[2]],
      [maxV[0], minV[1], minV[2]],
      [maxV[0], maxV[1], minV[2]],
      [minV[0], maxV[1], minV[2]],
      [minV[0], minV[1], maxV[2]],
      [maxV[0], minV[1], maxV[2]],
      [maxV[0], maxV[1], maxV[2]],
      [minV[0], maxV[1], maxV[2]],
    ];
    const vertices = transformFn ? rawVerts.map(transformFn) : rawVerts;
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];
    const faceIdx = [
      [0, 3, 2, 1], // -Z
      [4, 5, 6, 7], // +Z
      [0, 1, 5, 4], // -Y
      [2, 3, 7, 6], // +Y
      [0, 4, 7, 3], // -X
      [1, 2, 6, 5], // +X
    ];
    const planes = faceIdx.map((quad) => {
      const a = vertices[quad[0]];
      const b = vertices[quad[1]];
      const c = vertices[quad[2]];
      const n = normalize3(cross3(sub3(b, a), sub3(c, a)));
      // Ensure outward orientation relative to cell center
      const center = scale3(
        vertices.reduce((acc, v) => add3(acc, v), [0, 0, 0]),
        1 / vertices.length
      );
      const signed = dot3(sub3(a, center), n);
      const outN = signed >= 0 ? n : scale3(n, -1);
      return [outN[0], outN[1], outN[2], dot3(outN, a)];
    });
    return { vertices, edges, planes };
  }

  // Build hexagonal prism unit cell (Z = 6) centered at centerXY, spanning z0..z0+c.
  function buildHexPrismCell(centerXY, z0, c, apothemRadius) {
    const a = apothemRadius; // = 2r = DIAMETER
    const vertices = [];
    for (const z of [z0, z0 + c]) {
      for (let k = 0; k < 6; k++) {
        const ang = (Math.PI / 3) * k;
        vertices.push([
          centerXY[0] + a * Math.cos(ang),
          centerXY[1] + a * Math.sin(ang),
          z,
        ]);
      }
    }
    const edges = [];
    for (let k = 0; k < 6; k++) {
      edges.push([k, (k + 1) % 6]);
      edges.push([6 + k, 6 + ((k + 1) % 6)]);
      edges.push([k, 6 + k]);
    }
    const planes = [
      [0, 0, -1, -z0],
      [0, 0, 1, z0 + c],
    ];
    const apothem = (SQRT3 / 2) * a;
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 3) * k + Math.PI / 6;
      const nx = Math.cos(ang);
      const ny = Math.sin(ang);
      const px = centerXY[0] + apothem * nx;
      const py = centerXY[1] + apothem * ny;
      planes.push([nx, ny, 0, nx * px + ny * py]);
    }
    return { vertices, edges, planes };
  }

  function pointDistToUnitCell(p, planes) {
    let maxD = -Infinity;
    for (const pl of planes) {
      const d = p[0] * pl[0] + p[1] * pl[1] + p[2] * pl[2] - pl[3];
      if (d > maxD) maxD = d;
    }
    return maxD;
  }

  // Generate sphere positions, layer tags, and exact unit cell for a given lattice and size (2..4).
  function generateRawLattice(type, size = 3) {
    const spheres = [];
    let unitCell = null;
    let axes = [];
    let layerSpacing = DIAMETER;
    const layerLetters = type === "SC" ? ["A"] : (type === "FCC" ? ["A", "B", "C"] : ["A", "B"]);

    if (type === "SC") {
      const a = DIAMETER; // 2r
      layerSpacing = a;
      const n = Math.max(3, Math.min(5, size));
      const half = (n - 1) / 2;
      for (let k = 0; k < n; k++) {
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            spheres.push({
              pos: [(i - half) * a, (j - half) * a, (k - half) * a],
              layer: k,
              layerType: 0,
              layerLabel: "A",
            });
          }
        }
      }
      // Central unit cell
      const c0 = Math.floor((n - 1) / 2) - half;
      const minV = [c0 * a, c0 * a, c0 * a];
      const maxV = [(c0 + 1) * a, (c0 + 1) * a, (c0 + 1) * a];
      unitCell = buildBoxCell(minV, maxV);
      axes = [
        { label: "[100]", dir: [1, 0, 0] },
        { label: "[010]", dir: [0, 1, 0] },
        { label: "[001]", dir: [0, 0, 1] },
      ];
    } else if (type === "BCC") {
      const a = (4 * R) / SQRT3; // 4r / √3
      layerSpacing = a / 2;
      const n = Math.max(3, Math.min(5, size));
      const half = (n - 1) / 2;
      let layerIdx = 0;
      for (let k = 0; k < n; k++) {
        // Layer A (corners) at z = k * a
        for (let j = 0; j < n; j++) {
          for (let i = 0; i < n; i++) {
            spheres.push({
              pos: [(i - half) * a, (j - half) * a, (k - half) * a],
              layer: layerIdx,
              layerType: 0,
              layerLabel: "A",
            });
          }
        }
        layerIdx++;
        // Layer B (body centers) at z = (k + 0.5) * a
        if (k < n - 1) {
          for (let j = 0; j < n - 1; j++) {
            for (let i = 0; i < n - 1; i++) {
              spheres.push({
                pos: [(i + 0.5 - half) * a, (j + 0.5 - half) * a, (k + 0.5 - half) * a],
                layer: layerIdx,
                layerType: 1,
                layerLabel: "B",
              });
            }
          }
          layerIdx++;
        }
      }
      const c0 = Math.floor((n - 1) / 2) - half;
      const minV = [c0 * a, c0 * a, c0 * a];
      const maxV = [(c0 + 1) * a, (c0 + 1) * a, (c0 + 1) * a];
      unitCell = buildBoxCell(minV, maxV);
      axes = [
        { label: "[100]", dir: [1, 0, 0] },
        { label: "[010]", dir: [0, 1, 0] },
        { label: "[001]", dir: [0, 0, 1] },
      ];
    } else if (type === "FCC") {
      // Strict [111] vertical orientation:
      // Generate conventional cubic FCC lattice points and rotate via cubicTo111().
      // [111] interlayer spacing is a / √3 = 2√(2/3)r.
      const a = 2 * SQRT2 * R;
      const dz = a / SQRT3;
      layerSpacing = dz;
      const nLayers = Math.max(4, Math.min(6, size + 1)); // size=3->4 (ABCA), size=4->5 (ABCAB), size=5->6 (ABCABC)
      const radXY = (size === 3 ? 1.82 : size === 4 ? 2.25 : 2.75) * DIAMETER;
      const centerZ = ((nLayers - 1) / 2) * dz;

      // Scan integer half-cubic coordinates (u, v, w) where u+v+w is even (exact FCC condition!)
      // Layer index along [111] is L = (u + v + w) / 2!
      const seen = new Set();
      const range = nLayers + 5;
      for (let u = -range; u <= range; u++) {
        for (let v = -range; v <= range; v++) {
          for (let w = -range; w <= range; w++) {
            const sum = u + v + w;
            if ((sum & 1) !== 0) continue; // FCC condition: u,v,w either all even or 2 odd + 1 even
            const L = sum >> 1;
            if (L < 0 || L >= nLayers) continue;
            const cubic = [(u * a) / 2, (v * a) / 2, (w * a) / 2];
            const p = cubicTo111(cubic);
            // Center laterally around the middle layer's central atom
            // Wait: lateral center of layer L=1 is (0, 2r/√3), and of cubic (0,0,0)..(a,a,a) center is (0,0)!
            // Because [111] passes through (0,0,0) (Layer 0) and (a,a,a) (Layer 3) along X=0, Y=0!
            if (Math.hypot(p[0], p[1]) > radXY) continue;
            const key = `${u},${v},${w}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const lt = ((L % 3) + 3) % 3;
            spheres.push({
              pos: [p[0], p[1], p[2] - centerZ],
              layer: L,
              layerType: lt,
              layerLabel: layerLetters[lt],
              cubicCoord: cubic,
            });
          }
        }
      }

      // Conventional FCC cubic unit cell [0..a]^3 rotated into [111] frame, shifted by -centerZ!
      // Note: corners (0,0,0) and (a,a,a) lie exactly on X=0, Y=0 at Z=-centerZ and Z=3*dz-centerZ.
      unitCell = buildBoxCell([0, 0, 0], [a, a, a], (q) => {
        const r = cubicTo111(q);
        return [r[0], r[1], r[2] - centerZ];
      });

      axes = [
        { label: "[100]", dir: normalize3(cubicTo111([1, 0, 0])) },
        { label: "[010]", dir: normalize3(cubicTo111([0, 1, 0])) },
        { label: "[001]", dir: normalize3(cubicTo111([0, 0, 1])) },
        { label: "[111]", dir: [0, 0, 1] },
      ];
    } else if (type === "HCP") {
      // Exact ABAB hexagonal close-packed stacking along [0001] (+Z).
      const a = DIAMETER; // 2r
      const dz = Math.sqrt(2 / 3) * DIAMETER; // c / 2 = 2√(2/3)r
      const c = 2 * dz;
      layerSpacing = dz;
      const nLayers = Math.max(4, Math.min(6, size + 1));
      const radXY = (size === 3 ? 1.82 : size === 4 ? 2.25 : 2.75) * DIAMETER;
      const centerZ = ((nLayers - 1) / 2) * dz;

      // Basal vectors: a1 = (a, 0), a2 = (a/2, √3 a / 2)
      const a1 = [a, 0];
      const a2 = [a / 2, (SQRT3 / 2) * a];
      const bShift = [a / 2, -a / (2 * SQRT3)]; // same hollow set as FCC layer B → tour HCP→FCC swap is seamless

      for (let L = 0; L < nLayers; L++) {
        const lt = L % 2; // 0 = A, 1 = B
        const offX = lt === 1 ? bShift[0] : 0;
        const offY = lt === 1 ? bShift[1] : 0;
        const z = L * dz - centerZ;
        for (let i = -5; i <= 5; i++) {
          for (let j = -5; j <= 5; j++) {
            const x = i * a1[0] + j * a2[0] + offX;
            const y = i * a1[1] + j * a2[1] + offY;
            if (Math.hypot(x, y) > radXY) continue;
            spheres.push({
              pos: [x, y, z],
              layer: L,
              layerType: lt,
              layerLabel: layerLetters[lt],
            });
          }
        }
      }

      // Conventional Hexagonal Prism unit cell (Z = 6):
      // Base at z0 = 0 - centerZ (or z = 1*dz - centerZ if nLayers=4 -> centered at L=0..2 or L=1..3).
      // Wait: if nLayers=4 (L=0,1,2,3), L=0..2 spans z = -centerZ .. 2*dz - centerZ, or center vertically at L=0.5..2.5!
      // Starting at L=0 (z0 = -centerZ) puts bottom hexagon at L=0 (Layer A), mid at L=1 (Layer B), top at L=2 (Layer A)!
      const z0 = (nLayers >= 4 ? dz : 0) - centerZ;
      // Wait: if we start at L=0 for nLayers=3 and L=1? No, at L=0 (Layer A) for all nLayers >= 3:
      // Bottom hex (L=0) is Layer A centered at (0,0), mid (L=1) has 3 B spheres inside, top (L=2) is Layer A!
      // Wait: if nLayers === 4, centering cell on L=0..2 is slightly below center; starting on L=0 or L=1?
      // At L=1 (Layer B), the hexagonal cell centered at bShift also has 3 A spheres at L=2 and Layer B top at L=3!
      // Even cleaner: shift z0 = 0 - centerZ when nLayers === 3, and for nLayers === 4 start at L=0 (or shift cluster Z so cell is centered? No, keeping cluster Z centered and placing hex cell at L=0..2 puts it cleanly on layers A-B-A!).
      unitCell = buildHexPrismCell([0, 0], -centerZ, c, a);

      axes = [
        { label: "a₁", dir: [1, 0, 0] },
        { label: "a₂", dir: [0.5, SQRT3 / 2, 0] },
        { label: "c [0001]", dir: [0, 0, 1] },
      ];
    }

    // Sort spheres deterministically (by layer, then z, y, x)
    spheres.sort((p, q) => (p.layer - q.layer) || (p.pos[2] - q.pos[2]) || (p.pos[1] - q.pos[1]) || (p.pos[0] - q.pos[0]));
    spheres.forEach((s, idx) => { s.id = idx; });

    return { type, size, spheres, unitCell, axes, layerSpacing };
  }

  // Compute nearest-neighbor adjacency, contact points, and select best interior focal sphere.
  function buildContacts(spheres, targetCoord) {
    const n = spheres.length;
    const adj = Array.from({ length: n }, () => []);
    const contacts = []; // { i, j, pos }
    let minPairDist = Infinity;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const d = dist3(spheres[i].pos, spheres[j].pos);
        if (d < minPairDist) minPairDist = d;
        if (Math.abs(d - DIAMETER) < 1e-3) {
          adj[i].push(j);
          adj[j].push(i);
          contacts.push({
            i,
            j,
            pos: scale3(add3(spheres[i].pos, spheres[j].pos), 0.5),
            dist: d,
          });
        }
      }
    }

    // Pick focal interior sphere: must have full coordination count, closest to (0,0,0)
    let focalId = 0;
    let bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const deg = adj[i].length;
      const distOrigin = Math.hypot(...spheres[i].pos);
      // Strongly prefer spheres with exact targetCoord
      const penalty = deg === targetCoord ? 0 : (100 + Math.abs(targetCoord - deg) * 10);
      const score = penalty + distOrigin;
      if (score < bestScore) {
        bestScore = score;
        focalId = i;
      }
    }

    const focalNeighbors = adj[focalId];
    const focalContacts = contacts.filter((c) => c.i === focalId || c.j === focalId);

    // Build coordination polyhedron edges among focalNeighbors
    // For SC (octahedron, neighbor edge = √2 * 2r), BCC (cube, neighbor edge = 4r/√3),
    // FCC (cuboctahedron, neighbor edge = 2r), HCP (anticuboctahedron, neighbor edge = 2r)
    let minPolyDist = Infinity;
    for (let a = 0; a < focalNeighbors.length; a++) {
      for (let b = a + 1; b < focalNeighbors.length; b++) {
        const d = dist3(spheres[focalNeighbors[a]].pos, spheres[focalNeighbors[b]].pos);
        if (d < minPolyDist) minPolyDist = d;
      }
    }
    const coordPolyEdges = [];
    for (let a = 0; a < focalNeighbors.length; a++) {
      for (let b = a + 1; b < focalNeighbors.length; b++) {
        const u = focalNeighbors[a];
        const v = focalNeighbors[b];
        const d = dist3(spheres[u].pos, spheres[v].pos);
        if (Math.abs(d - minPolyDist) < 1e-3) {
          coordPolyEdges.push([u, v]);
        }
      }
    }

    return { adj, contacts, minPairDist, focalId, focalNeighbors, focalContacts, coordPolyEdges };
  }

  // Build exact interstitial voids (center, radius, coordinating sphere indices, polyhedron edges).
  function buildVoids(type, spheres, size, unitCell) {
    const voids = [];
    const n = spheres.length;

    const addVoid = (kind, label, pos, idealRadius, targetDist, tol = 1e-3) => {
      const neighbors = [];
      for (let i = 0; i < n; i++) {
        const d = dist3(pos, spheres[i].pos);
        if (Math.abs(d - targetDist) < tol) neighbors.push(i);
      }
      if (kind === "octahedral" && type === "BCC") {
        // BCC octahedral void has 2 axial neighbors at 2r/√3 and 4 equatorial at 2√(2/3)r
        const near2 = [];
        const eq4 = [];
        for (let i = 0; i < n; i++) {
          const d = dist3(pos, spheres[i].pos);
          if (Math.abs(d - (2 * R) / SQRT3) < tol) near2.push(i);
          else if (Math.abs(d - 2 * Math.sqrt(2 / 3) * R) < tol) eq4.push(i);
        }
        if (near2.length === 2 && eq4.length === 4) {
          const all = [...near2, ...eq4];
          const edges = [];
          for (const a of near2) for (const b of eq4) edges.push([a, b]);
          for (let p = 0; p < 4; p++) {
            for (let q = p + 1; q < 4; q++) {
              const d = dist3(spheres[eq4[p]].pos, spheres[eq4[q]].pos);
              if (Math.abs(d - (4 * R) / SQRT3) < tol) edges.push([eq4[p], eq4[q]]);
            }
          }
          voids.push({ kind, label, pos, radius: idealRadius, neighbors: all, edges, neighborDist: (2 * R) / SQRT3 });
        }
        return;
      }

      const expectedCount = kind === "cubic" ? 8 : (kind === "octahedral" ? 6 : 4);
      if (neighbors.length !== expectedCount) return;

      // Edges of coordination polyhedron: shortest pairs among the void's neighbors
      let minD = Infinity;
      for (let a = 0; a < neighbors.length; a++) {
        for (let b = a + 1; b < neighbors.length; b++) {
          const d = dist3(spheres[neighbors[a]].pos, spheres[neighbors[b]].pos);
          if (d < minD) minD = d;
        }
      }
      const edges = [];
      for (let a = 0; a < neighbors.length; a++) {
        for (let b = a + 1; b < neighbors.length; b++) {
          const d = dist3(spheres[neighbors[a]].pos, spheres[neighbors[b]].pos);
          if (Math.abs(d - minD) < 1e-3) edges.push([neighbors[a], neighbors[b]]);
        }
      }
      voids.push({ kind, label, pos, radius: idealRadius, neighbors, edges, neighborDist: targetDist });
    };

    if (type === "SC") {
      const a = DIAMETER;
      const half = (size - 1) / 2;
      for (let i = 0; i < size - 1; i++) {
        for (let j = 0; j < size - 1; j++) {
          for (let k = 0; k < size - 1; k++) {
            addVoid("cubic", "CUBIC VOID (8-COORD)", [(i + 0.5 - half) * a, (j + 0.5 - half) * a, (k + 0.5 - half) * a], (SQRT3 - 1) * R, SQRT3 * R);
          }
        }
      }
    } else if (type === "BCC") {
      const a = (4 * R) / SQRT3;
      const half = (size - 1) / 2;
      const c0 = Math.floor((size - 1) / 2) - half;
      const tetOffsets = [
        [0.5, 0.25, 0], [0.5, 0.75, 0], [0.25, 0.5, 0], [0.75, 0.5, 0],
        [0.5, 0.25, 1], [0.5, 0.75, 1], [0.25, 0.5, 1], [0.75, 0.5, 1],
        [0.5, 0, 0.25], [0.5, 0, 0.75], [0, 0.5, 0.25], [0, 0.5, 0.75],
        [0.5, 1, 0.25], [0.5, 1, 0.75], [1, 0.5, 0.25], [1, 0.5, 0.75],
      ];
      for (const [ox, oy, oz] of tetOffsets) {
        addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", [(c0 + ox) * a, (c0 + oy) * a, (c0 + oz) * a], (Math.sqrt(5 / 3) - 1) * R, Math.sqrt(5 / 3) * R);
      }
      const octOffsets = [
        [0.5, 0.5, 0], [0.5, 0.5, 1], [0.5, 0, 0.5], [0.5, 1, 0.5], [0, 0.5, 0.5], [1, 0.5, 0.5],
      ];
      for (const [ox, oy, oz] of octOffsets) {
        addVoid("octahedral", "OCTAHEDRAL VOID (6-COORD)", [(c0 + ox) * a, (c0 + oy) * a, (c0 + oz) * a], (2 / SQRT3 - 1) * R, (2 * R) / SQRT3);
      }
    } else if (type === "FCC") {
      const a = 2 * SQRT2 * R;
      const dz = a / SQRT3;
      const nLayers = Math.max(4, Math.min(6, size + 1));
      const centerZ = ((nLayers - 1) / 2) * dz;
      // Scan octant centers (1/4,1/4,1/4) for tetrahedral and edge/body centers for octahedral
      for (let ix = -3; ix <= 5; ix++) {
        for (let iy = -3; iy <= 5; iy++) {
          for (let iz = -3; iz <= 5; iz++) {
            const pOct = cubicTo111([(ix * a) / 2 + a / 2, (iy * a) / 2 + a / 2, (iz * a) / 2 + a / 2]);
            // Octahedral sites in FCC occur at odd multiples of a/2 parity opposite to (u+v+w even):
            // Specifically u+v+w odd in half-lattice units!
          }
        }
      }
      // Cleanest algebraic enumeration in conventional FCC half-units (a/4 steps):
      // Lattice: (2p, 2q, 2r) with p+q+r even
      // Octahedral sites: (2p+1, 2q+1, 2r+1)? Wait: (a/2,a/2,a/2) is (2,2,2) in a/4 units -> p+q+r=3 (odd)!
      // Edge midpoints (a/2, 0, 0) -> (2, 0, 0) in a/4 units -> p+q+r=1 (odd)!
      // So octahedral sites are (2p, 2q, 2r) in a/4 units with p+q+r ODD!
      // Tetrahedral sites are (2p+1, 2q+1, 2r+1) in a/4 units (i.e. all odd multiples of a/4)!
      for (let p = -2; p <= 4; p++) {
        for (let q = -2; q <= 4; q++) {
          for (let r = -2; r <= 4; r++) {
            if (((p + q + r) & 1) !== 0) {
              const c = cubicTo111([(p * a) / 2, (q * a) / 2, (r * a) / 2]);
              c[2] -= centerZ;
              addVoid("octahedral", "OCTAHEDRAL VOID (6-COORD)", c, (SQRT2 - 1) * R, SQRT2 * R);
            }
          }
        }
      }
      for (let p = -1; p <= 3; p++) {
        for (let q = -1; q <= 3; q++) {
          for (let r = -1; r <= 3; r++) {
            const c = cubicTo111([((2 * p + 1) * a) / 4, ((2 * q + 1) * a) / 4, ((2 * r + 1) * a) / 4]);
            c[2] -= centerZ;
            addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", c, (Math.sqrt(3 / 2) - 1) * R, Math.sqrt(3 / 2) * R);
          }
        }
      }
    } else if (type === "HCP") {
      const a = DIAMETER;
      const dz = Math.sqrt(2 / 3) * DIAMETER;
      const c = 2 * dz;
      const nLayers = Math.max(4, Math.min(6, size + 1));
      const centerZ = ((nLayers - 1) / 2) * dz;
      const a1 = [a, 0];
      const a2 = [a / 2, (SQRT3 / 2) * a];
      const bShift = [a / 2, -a / (2 * SQRT3)]; // same hollow set as FCC layer B → tour HCP→FCC swap is seamless
      const cShift = [a / 2, a / (2 * SQRT3)]; // the hollow set neither A nor B occupies (octahedral sites)

      for (let L = 0; L < nLayers - 1; L++) {
        const lt = L % 2; // 0: A->B, 1: B->A
        const zBase = L * dz - centerZ;
        for (let i = -3; i <= 3; i++) {
          for (let j = -3; j <= 3; j++) {
            const bx = i * a1[0] + j * a2[0];
            const by = i * a1[1] + j * a2[1];
            // Octahedral site at zBase + dz/2, lateral position C-hollow
            addVoid("octahedral", "OCTAHEDRAL VOID (6-COORD)", [bx + cShift[0], by + cShift[1], zBase + 0.5 * dz], (SQRT2 - 1) * R, SQRT2 * R);
            // Tetrahedral sites:
            // If lt === 0 (A at zBase, B at zBase+dz):
            //   T+ at B-hollow, z = zBase + dz/4; T- at A-site, z = zBase + 3*dz/4
            // If lt === 1 (B at zBase, A at zBase+dz):
            //   T- at A-site, z = zBase + dz/4; T+ at B-hollow, z = zBase + 3*dz/4
            if (lt === 0) {
              addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", [bx + bShift[0], by + bShift[1], zBase + 0.25 * dz], (Math.sqrt(3 / 2) - 1) * R, Math.sqrt(3 / 2) * R);
              addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", [bx, by, zBase + 0.75 * dz], (Math.sqrt(3 / 2) - 1) * R, Math.sqrt(3 / 2) * R);
            } else {
              addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", [bx, by, zBase + 0.25 * dz], (Math.sqrt(3 / 2) - 1) * R, Math.sqrt(3 / 2) * R);
              addVoid("tetrahedral", "TETRAHEDRAL VOID (4-COORD)", [bx + bShift[0], by + bShift[1], zBase + 0.75 * dz], (Math.sqrt(3 / 2) - 1) * R, Math.sqrt(3 / 2) * R);
            }
          }
        }
      }
    }

    // Deduplicate voids by rounded coordinates and pick primary central examples
    const unique = [];
    const seen = new Set();
    for (const v of voids) {
      const key = v.pos.map((x) => Math.round(x * 1e4)).join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(v);
    }

    // Sort by proximity to origin (0,0,0) and unit cell interior
    unique.sort((p, q) => {
      const dp = Math.hypot(...p.pos);
      const dq = Math.hypot(...q.pos);
      return dp - dq;
    });

    const primary = [];
    if (type === "SC") {
      const cubic = unique.find((v) => v.kind === "cubic");
      if (cubic) primary.push(cubic);
    } else {
      const oct = unique.find((v) => v.kind === "octahedral");
      const tet = unique.find((v) => v.kind === "tetrahedral");
      if (oct) primary.push(oct);
      if (tet) primary.push(tet);
    }

    // Keep well-separated primary voids (ensure they don't overlap identically on screen)
    return { all: unique, primary };
  }

  function buildLattice(type, size = 3) {
    const meta = LATTICE_META[type];
    if (!meta) throw new Error(`Unknown lattice type: ${type}`);
    const raw = generateRawLattice(type, size);
    const contactInfo = buildContacts(raw.spheres, meta.coordination);
    const voidInfo = buildVoids(type, raw.spheres, size, raw.unitCell);

    // Mark spheres that intersect the unit cell (for clean clipping & ghosting)
    for (const s of raw.spheres) {
      const dCell = pointDistToUnitCell(s.pos, raw.unitCell.planes);
      s.inUnitCell = dCell < R - 1e-4;
      s.cellSignedDist = dCell;
    }

    // Distinct layer count & bounding metrics
    const maxLayer = raw.spheres.reduce((m, s) => Math.max(m, s.layer), 0);
    let maxRadius = 0;
    for (const s of raw.spheres) {
      maxRadius = Math.max(maxRadius, Math.hypot(...s.pos) + R);
    }

    return {
      type,
      size,
      meta,
      spheres: raw.spheres,
      numLayers: maxLayer + 1,
      layerSpacing: raw.layerSpacing,
      unitCell: raw.unitCell,
      axes: raw.axes,
      adj: contactInfo.adj,
      contacts: contactInfo.contacts,
      minPairDist: contactInfo.minPairDist,
      focalId: contactInfo.focalId,
      focalNeighbors: contactInfo.focalNeighbors,
      focalContacts: contactInfo.focalContacts,
      coordPolyEdges: contactInfo.coordPolyEdges,
      voids: voidInfo.all,
      primaryVoids: voidInfo.primary,
      boundRadius: maxRadius,
    };
  }

  // Programmatic crystallographic verification across all 4 configurations.
  function verifyLattice(lattice) {
    const { type, spheres, minPairDist, focalId, focalNeighbors, focalContacts, voids, meta } = lattice;
    const distErr = Math.abs(minPairDist - DIAMETER);
    const cnActual = focalNeighbors.length;

    // Verify all focal contact points sit at exact midpoint at distance R from both centers
    let maxContactErr = 0;
    for (const c of focalContacts) {
      const a = spheres[c.i].pos;
      const b = spheres[c.j].pos;
      const dA = dist3(c.pos, a);
      const dB = dist3(c.pos, b);
      maxContactErr = Math.max(maxContactErr, Math.abs(dA - R), Math.abs(dB - R));
    }

    // Verify FCC [111] layering honesty: layers must be horizontal hexagonal planes at Δz = √(2/3)·2r
    let maxLayerZErr = 0;
    let fccUnitCellVolumeErr = 0;
    if (type === "FCC") {
      const dzExpected = Math.sqrt(2 / 3) * DIAMETER;
      const zByLayer = new Map();
      for (const s of spheres) {
        if (!zByLayer.has(s.layer)) zByLayer.set(s.layer, []);
        zByLayer.get(s.layer).push(s.pos[2]);
      }
      const layerKeys = [...zByLayer.keys()].sort((a, b) => a - b);
      const z0 = zByLayer.get(layerKeys[0])[0];
      for (const L of layerKeys) {
        for (const z of zByLayer.get(L)) {
          maxLayerZErr = Math.max(maxLayerZErr, Math.abs((z - z0) - (L - layerKeys[0]) * dzExpected));
        }
      }
      // Check conventional cube edge length & diagonal along [111]
      const v0 = lattice.unitCell.vertices[0];
      const v6 = lattice.unitCell.vertices[6]; // (a, a, a)
      const diag = dist3(v0, v6);
      const expectedDiag = SQRT3 * 2 * SQRT2 * R;
      fccUnitCellVolumeErr = Math.abs(diag - expectedDiag);
    }

    // Verify interstitial void neighbor distances
    let maxVoidErr = 0;
    for (const v of lattice.primaryVoids) {
      for (const nid of v.neighbors) {
        if (type === "BCC" && v.kind === "octahedral") continue;
        const d = dist3(v.pos, spheres[nid].pos);
        maxVoidErr = Math.max(maxVoidErr, Math.abs(d - v.neighborDist));
      }
    }

    const checks = [
      ["minPairDist == 2r", distErr < DIST_EPS],
      ["focal coordination matches theoretical", cnActual === meta.coordination],
      ["contact midpoints exact at r", maxContactErr < DIST_EPS],
      ["primary interstitial void present", lattice.primaryVoids.length >= 1],
      ["void neighbor distances exact", maxVoidErr < DIST_EPS],
      ["FCC [111] layer planarity & cube diagonal", maxLayerZErr < DIST_EPS && fccUnitCellVolumeErr < DIST_EPS],
    ];

    return {
      type,
      spheres: spheres.length,
      contacts: lattice.contacts.length,
      minPairDist,
      distErr,
      focalId,
      cnActual,
      cnExpected: meta.coordination,
      maxContactErr,
      voidCount: voids.length,
      primaryVoids: lattice.primaryVoids.map((v) => ({ kind: v.kind, neighbors: v.neighbors.length, radius: v.radius })),
      maxVoidErr,
      maxLayerZErr,
      fccUnitCellVolumeErr,
      ok: checks.every(([, pass]) => pass),
      checks,
    };
  }

  return {
    R,
    DIAMETER,
    DIST_EPS,
    KEPLER_DENSITY,
    COLORS,
    RGB,
    LATTICE_META,
    buildLattice,
    verifyLattice,
    pointDistToUnitCell,
    cubicTo111,
  };
});
