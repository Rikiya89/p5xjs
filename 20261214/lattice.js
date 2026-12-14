"use strict";

// The two copies of the seam carry separate coordinates and local normals.
const Mobius = {
  point(u, v, radius, n) {
    const angle = n * u / 2;
    const rho = radius + v * Math.cos(angle);
    return [rho * Math.cos(u), rho * Math.sin(u), v * Math.sin(angle)];
  },

  frame(u, v, radius, n) {
    const c = Math.cos(u), s = Math.sin(u);
    const a = Math.cos(n * u / 2), b = Math.sin(n * u / 2);
    const rho = radius + v * a;
    const slope = n * v / 2;
    const tangent = normalize3([-rho * s - slope * b * c, rho * c - slope * b * s, slope * a]);
    const transverse = [a * c, a * s, b];
    return { tangent, transverse, normal: cross(tangent, transverse) };
  },

  mesh({ radius, width, twists, resolution }) {
    const mesh = new p5.Geometry();
    // p5 caches model buffers by gid. Both twist counts coexist during the dissolve.
    mesh.gid = "mobius-" + twists;
    const rows = resolution / 12;
    const stride = rows + 1;
    for (let i = 0; i <= resolution; i++) {
      const u = TAU * i / resolution;
      for (let j = 0; j <= rows; j++) {
        const v = width * (j / rows - 0.5);
        const seamIndex = twists % 2 ? rows - j : j;
        const vertex = i === resolution
          ? mesh.vertices[seamIndex].copy()
          : new p5.Vector(...this.point(u, v, radius, twists));
        mesh.vertices.push(vertex);
        mesh.vertexNormals.push(new p5.Vector(...this.frame(u, v, radius, twists).normal));
        mesh.uvs.push(i / resolution, j / rows);
        if (i === resolution || j === rows) continue;
        const k = i * stride + j;
        mesh.faces.push([k, k + stride, k + 1], [k + 1, k + stride, k + stride + 1]);
      }
    }
    return mesh;
  },
};
