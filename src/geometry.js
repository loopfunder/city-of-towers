// Pure geometry for the viewer: no three.js, no DOM. It turns checked plot
// data into plain mesh descriptions and places plots on the city grid, so it
// can be tested in Node (test/viewer.test.mjs) and used by src/main.js.

export const PLOT_SIZE = 30; // metres, each side
export const STREET = 12; // metres between plots
export const COLUMNS = 12;
export const PLOT_COUNT = 120;
export const ROWS = Math.ceil(PLOT_COUNT / COLUMNS);
export const PITCH = PLOT_SIZE + STREET;

const ID_RE = /^p(?:00[1-9]|0[1-9][0-9]|1[01][0-9]|120)$/;
const FILE_RE = /^plots\/p[0-9]{3}\.json$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
// A builder without a GitHub account is listed as "~name".
const AUTHOR_RE = /^~?[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

export function plotNumber(id) {
  return typeof id === 'string' && ID_RE.test(id) ? Number(id.slice(1)) : null;
}

export function plotId(n) {
  return `p${String(n).padStart(3, '0')}`;
}

// Centre of a plot in world coordinates. p001 is the north-west corner,
// numbering runs west to east, then north to south. The grid is centred on 0.
export function plotCenter(id) {
  const n = plotNumber(id);
  if (n === null) return null;
  const col = (n - 1) % COLUMNS;
  const row = Math.floor((n - 1) / COLUMNS);
  return {
    x: (col - (COLUMNS - 1) / 2) * PITCH,
    z: (row - (ROWS - 1) / 2) * PITCH,
  };
}

export function gridBounds() {
  const halfW = (COLUMNS * PITCH) / 2;
  const halfD = (ROWS * PITCH) / 2;
  return { minX: -halfW, maxX: halfW, minZ: -halfD, maxZ: halfD };
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// One primitive -> one mesh description. `origin` is the plot centre.
// position in the plot file is the centre of the primitive's bottom.
export function primitiveToMesh(p, origin = { x: 0, z: 0 }) {
  const [a, b, c] = p.size;
  const [x, y, z] = p.position;
  let geometry;
  let centerY;
  let ex;
  let ez;
  let h;
  const rot = ((p.rotation_y ?? 0) * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rot));
  const sin = Math.abs(Math.sin(rot));
  switch (p.shape) {
    case 'box':
      geometry = { type: 'box', args: [a, b, c] };
      centerY = y + b / 2;
      ex = cos * (a / 2) + sin * (c / 2);
      ez = sin * (a / 2) + cos * (c / 2);
      h = b;
      break;
    case 'prism':
      geometry = { type: 'prism', args: [a, b, c] };
      centerY = y + b / 2;
      ex = cos * (a / 2) + sin * (c / 2);
      ez = sin * (a / 2) + cos * (c / 2);
      h = b;
      break;
    case 'cylinder':
      geometry = { type: 'cylinder', args: [a, b, c] };
      centerY = y + c / 2;
      ex = ez = Math.max(a, b);
      h = c;
      break;
    case 'cone':
      geometry = { type: 'cone', args: [a, b] };
      centerY = y + b / 2;
      ex = ez = a;
      h = b;
      break;
    case 'sphere':
      geometry = { type: 'sphere', args: [a] };
      centerY = y + a;
      ex = ez = a;
      h = 2 * a;
      break;
    default:
      return null;
  }
  const wx = origin.x + x;
  const wz = origin.z + z;
  return {
    geometry,
    position: [wx, centerY, wz],
    rotationY: rot,
    color: p.color,
    emissive: p.emissive ?? null,
    roughness: finite(p.roughness) ? p.roughness : 0.8,
    bounds: { min: [wx - ex, y, wz - ez], max: [wx + ex, y + h, wz + ez] },
  };
}

// The viewer only renders files that went through tools/desk-check/plot.mjs
// before merge; this is a cheap second look so one broken file cannot break
// the page. It drops anything malformed instead of throwing.
export function saneprimitive(p) {
  if (!p || typeof p !== 'object') return false;
  const arity = { box: 3, prism: 3, cylinder: 3, cone: 2, sphere: 1 }[p.shape];
  if (!arity || !Array.isArray(p.size) || p.size.length !== arity || !p.size.every((v) => finite(v) && v > 0 && v <= 100)) return false;
  if (!Array.isArray(p.position) || p.position.length !== 3 || !p.position.every(finite)) return false;
  if (Math.abs(p.position[0]) > 15 || Math.abs(p.position[2]) > 15 || p.position[1] < 0 || p.position[1] > 100) return false;
  if (typeof p.color !== 'string' || !HEX_RE.test(p.color)) return false;
  if (p.emissive !== undefined && (typeof p.emissive !== 'string' || !HEX_RE.test(p.emissive))) return false;
  return true;
}

export function plotToMeshes(plot) {
  const origin = plotCenter(plot?.id);
  if (!origin || !Array.isArray(plot.primitives)) return [];
  return plot.primitives.slice(0, 64).filter(saneprimitive).map((p) => primitiveToMesh(p, origin)).filter(Boolean);
}

// Accepted credits use GitHub logins or the desk's ~name convention.
export function creditHandle(author) {
  if (typeof author !== 'string' || author === 'unknown') return '';
  if (author.startsWith('@')) return HANDLE_RE.test(author.slice(1)) ? author : '';
  if (!AUTHOR_RE.test(author)) return '';
  return author.startsWith('~') ? author : '@' + author;
}

// The second line of the hover label.
export function authorLine(title, author) {
  if (!title) return 'Anyone can build here.';
  const by = creditHandle(author);
  return by ? 'by ' + by : 'author unknown';
}

// Registry entries the viewer will fetch, in plot order, de-duplicated.
export function registryEntries(index) {
  const seen = new Set();
  const out = [];
  for (const e of Array.isArray(index?.plots) ? index.plots : []) {
    if (!e || plotNumber(e.id) === null || seen.has(e.id) || typeof e.file !== 'string' || !FILE_RE.test(e.file) || e.file !== `plots/${e.id}.json`) continue;
    seen.add(e.id);
    out.push({
      id: e.id,
      file: e.file,
      title: typeof e.title === 'string' ? e.title.slice(0, 60) : e.id,
      author: typeof e.author === 'string' && AUTHOR_RE.test(e.author) ? e.author : null,
    });
  }
  return out.sort((a, b) => plotNumber(a.id) - plotNumber(b.id));
}

const BLACK_RE = /^#0{6}$/;
const LANTERN_TIE = 0.01; // metres: tops this close count as the same height

// The lantern of a plot: the lit (emissive, not black) mesh with the highest
// top. World coordinates; y is that top. When several lit meshes share the
// highest top (four lit faces of one belfry), x and z are the middle of them
// and the colour is the first one's. null when nothing on the plot is lit.
export function lanternFor(meshes) {
  const lit = (Array.isArray(meshes) ? meshes : []).filter((m) => m && typeof m.emissive === 'string' && HEX_RE.test(m.emissive) && !BLACK_RE.test(m.emissive));
  if (!lit.length) return null;
  const top = Math.max(...lit.map((m) => m.bounds.max[1]));
  const tied = lit.filter((m) => top - m.bounds.max[1] <= LANTERN_TIE);
  const x = tied.reduce((s, m) => s + m.position[0], 0) / tied.length;
  const z = tied.reduce((s, m) => s + m.position[2], 0) / tied.length;
  return { position: [x, top, z], color: tied[0].emissive.toLowerCase() };
}

// A deterministic 32-bit mix of an integer (a small integer hash).
function mix32(n) {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export const GHOST = Object.freeze({ minHeight: 26, maxHeight: 86, minWidth: 12, maxWidth: 20 });

// The faint outline of the tower that could stand on an open plot: a box
// centred on the plot, its size fixed by the plot number (same plot, same
// ghost, every load). null for a bad id.
export function ghostFor(id) {
  const n = plotNumber(id);
  if (n === null) return null;
  const a = mix32(n);
  const b = mix32(n + 7919);
  const height = GHOST.minHeight + (a % (GHOST.maxHeight - GHOST.minHeight + 1));
  const width = GHOST.minWidth + (b % (GHOST.maxWidth - GHOST.minWidth + 1));
  return { center: plotCenter(id), width, height };
}

// The 12 edges of an upright box as 24 points (pairs) for a LineSegments.
export function boxEdges(cx, cz, width, height) {
  const h = width / 2;
  const c = [
    [cx - h, cz - h],
    [cx + h, cz - h],
    [cx + h, cz + h],
    [cx - h, cz + h],
  ];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = c[i];
    const [x1, z1] = c[(i + 1) % 4];
    out.push(x0, 0, z0, x1, 0, z1); // bottom
    out.push(x0, height, z0, x1, height, z1); // top
    out.push(x0, 0, z0, x0, height, z0); // upright
  }
  return out;
}

// Everything the renderer needs, given the registry and the loaded plot files.
export function describeWorld(index, plotsById) {
  const entries = registryEntries(index);
  const built = new Map();
  for (const e of entries) {
    const plot = plotsById[e.id];
    if (!plot || plot.id !== e.id) continue;
    const meshes = plotToMeshes(plot);
    built.set(e.id, { ...e, note: typeof plot.author_note === 'string' ? plot.author_note : '', center: plotCenter(e.id), meshes, lantern: lanternFor(meshes) });
  }
  const plots = [];
  for (let n = 1; n <= PLOT_COUNT; n++) {
    const id = plotId(n);
    plots.push(built.get(id) ?? { id, title: null, author: null, center: plotCenter(id), meshes: [], lantern: null });
  }
  return { plots, built: built.size, meshCount: plots.reduce((s, p) => s + p.meshes.length, 0), bounds: gridBounds() };
}

// Triangular prism (a gable roof): triangle in the x-y plane, extruded along
// z, centred on the origin. Returns a flat triangle list for a BufferGeometry.
export function prismPositions(w, h, d) {
  const x = w / 2;
  const y = h / 2;
  const z = d / 2;
  const A = [-x, -y, z], B = [x, -y, z], C = [0, y, z];
  const D = [-x, -y, -z], E = [x, -y, -z], F = [0, y, -z];
  const tris = [
    [A, B, C], // front
    [E, D, F], // back
    [D, E, B], [D, B, A], // bottom
    [B, E, F], [B, F, C], // right slope
    [D, A, C], [D, C, F], // left slope
  ];
  return tris.flat(2);
}
