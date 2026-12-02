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
    exposure: 1.06,
    emissive: 0.16,
    tint: [1, 1, 1],
    ghost: 0x111111,
    ghostOpacity: 0.055,
    creaseOpacity: 0.48,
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

// Physically-based surface response derived strictly from the contributor's declared
// roughness, emissive flag, and primitive shape — never altering the piece's hex colour.
export function materialProfile(m) {
  const rawRough = typeof m?.roughness === 'number' && Number.isFinite(m.roughness) ? m.roughness : 0.8;
  const type = m?.geometry?.type;
  const isGlazingOrWater = rawRough <= 0.38;
  const isMetalAccent = !isGlazingOrWater && rawRough <= 0.58 && !m?.emissive;
  const isPitchedRoof = type === 'cone' || type === 'prism';

  if (isGlazingOrWater) {
    return {
      roughness: Math.max(0.16, rawRough * 0.82),
      metalness: 0.14,
      envMapIntensity: 0.95,
      flatShading: type === 'prism',
    };
  }
  if (isMetalAccent) {
    return {
      roughness: Math.max(0.28, rawRough * 0.86),
      metalness: 0.36,
      envMapIntensity: 0.78,
      flatShading: type === 'prism',
    };
  }
  if (isPitchedRoof) {
    return {
      roughness: Math.min(rawRough, 0.70),
      metalness: 0.06,
      envMapIntensity: 0.32,
      flatShading: type === 'prism',
    };
  }
  return {
    roughness: Math.min(1, Math.max(0.55, rawRough)),
    metalness: 0,
    envMapIntensity: 0.06,
    flatShading: false,
  };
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
    const hemiMix = 0.5 * n[1] + 0.5;
    const hemiVal = s.hemi * (grdL * (1 - hemiMix) + skyL * hemiMix);
    out[name] = Number(((sunDot * s.sunI + fillDot * s.fillI + hemiVal) * s.exposure).toFixed(3));
  }
  return out;
}
