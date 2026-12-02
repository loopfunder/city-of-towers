// Pure architectural rendering parameters and geometry framing helpers.
// Zero Three.js and zero DOM dependencies so every calculation can be unit-tested in Node.
import { PLOT_SIZE } from './geometry.js';

function norm3([x, y, z]) {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

// Grazing east-southeast key sun (23 deg elevation) + subtle opposite cool studio fill.
// Separating +X (warm grazing sun), +Y (cool-bright zenith + sun), +Z (raked half-tone),
// -Z/-X (crisp cool architectural shadow) and -Y (deep eaves occlusion) ensures all three
// visible orthogonal planes read distinctly in both city overview and tower close-ups.
export const SUN_DIR = Object.freeze(norm3([0.91, 0.39, 0.14]));
export const FILL_DIR = Object.freeze(norm3([-0.82, 0.30, 0.48]));
// Cool rim from high behind the model (north-west): a thin bright edge on roofs and
// on the shaded side of silhouettes so towers lift off the pale table.
export const RIM_DIR = Object.freeze(norm3([-0.42, 0.78, -0.62]));
export const FOCUS_DIR = Object.freeze(norm3([0.66, 0.37, 0.85]));

export const RENDER_PALETTE = Object.freeze({
  table: '#e8e2d5',
  street: '#d6cfc0',
  streetRule: 'rgba(66, 60, 50, 0.14)',
  builtPad: '#c6beab',
  builtPadEdge: 'rgba(42, 38, 31, 0.34)',
  builtPadInner: 'rgba(255, 252, 245, 0.30)',
  openPad: '#ebe5d8',
  openPadEdge: 'rgba(17, 17, 17, 0.18)',
  openPadLabel: 'rgba(17, 17, 17, 0.38)',
  day: Object.freeze({
    bg: 0xf1ece2,
    hemiSky: 0xdce9fa,
    hemiGround: 0x4c453a,
    hemi: 0.36,
    sun: 0xfff2da,
    sunI: 3.35,
    fill: 0x9ebce0,
    fillI: 0.18,
    rim: 0xd8e6ff,
    rimI: 0.34,
    exposure: 1.06,
    emissive: 0.16,
    tint: [1, 1, 1],
    ghost: 0x111111,
    ghostOpacity: 0.055,
    creaseOpacity: 0.4,
    contactOpacity: 0.56,
    halo: 0,
  }),
  night: Object.freeze({
    bg: 0x0e1016,
    hemiSky: 0x7a91bd,
    hemiGround: 0x10131a,
    hemi: 0.50,
    sun: 0xb8c6e6,
    sunI: 0.22,
    fill: 0x5c77a8,
    fillI: 0.22,
    rim: 0x8fa6d6,
    rimI: 0.16,
    exposure: 1.02,
    emissive: 2.2,
    tint: [1.45, 1.27, 1.08],
    ghost: 0xe09b2d,
    ghostOpacity: 0.12,
    creaseOpacity: 0.22,
    contactOpacity: 0.30,
    halo: 0.9,
  }),
});

export function parseHexRgb(hex) {
  if (typeof hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(hex)) return [0.7, 0.7, 0.7];
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function relativeLuminance([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Hue (degrees), saturation and lightness of a #rrggbb colour.
export function hexHsl(hex) {
  const [r, g, b] = parseHexRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-6) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

// The surface a primitive most likely represents, read only from what the piece
// declares (roughness, emissive, shape) and its colour. It picks a physically based
// response; the hex colour itself is never changed.
//   glass   smooth surfaces (glazing, water)
//   metal   satin accents (finials, bells, rails, brass)
//   lamp    lit (emissive) parts
//   roof    pitched shapes (cones, prisms)
//   foliage leafy green rounds (tree crowns, hedges)
//   brick   warm saturated masonry
//   stone   everything else (stone, plaster, timber, slate)
export function materialClass(m) {
  const rough = typeof m?.roughness === 'number' && Number.isFinite(m.roughness) ? m.roughness : 0.8;
  const type = m?.geometry?.type;
  const lit = typeof m?.emissive === 'string' && /^#[0-9a-fA-F]{6}$/.test(m.emissive) && !/^#0{6}$/.test(m.emissive);
  if (rough <= 0.38) return 'glass';
  if (lit) return 'lamp';
  if (rough <= 0.58) return 'metal';
  const { h, s, l } = hexHsl(m?.color);
  if ((type === 'sphere' || type === 'cone' || type === 'cylinder') && h >= 70 && h <= 160 && s >= 0.18 && l < 0.62) return 'foliage';
  if (type === 'cone' || type === 'prism') return 'roof';
  if ((h <= 32 || h >= 345) && s >= 0.32 && l >= 0.2 && l <= 0.62) return 'brick';
  return 'stone';
}

// Physically-based surface response derived strictly from the contributor's declared
// roughness, emissive flag, primitive shape and colour class — never altering the hex colour.
export function materialProfile(m) {
  const rawRough = typeof m?.roughness === 'number' && Number.isFinite(m.roughness) ? m.roughness : 0.8;
  const type = m?.geometry?.type;
  const kind = materialClass(m);
  const flatShading = type === 'prism';
  const dark = relativeLuminance(parseHexRgb(m?.color)) < 0.18;
  switch (kind) {
    case 'glass':
      return { kind, roughness: Math.max(0.12, rawRough * 0.7), metalness: 0.18, envMapIntensity: 1.1, flatShading };
    case 'metal':
      return { kind, roughness: Math.max(0.26, rawRough * 0.8), metalness: dark ? 0.62 : 0.45, envMapIntensity: 0.9, flatShading };
    case 'lamp':
      return { kind, roughness: Math.min(0.9, Math.max(0.4, rawRough)), metalness: 0, envMapIntensity: 0.2, flatShading };
    case 'roof':
      return { kind, roughness: Math.min(rawRough, 0.68), metalness: 0.08, envMapIntensity: 0.36, flatShading };
    case 'foliage':
      return { kind, roughness: 0.96, metalness: 0, envMapIntensity: 0.03, flatShading: false };
    case 'brick':
      return { kind, roughness: Math.min(1, Math.max(0.82, rawRough)), metalness: 0, envMapIntensity: 0.05, flatShading: false };
    default:
      return { kind, roughness: Math.min(1, Math.max(0.6, rawRough)), metalness: 0, envMapIntensity: 0.1, flatShading: false };
  }
}

// Bevel radius for a box: a small round on every edge, scaled to the box's smallest
// side so slabs keep their exact silhouette. The rounded box stays inside the declared
// size; only the arris is softened. Boxes thinner than BEVEL_MIN (mullions, sills,
// window panes) stay sharp: a round there would be sub-pixel and only cost triangles.
export const BEVEL_MIN = 0.4;
export function bevelRadius([w, h, d]) {
  const smallest = Math.min(w, h, d);
  if (!(smallest >= BEVEL_MIN)) return 0;
  return Math.min(0.22, smallest * 0.14);
}

// Rounded-box mesh data (no three.js): a box of the declared size whose 12 edges and
// 8 corners are rounded with radius r. Each face is a grid of points whose outer rows
// sit on the edge rounds; normals are smooth across the rounds so the edge catches
// light like a real arris. Optional extra rows at local heights `cutsY` (e.g. a row
// just above the foot so baked contact shading fades over metres, not the whole
// wall). Indexed triangles, counter-clockwise outward.
export function roundedBoxData(w, h, d, r = bevelRadius([w, h, d]), cutsY = []) {
  const half = [w / 2, h / 2, d / 2];
  const rr = Math.max(0, Math.min(r, ...half.map((v) => v * 0.98)));
  const inner = half.map((v) => v - rr);
  const extra = cutsY.filter((y) => y > -inner[1] + 1e-3 && y < inner[1] - 1e-3).sort((a, b) => a - b);
  const coords = (k) => {
    const mid = k === 1 ? extra : [];
    return rr > 0 ? [-half[k], -inner[k], ...mid, inner[k], half[k]] : [-half[k], ...mid, half[k]];
  };
  const positions = [];
  const normals = [];
  const indices = [];
  // [normal axis, sign, u axis, v axis] with u x v = sign * normal axis for outward winding.
  const faces = [
    [0, 1, 1, 2], [0, -1, 2, 1],
    [1, 1, 2, 0], [1, -1, 0, 2],
    [2, 1, 0, 1], [2, -1, 1, 0],
  ];
  for (const [n, sign, ua, va] of faces) {
    const base = positions.length / 3;
    const us = coords(ua);
    const vs = coords(va);
    const nu = us.length;
    for (let j = 0; j < vs.length; j++) {
      for (let i = 0; i < nu; i++) {
        const p = [0, 0, 0];
        p[n] = sign * half[n];
        p[ua] = us[i];
        p[va] = vs[j];
        const q = p.map((v, k) => Math.max(-inner[k], Math.min(inner[k], v)));
        let dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-9 || rr === 0) {
          dx = dy = dz = 0;
          if (n === 0) dx = sign; else if (n === 1) dy = sign; else dz = sign;
        } else {
          dx /= len; dy /= len; dz /= len;
        }
        positions.push(q[0] + dx * rr, q[1] + dy * rr, q[2] + dz * rr);
        normals.push(dx, dy, dz);
      }
    }
    for (let j = 0; j < vs.length - 1; j++) {
      for (let i = 0; i < nu - 1; i++) {
        const a = base + j * nu + i;
        const b = a + 1;
        const c = a + nu;
        const e = c + 1;
        indices.push(a, b, e, a, e, c);
      }
    }
  }
  return { positions, normals, indices, radius: rr };
}

// Where a sharp box edge point sits once the edge is rounded: on the 45 degree ridge of
// the round, so crease lines lie on the bevel instead of floating off the corner.
export function bevelRidgePoint(p, half, r) {
  if (!(r > 0)) return p.slice();
  const q = p.map((v, k) => Math.max(-(half[k] - r), Math.min(half[k] - r, v)));
  const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-9) return p.slice();
  return [q[0] + (dx / len) * r, q[1] + (dy / len) * r, q[2] + (dz / len) * r];
}

// A baked shading term (multiplies the hex colour per vertex, never replaces it):
// a soft contact darkening where walls meet the street or a plinth, a lift on
// upward faces so roofs separate from facades, and a dip on undersides (eaves).
export const CONTACT_FADE = 2.6; // metres over which a wall's foot lightens
// A gentle sky-exposure ramp (lower storeys see less sky) gives tall towers depth.
export function surfaceShade(normalY, heightAboveBase, worldY = heightAboveBase) {
  const t = Math.max(0, Math.min(1, heightAboveBase / CONTACT_FADE));
  const contact = 0.72 + 0.28 * (t * t * (3 - 2 * t));
  const sky = 0.9 + 0.1 * Math.min(1, Math.max(0, worldY) / 36);
  const facing = normalY > 0.6 ? 1.08 : normalY < -0.6 ? 0.86 : 1;
  return contact * sky * facing;
}

// Draw-call plan: the primitives of one plot grouped by material key, so each group
// can be merged into a single mesh. Every primitive lands in exactly one group.
export function groupByMaterial(meshes, keyOf) {
  const groups = new Map();
  for (const m of Array.isArray(meshes) ? meshes : []) {
    const key = keyOf(m);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  return groups;
}

// The street or plinth height directly under a primitive's foot, so contact shading
// starts where the primitive actually stands (a tower on a 0.35 m terrace darkens at
// the terrace, not at the street).
export function standingBase(m, meshes) {
  const foot = m.bounds.min[1];
  let base = 0;
  for (const o of meshes) {
    if (o === m) continue;
    const top = o.bounds.max[1];
    if (top > foot + 0.05 || top <= base) continue;
    if (o.bounds.min[0] <= m.position[0] && o.bounds.max[0] >= m.position[0] &&
        o.bounds.min[2] <= m.position[2] && o.bounds.max[2] >= m.position[2]) base = top;
  }
  return base;
}

// Thin ground-hugging base slabs sit flush on y=0 and cause texel-grid self-shadow acne
// when casting shadows onto themselves; they still receive crisp shadows from walls above.
export function isGroundSlab(m) {
  if (!m?.bounds) return false;
  const [minX, minY, minZ] = m.bounds.min;
  const [maxX, maxY, maxZ] = m.bounds.max;
  const area = (maxX - minX) * (maxZ - minZ);
  return minY <= 0.08 && maxY <= 0.55 && area >= 40;
}

// Harmonious architectural crease-line colour derived from the primitive's own hue.
// Light/mid masonry gets a crisp dark ink crease; very dark slate roofs/ironwork get
// a subtle cool specular rim highlight so dark silhouettes separate cleanly at city scale.
export function edgeColorRgb(hex, isRoofOrUpper) {
  const [r, g, b] = parseHexRgb(hex);
  const lum = relativeLuminance([r, g, b]);
  if (lum < 0.14) {
    const lift = isRoofOrUpper ? 0.42 : 0.24;
    return [
      Math.min(1, r + (0.64 - r) * lift),
      Math.min(1, g + (0.69 - g) * lift),
      Math.min(1, b + (0.75 - b) * lift),
    ];
  }
  const ink = isRoofOrUpper ? 0.26 : 0.42;
  const baseR = 0.11, baseG = 0.10, baseB = 0.09;
  return [
    r * ink + baseR * (1 - ink),
    g * ink + baseG * (1 - ink),
    b * ink + baseB * (1 - ink),
  ];
}

export function plotBounds(plot) {
  const cx = plot?.center?.x ?? 0;
  const cz = plot?.center?.z ?? 0;
  const meshes = Array.isArray(plot?.meshes) ? plot.meshes : [];
  if (!meshes.length) {
    const h = PLOT_SIZE / 2 - 2;
    return { minX: cx - h, maxX: cx + h, minY: 0, maxY: 12, minZ: cz - h, maxZ: cz + h };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const m of meshes) {
    if (!m?.bounds) continue;
    minX = Math.min(minX, m.bounds.min[0]);
    minY = Math.min(minY, m.bounds.min[1]);
    minZ = Math.min(minZ, m.bounds.min[2]);
    maxX = Math.max(maxX, m.bounds.max[0]);
    maxY = Math.max(maxY, m.bounds.max[1]);
    maxZ = Math.max(maxZ, m.bounds.max[2]);
  }
  if (!Number.isFinite(minX)) {
    const h = PLOT_SIZE / 2 - 2;
    return { minX: cx - h, maxX: cx + h, minY: 0, maxY: 12, minZ: cz - h, maxZ: cz + h };
  }
  return { minX, maxX, minY: Math.min(0, minY), maxY: Math.max(12, maxY), minZ, maxZ };
}

// Exact 8-corner perspective frustum fit for focusing a selected tower or open plot.
// Respects both vertical height and horizontal footprint width across 375 px and 1440 px viewports.
export function computePlotFrame(plot, aspect = 1.5, fovDeg = 40) {
  const b = plotBounds(plot);
  const cx = (b.minX + b.maxX) / 2;
  const cz = (b.minZ + b.maxZ) / 2;
  const height = Math.max(12, b.maxY - b.minY);
  const target = [cx, b.minY + height * 0.46, cz];
  const dir = FOCUS_DIR;
  const f = [-dir[0], -dir[1], -dir[2]];
  // r = normalize(cross(f, [0, 1, 0])) = normalize([-f[2], 0, f[0]])
  const r = norm3([-f[2], 0, f[0]]);
  // u = cross(r, f)
  const u = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  const safeAspect = Number.isFinite(aspect) && aspect > 0.2 ? aspect : 1.5;
  const tanV = Math.tan((fovDeg * Math.PI) / 360) * 0.76;
  const tanH = tanV * safeAspect;
  let dist = 62;
  for (const x of [b.minX, b.maxX]) {
    for (const y of [b.minY, b.maxY]) {
      for (const z of [b.minZ, b.maxZ]) {
        const px = x - target[0];
        const py = y - target[1];
        const pz = z - target[2];
        const pf = px * f[0] + py * f[1] + pz * f[2];
        const pr = Math.abs(px * r[0] + py * r[1] + pz * r[2]);
        const pu = Math.abs(px * u[0] + py * u[1] + pz * u[2]);
        dist = Math.max(dist, pr / tanH - pf, pu / tanV - pf);
      }
    }
  }
  return {
    target,
    position: [
      target[0] + dir[0] * dist,
      target[1] + dir[1] * dist,
      target[2] + dir[2] * dist,
    ],
    distance: dist,
  };
}

// Compute tight world-space shadow-caster bounds around currently built plots (with
// shadow-throw padding) so the shadow map focuses texel density on real towers.
export function shadowBoundsForPlots(pieces, fallbackBounds) {
  const list = Array.isArray(pieces) ? pieces.filter((p) => p?.meshes?.length) : [];
  if (!list.length) {
    return { ...fallbackBounds, maxY: 100 };
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = 24;
  for (const p of list) {
    const b = plotBounds(p);
    minX = Math.min(minX, b.minX);
    maxX = Math.max(maxX, b.maxX);
    minZ = Math.min(minZ, b.minZ);
    maxZ = Math.max(maxZ, b.maxZ);
    maxY = Math.max(maxY, b.maxY);
  }
  const pad = 28;
  return {
    minX: Math.max(fallbackBounds.minX - 10, minX - pad),
    maxX: Math.min(fallbackBounds.maxX + 10, maxX + pad),
    minZ: Math.max(fallbackBounds.minZ - 10, minZ - pad),
    maxZ: Math.min(fallbackBounds.maxZ + 10, maxZ + pad),
    maxY: Math.min(100, Math.max(24, maxY + 4)),
  };
}

// Contact ambient-occlusion layers for a built plot:
// 1) street-level contact under ground-touching slabs/bases (y = 0.025)
// 2) plinth-top contact where vertical walls/towers/stairs rise out of a wide plinth slab
export function contactLayersForPlot(plot) {
  const meshes = Array.isArray(plot?.meshes) ? plot.meshes : [];
  if (!meshes.length || !plot?.center) return [];
  const { x: cx, z: cz } = plot.center;
  const toFootprint = (m) => {
    const type = m.geometry.type;
    const args = m.geometry.args;
    const localX = m.position[0] - cx;
    const localZ = m.position[2] - cz;
    const isRound = type === 'cylinder' || type === 'cone' || type === 'sphere';
    if (isRound) {
      const r = type === 'cylinder' ? Math.max(args[0], args[1]) : args[0];
      return { kind: 'circle', x: localX, z: localZ, r, rot: 0 };
    }
    return { kind: 'rect', x: localX, z: localZ, w: args[0], d: args[2], rot: m.rotationY || 0 };
  };

  const ground = meshes
    .filter((m) => m.bounds.min[1] <= 0.45)
    .map(toFootprint);

  const layers = [];
  if (ground.length) {
    layers.push({ y: 0.025, blur: 6, alpha: 0.36, footprints: ground });
  }

  // Detect the highest wide base plinth slab (e.g., 25x25m terrace at y=0..0.35 or 0..0.85)
  let slabTop = 0;
  for (const m of meshes) {
    const area = (m.bounds.max[0] - m.bounds.min[0]) * (m.bounds.max[2] - m.bounds.min[2]);
    if (m.bounds.min[1] <= 0.45 && m.bounds.max[1] <= 0.95 && area >= 120) {
      slabTop = Math.max(slabTop, m.bounds.max[1]);
    }
  }
  if (slabTop > 0.12) {
    const rising = meshes
      .filter((m) => {
        const area = (m.bounds.max[0] - m.bounds.min[0]) * (m.bounds.max[2] - m.bounds.min[2]);
        return m.bounds.min[1] <= slabTop + 0.35 && m.bounds.max[1] > slabTop + 0.55 && area < 400;
      })
      .map(toFootprint);
    if (rising.length) {
      layers.push({ y: slabTop + 0.025, blur: 4.5, alpha: 0.34, footprints: rising });
    }
  }
  return layers;
}

// Compute expected Lambertian relative illumination on the 6 cardinal normals for testing.
export function cardinalLuminance(mode = 'day') {
  const s = RENDER_PALETTE[mode] || RENDER_PALETTE.day;
  const skyL = relativeLuminance(parseHexRgb('#' + s.hemiSky.toString(16).padStart(6, '0')));
  const grdL = relativeLuminance(parseHexRgb('#' + s.hemiGround.toString(16).padStart(6, '0')));
  const normals = {
    top: [0, 1, 0],
    bottom: [0, -1, 0],
    east: [1, 0, 0],
    west: [-1, 0, 0],
    south: [0, 0, 1],
    north: [0, 0, -1],
  };
  const out = {};
  for (const [name, n] of Object.entries(normals)) {
    const sunDot = Math.max(0, n[0] * SUN_DIR[0] + n[1] * SUN_DIR[1] + n[2] * SUN_DIR[2]);
    const fillDot = Math.max(0, n[0] * FILL_DIR[0] + n[1] * FILL_DIR[1] + n[2] * FILL_DIR[2]);
    const rimDot = Math.max(0, n[0] * RIM_DIR[0] + n[1] * RIM_DIR[1] + n[2] * RIM_DIR[2]);
    const hemiMix = 0.5 * n[1] + 0.5;
    const hemiVal = s.hemi * (grdL * (1 - hemiMix) + skyL * hemiMix);
    const shade = surfaceShade(n[1], 12, 36);
    out[name] = Number(((sunDot * s.sunI + fillDot * s.fillI + rimDot * s.rimI + hemiVal) * shade * s.exposure).toFixed(3));
  }
  return out;
}
