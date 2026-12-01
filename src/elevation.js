// An orthographic ink-and-colour study, drawn from the same meshes as the model.
// Keep these small plates independent of WebGL so the index works on its own.
export function elevation(plot) {
  const canvas = document.createElement('canvas');
  canvas.className = 'drawing';
  canvas.width = 480;
  canvas.height = 220;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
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
    function face(vertices, tone) {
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
      face(front, 0);
      face(back, 0.09);
      for (let i = 0; i < outline.length; i++) {
        const j = (i + 1) % outline.length;
        face([front[i], front[j], back[j], back[i]], i === 1 ? 0.14 : 0.03);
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
          face(
            [rings[j - 1][i], rings[j - 1][k], rings[j][k], rings[j][i]],
            0.1 + 0.1 * Math.cos((i * 2 * Math.PI) / steps),
          );
        }
      }
      if (type === 'cylinder') face(rings.at(-1), 0);
    }
  }
  faces.sort((a, b) => a.depth - b.depth);
  let top = Infinity,
    bottom = -Infinity,
    left = Infinity,
    right = -Infinity;
  for (const { points } of faces)
    for (const [x, y] of points) {
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  const scale = Math.min(350 / (right - left), 188 / (bottom - top));
  ctx.translate(240 - ((left + right) / 2) * scale, 203 - bottom * scale);
  ctx.scale(scale, scale);
  for (const { points, color, tone } of faces) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.fillStyle = 'rgba(29,48,42,' + tone + ')';
    ctx.fill();
    ctx.strokeStyle = 'rgba(38,49,39,.24)';
    ctx.lineWidth = 0.5 / scale;
    ctx.stroke();
  }
  return canvas;
}
