// Shared orthographic survey projection for canvas studies and printed plates.
import { SUN_DIR } from './render-style.js';

// Plate shading from a face's outward normal, lit by the same grazing sun as the
// 3D model: sunlit east walls full colour, roofs a little lighter than shaded
// walls, shaded and north walls darker. Returned as a tone (colour * (1 - tone)).
export function faceTone([nx, ny, nz]) {
  const sun = Math.max(0, nx * SUN_DIR[0] + ny * SUN_DIR[1] + nz * SUN_DIR[2]);
  const shade = 0.74 + 0.3 * sun + 0.05 * Math.max(0, ny) - 0.14 * Math.max(0, -ny);
  return Number((1 - Math.min(1.04, shade)).toFixed(3));
}

// Newell normal of a polygon (robust to repeated points such as a cone's apex).
function newell(points) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const [ax, ay, az] = points[i];
    const [bx, by, bz] = points[(i + 1) % points.length];
    x += (ay - by) * (az + bz);
    y += (az - bz) * (ax + bx);
    z += (ax - bx) * (ay + by);
  }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

export function projectedFaces(plot) {
  const faces = [];
  const angle = 0.53;
  const pitch = 0.23;
  const project = ([x, y, z]) => {
    const depth = x * Math.sin(angle) + z * Math.cos(angle);
    return [
      x * Math.cos(angle) - z * Math.sin(angle),
      -y * Math.cos(pitch) + depth * Math.sin(pitch),
      depth * Math.cos(pitch) + y * Math.sin(pitch),
    ];
  };
  for (const mesh of plot.meshes) {
    const {
      type,
      args: [a, b, c],
    } = mesh.geometry;
    const {
      position: [mx, my, mz],
      rotationY: turn,
    } = mesh;
    const vertex = ([x, y, z]) =>
      project([
        mx - plot.center.x + x * Math.cos(turn) + z * Math.sin(turn),
        my + y,
        mz - plot.center.z - x * Math.sin(turn) + z * Math.cos(turn),
      ]);
    // Outward world normal of a local polygon (the primitive is convex and centred).
    function normalOf(vertices) {
      let n = newell(vertices);
      const c = vertices.reduce((a, v) => [a[0] + v[0], a[1] + v[1], a[2] + v[2]], [0, 0, 0]);
      if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] < 0) n = n.map((v) => -v);
      return [n[0] * Math.cos(turn) + n[2] * Math.sin(turn), n[1], -n[0] * Math.sin(turn) + n[2] * Math.cos(turn)];
    }
    function face(vertices) {
      const tone = faceTone(normalOf(vertices));
      const points = vertices.map(vertex);
      faces.push({
        points,
        depth: points.reduce((n, p) => n + p[2], 0) / points.length,
        color: mesh.color,
        tone,
      });
    }
    if (type === 'box' || type === 'prism') {
      const outline =
        type === 'box'
          ? [
              [-a / 2, -b / 2],
              [a / 2, -b / 2],
              [a / 2, b / 2],
              [-a / 2, b / 2],
            ]
          : [
              [-a / 2, -b / 2],
              [a / 2, -b / 2],
              [0, b / 2],
            ];
      const front = outline.map(([x, y]) => [x, y, c / 2]);
      const back = outline.map(([x, y]) => [x, y, -c / 2]);
      face(front);
      face(back);
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        face([front[i], front[j], back[j], back[i]]);
      }
    } else {
      const steps = 16;
      const rings = [];
      const layers = type === 'sphere' ? 8 : 1;
      for (let j = 0; j <= layers; j++) {
        const lat = Math.PI * (j / layers - 0.5);
        const radius =
          type === 'sphere' ? a * Math.cos(lat) : type === 'cone' ? (1 - j) * a : j ? a : b;
        const y = type === 'sphere' ? a * Math.sin(lat) : (j - 0.5) * (type === 'cone' ? b : c);
        rings.push(
          Array.from({ length: steps }, (_, i) => [
            radius * Math.cos((i * 2 * Math.PI) / steps),
            y,
            radius * Math.sin((i * 2 * Math.PI) / steps),
          ]),
        );
      }
      for (let j = 1; j < rings.length; j++) {
        for (let i = 0; i < steps; i++) {
          const k = (i + 1) % steps;
          face([rings[j - 1][i], rings[j - 1][k], rings[j][k], rings[j][i]]);
        }
      }
      if (type === 'cylinder') face(rings.at(-1));
    }
  }
  return faces;
}
