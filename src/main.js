// The viewer. Trusted code on main: it loads plots/index.json (built when the
// site is deployed), fetches each listed plot file from this same site, and builds meshes
// from the pure descriptions in geometry.js. All text from plots is shown with
// textContent, never as HTML.
//
// The look: an architect's studio model by day (a pale model on a pale table,
// soft sun shadows, open plots as numbered lots with a faint ghost tower), and
// at night the model goes dark and each tower's lantern lights up.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { label as stateLabel } from './live.js';
import { plotCenter, prismPositions, ghostFor, boxEdges, PLOT_SIZE, PLOT_COUNT, gridBounds, authorLine, creditHandle } from './geometry.js';
import {
  SUN_DIR, FILL_DIR, RIM_DIR, RENDER_PALETTE, materialProfile, isGroundSlab,
  edgeColorRgb, computePlotFrame, shadowBoundsForPlots, contactLayersForPlot,
  roundedBoxData, bevelRadius, bevelRidgePoint, surfaceShade, CONTACT_FADE, groupByMaterial, standingBase,
} from './render-style.js';

const canvas = document.getElementById('world');
const labelEl = document.getElementById('label');
const modeBtn = document.getElementById('mode');
const helpEl = document.getElementById('help');

const bounds = gridBounds();
const GRID_W = bounds.maxX - bounds.minX;
const GRID_D = bounds.maxZ - bounds.minZ;
const GRID_L = Math.max(GRID_W, GRID_D); // the grid's longer side

// Day and night ---------------------------------------------------------------
// tint: multiplies the ground and table colours (linear), so the pale
// textures go to deep ink at night without a second texture.
// exposure: with the warm day lights alone, pale colours render about 1.5x
// too dark (measured: street #dcd5c7 came out #b6a78a), so the day exposure
// lifts lit surfaces back to their hex values. Exposure also scales emissive
// light, so the day emissive is lower to keep windows reading as dark glass.
const linear = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const SKY = {
  day: { ...RENDER_PALETTE.day, tint: linear(...RENDER_PALETTE.day.tint) },
  night: { ...RENDER_PALETTE.night, tint: linear(...RENDER_PALETTE.night.tint) },
};
const TABLE_COLOR = new THREE.Color(RENDER_PALETTE.table);
let night = false;
let dirty = true;
let onPick, onPoint;
const orbitHelp = 'Drag to orbit. Select a tower or a plot marker to inspect it. Use arrow keys on the model to rotate.';


// Renderer, scene, camera -------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping ?? THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
// r187 removed PCFSoftShadowMap (it warns and falls back); its PCFShadowMap
// is the soft one, with shadow.radius as the blur.
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // the city is static: render the shadow map on demand

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY.day.bg);
scene.fog = new THREE.Fog(SKY.day.bg, 1.2 * GRID_L, 4 * GRID_L);

const camera = new THREE.PerspectiveCamera(40, 1, 1, 6000);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = !matchMedia('(prefers-reduced-motion: reduce)').matches;
orbit.maxPolarAngle = Math.PI * 0.49;
orbit.minDistance = 10;
orbit.maxDistance = 1200;

// Procedural studio environment map (no external assets) so glazing, water,
// metallic finials and pitched roofs catch subtle sky/horizon reflections.
function createStudioEnv(isNight) {
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(isNight ? 0x111622 : 0xdde7f3);
    const addPanel = (color, pos, scale) => {
      const geo = new THREE.BoxGeometry(...scale);
      const mat = new THREE.MeshBasicMaterial({ color });
      const panel = new THREE.Mesh(geo, mat);
      panel.position.set(...pos);
      envScene.add(panel);
      return [geo, mat];
    };
    const disposables = [
      // Zenith sky panel
      addPanel(isNight ? 0x263554 : 0xf4f8ff, [0, 12, 0], [28, 0.5, 28]),
      // Warm sun-side bounce card (east-northeast)
      addPanel(isNight ? 0x6b5230 : 0xfff0d4, [14, 5, -5], [0.5, 10, 16]),
      // Cool opposite fill card (west-southwest)
      addPanel(isNight ? 0x2a3d60 : 0xc6dbf4, [-14, 4, 8], [0.5, 9, 16]),
      // Grounded drafting table floor
      addPanel(isNight ? 0x0b0d12 : 0xbdb4a3, [0, -8, 0], [32, 0.5, 32]),
    ];
    const rt = pmrem.fromScene(envScene, 0.04);
    for (const [geo, mat] of disposables) { geo.dispose(); mat.dispose(); }
    pmrem.dispose();
    return rt.texture;
  } catch {
    return null;
  }
}
const envTextures = { day: createStudioEnv(false), night: createStudioEnv(true) };

// Lights ----------------------------------------------------------------------
const hemi = new THREE.HemisphereLight(SKY.day.hemiSky, SKY.day.hemiGround, SKY.day.hemi);
const sun = new THREE.DirectionalLight(SKY.day.sun, SKY.day.sunI);
sun.position.set(SUN_DIR[0] * 800, SUN_DIR[1] * 800, SUN_DIR[2] * 800);
sun.target.position.set(0, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.06;
sun.shadow.radius = 3;

// Secondary cool architectural fill (shadowless) keeps shaded facades readable
// and differentiates opposite vertical walls.
const fill = new THREE.DirectionalLight(SKY.day.fill, SKY.day.fillI);
fill.position.set(FILL_DIR[0] * 600, FILL_DIR[1] * 600, FILL_DIR[2] * 600);
fill.target.position.set(0, 0, 0);

// Cool rim from high behind (shadowless): a thin bright edge on roofs and on the
// shaded side of silhouettes so towers separate from the pale table at city scale.
const rim = new THREE.DirectionalLight(SKY.day.rim, SKY.day.rimI);
rim.position.set(RIM_DIR[0] * 600, RIM_DIR[1] * 600, RIM_DIR[2] * 600);
rim.target.position.set(0, 0, 0);

fitShadowCamera();
scene.add(hemi, sun, sun.target, fill, fill.target, rim, rim.target);

// Fit the sun's orthographic shadow camera tightly to the currently built plots
// (or the full grid when empty) in light view space to maximise texel sharpness.
function fitShadowCamera(pieces = []) {
  const sb = shadowBoundsForPlots(pieces, bounds);
  const cx = (sb.minX + sb.maxX) / 2;
  const cz = (sb.minZ + sb.maxZ) / 2;
  sun.target.position.set(cx, 0, cz);
  sun.position.set(cx + SUN_DIR[0] * 800, SUN_DIR[1] * 800, cz + SUN_DIR[2] * 800);
  sun.target.updateMatrixWorld(true);
  const cam = sun.shadow.camera;
  cam.position.copy(sun.position);
  cam.lookAt(sun.target.position);
  cam.updateMatrixWorld(true);
  const view = cam.matrixWorldInverse;
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const p = new THREE.Vector3();
  for (const x of [sb.minX, sb.maxX]) {
    for (const z of [sb.minZ, sb.maxZ]) {
      for (const y of [0, sb.maxY]) {
        p.set(x, y, z).applyMatrix4(view);
        min.min(p);
        max.max(p);
      }
    }
  }
  const m = 8;
  cam.left = min.x - m;
  cam.right = max.x + m;
  cam.bottom = min.y - m;
  cam.top = max.y + m;
  cam.near = Math.max(1, -max.z - m);
  cam.far = -min.z + m;
  cam.updateProjectionMatrix();
}

// Camera framing: a low three-quarter "skyline" view. The camera stands on
// the side of the city where the built plots are, so finished towers are in
// the foreground and the outlined city recedes behind them. Refitted on
// resize until the first input.
const VIEW_ELEVATION = THREE.MathUtils.degToRad(24);
const VIEW_TARGET_Y = 24;
let viewAzimuth = Math.PI / 4; // from the south-east (x is east, z is south) until the world is known
const viewFocus = new THREE.Vector3(0, VIEW_TARGET_Y, 0);
let viewZoom = 0.8; // share of the whole-grid distance
function aimAtBuilt(world) {
  const built = world.plots.filter((p) => p.meshes.length);
  if (!built.length) return;
  let cx = 0;
  let cz = 0;
  for (const p of built) {
    cx += p.center.x / built.length;
    cz += p.center.z / built.length;
  }
  // Off-centre building: stand on that side, a little to one side of it, and
  // look across it at the rest of the city.
  const off = Math.hypot(cx, cz) / (GRID_L / 2);
  if (off > 0.15) viewAzimuth = Math.atan2(cx, cz) - 0.5;
  viewFocus.set(cx * 0.86, VIEW_TARGET_Y, cz * 0.86);
  viewZoom = 0.89 - 0.25 * Math.min(1, off);
}
function fitCamera() {
  const c = Math.cos(VIEW_ELEVATION);
  const dir = new THREE.Vector3(Math.sin(viewAzimuth) * c, Math.sin(VIEW_ELEVATION), Math.cos(viewAzimuth) * c);
  const f = dir.clone().negate();
  const r = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0)).normalize();
  const u = new THREE.Vector3().crossVectors(r, f);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.9;
  const tanH = tanV * camera.aspect;
  let dist = 0;
  const p = new THREE.Vector3();
  for (const x of [bounds.minX, bounds.maxX]) {
    for (const z of [bounds.minZ, bounds.maxZ]) {
      for (const y of [0, 60]) {
        p.set(x, y - VIEW_TARGET_Y, z);
        dist = Math.max(dist, Math.abs(p.dot(r)) / tanH - p.dot(f), Math.abs(p.dot(u)) / tanV - p.dot(f));
      }
    }
  }
  orbit.maxDistance = Math.max(1200, dist * 1.25);
  const at = dist * viewZoom;
  orbit.target.copy(viewFocus);
  camera.position.copy(viewFocus).addScaledVector(dir, at);
  camera.lookAt(orbit.target);
  // Far from the city (a narrow, portrait window) push the fog back by as
  // much, so the near half of the city is not washed out.
  const push = Math.max(0, at - 1.5 * GRID_L);
  scene.fog.near = 1.2 * GRID_L + push;
  scene.fog.far = 4 * GRID_L + push;
  orbit.update();
}

// Slow auto-rotate (one turn in about 4 minutes) until the first input.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let touched = false, replaying = false;
let towerFramed = false;
orbit.autoRotate = !reducedMotion.matches;
reducedMotion.addEventListener('change', () => { orbit.autoRotate = !replaying && !touched && !reducedMotion.matches; orbit.enableDamping = !reducedMotion.matches; dirty = true; });
orbit.addEventListener('change', () => { dirty = true; });
orbit.autoRotateSpeed = 0.25; // 2 = 30 s per turn in OrbitControls, so 0.25 = 240 s
function firstInput() {
  if (touched) return;
  touched = true;
  orbit.autoRotate = false;
  for (const [type, fn] of INPUTS) window.removeEventListener(type, fn, true);
}
const INPUTS = [['pointerdown', firstInput], ['wheel', firstInput], ['keydown', firstInput]];
for (const [type, fn] of INPUTS) window.addEventListener(type, fn, { capture: true, passive: true });

// Ground: one canvas texture with streets, plot pads and plot numbers --------
function groundTexture(builtIds) {
  const scale = 4; // pixels per metre
  const w = Math.round(GRID_W * scale);
  const h = Math.round(GRID_D * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = RENDER_PALETTE.street;
  g.fillRect(0, 0, w, h);
  // Subtle drafted street centre-lines between lots so the grid reads as an architectural table.
  g.strokeStyle = RENDER_PALETTE.streetRule;
  g.lineWidth = 1;
  for (let n = 1; n <= PLOT_COUNT; n++) {
    const id = `p${String(n).padStart(3, '0')}`;
    const { x, z } = plotCenter(id);
    const px = Math.round((x - PLOT_SIZE / 2 - bounds.minX) * scale);
    const pz = Math.round((z - PLOT_SIZE / 2 - bounds.minZ) * scale);
    const side = PLOT_SIZE * scale;
    g.strokeRect(px - 4.5, pz - 4.5, side + 9, side + 9);
  }
  g.font = `600 ${6 * scale}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 1;
  const side = PLOT_SIZE * scale;
  for (let n = 1; n <= PLOT_COUNT; n++) {
    const id = `p${String(n).padStart(3, '0')}`;
    const { x, z } = plotCenter(id);
    const px = Math.round((x - PLOT_SIZE / 2 - bounds.minX) * scale);
    const pz = Math.round((z - PLOT_SIZE / 2 - bounds.minZ) * scale);
    if (builtIds.has(id)) {
      g.fillStyle = RENDER_PALETTE.builtPad;
      g.fillRect(px, pz, side, side);
      g.strokeStyle = RENDER_PALETTE.builtPadEdge;
      g.lineWidth = 2;
      g.strokeRect(px + 1, pz + 1, side - 2, side - 2);
      g.strokeStyle = RENDER_PALETTE.builtPadInner;
      g.lineWidth = 1;
      g.strokeRect(px + 3, pz + 3, side - 6, side - 6);
      continue;
    }
    g.fillStyle = RENDER_PALETTE.openPad;
    g.fillRect(px, pz, side, side);
    g.strokeStyle = RENDER_PALETTE.openPadEdge;
    g.lineWidth = 1;
    g.strokeRect(px + 0.5, pz + 0.5, side - 1, side - 1);
    g.fillStyle = RENDER_PALETTE.openPadLabel;
    g.fillText(id, px + side / 2, pz + side / 2);
  }
  // A faint board grain and a soft fall-off toward the grid's edge so the table
  // reads as a surface, not a flat fill (numbers and pads stay legible).
  g.save();
  g.globalAlpha = 0.03;
  g.fillStyle = g.createPattern(grainTile(), 'repeat');
  g.fillRect(0, 0, w, h);
  g.restore();
  const fall = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.hypot(w, h) / 2);
  fall.addColorStop(0, 'rgba(60, 50, 36, 0)');
  fall.addColorStop(1, 'rgba(60, 50, 36, 0.10)');
  g.fillStyle = fall;
  g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  return tex;
}

// A small deterministic grain tile (light and dark specks), repeated over the ground.
let grain = null;
function grainTile() {
  if (grain) return grain;
  const size = 64;
  grain = document.createElement('canvas');
  grain.width = grain.height = size;
  const g = grain.getContext('2d');
  const img = g.createImageData(size, size);
  let seed = 0x2f6b9d1;
  for (let i = 0; i < size * size; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const v = seed >>> 24;
    const o = i * 4;
    img.data[o] = img.data[o + 1] = img.data[o + 2] = v > 127 ? 255 : 40;
    img.data[o + 3] = Math.abs(v - 127) * 2;
  }
  g.putImageData(img, 0, 0);
  return grain;
}

// The table darkens gently away from the city (multiplies the table colour).
function tableFalloffTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.03, size / 2, size / 2, size * 0.36);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#dcd6cb');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// A soft round glow for the lantern halos (white; tinted per plot).
function haloTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,255,255,0.6)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Geometry and material caches --------------------------------------------
const geoCache = new Map();
function geometryFor({ type, args }) {
  const key = `${type}:${args.join(',')}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let geo;
  if (type === 'box') {
    // Bevelled box: same declared size, edges rounded by a radius scaled to its smallest side.
    // Tall walls get rows just above the foot so the baked contact fades over metres.
    const cuts = args[1] > CONTACT_FADE * 1.5 ? [CONTACT_FADE / 2 - args[1] / 2, CONTACT_FADE - args[1] / 2] : [];
    const data = roundedBoxData(...args, bevelRadius(args), cuts);
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(data.normals, 3));
    geo.setIndex(data.indices);
  }
  else if (type === 'cylinder') geo = columnGeometry(...args);
  else if (type === 'cone') geo = new THREE.ConeGeometry(args[0], args[1], 24);
  // Small rounds (tree crowns, finials, lamps) need fewer facets to read as smooth.
  else if (type === 'sphere') geo = args[0] < 1 ? new THREE.SphereGeometry(args[0], 14, 9) : args[0] < 3 ? new THREE.SphereGeometry(args[0], 20, 13) : new THREE.SphereGeometry(args[0], 28, 18);
  else if (type === 'prism') {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(prismPositions(...args), 3));
    geo.computeVertexNormals();
  }
  geoCache.set(key, geo);
  return geo;
}

// A cylinder (possibly tapered) with one extra ring just above its foot, so the
// baked contact shading fades over a few metres instead of the whole column.
function columnGeometry(top, bottom, height) {
  const tall = height > CONTACT_FADE * 2;
  const geo = new THREE.CylinderGeometry(top, bottom, height, 24, tall ? 2 : 1);
  if (!tall) return geo;
  const pos = geo.attributes.position;
  const y = CONTACT_FADE - height / 2;
  const t = CONTACT_FADE / height;
  const scale = (bottom + (top - bottom) * t) / ((top + bottom) / 2 || 1);
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(pos.getY(i)) > 1e-6) continue; // only the middle ring of the wall
    pos.setXYZ(i, pos.getX(i) * scale, y, pos.getZ(i) * scale);
  }
  return geo;
}

const edgeGeoCache = new Map();
function edgePositionsFor(geometry) {
  const key = `${geometry.type}:${geometry.args.join(',')}`;
  if (edgeGeoCache.has(key)) return edgeGeoCache.get(key);
  if (geometry.type === 'sphere') {
    edgeGeoCache.set(key, null);
    return null;
  }
  if (geometry.type === 'box') {
    // The 12 arrises of the box, laid on the ridge of their bevel.
    const half = geometry.args.map((v) => v / 2);
    const r = bevelRadius(geometry.args);
    const arr = [];
    for (let axis = 0; axis < 3; axis++) {
      const a = (axis + 1) % 3, b = (axis + 2) % 3;
      for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
        const p0 = [0, 0, 0], p1 = [0, 0, 0];
        p0[axis] = -half[axis]; p1[axis] = half[axis];
        p0[a] = p1[a] = sa * half[a];
        p0[b] = p1[b] = sb * half[b];
        arr.push(...bevelRidgePoint(p0, half, r), ...bevelRidgePoint(p1, half, r));
      }
    }
    const out = new Float32Array(arr);
    edgeGeoCache.set(key, out);
    return out;
  }
  const edges = new THREE.EdgesGeometry(geometryFor(geometry), 28);
  const arr = edges.attributes.position ? new Float32Array(edges.attributes.position.array) : null;
  edges.dispose();
  edgeGeoCache.set(key, arr);
  return arr;
}

const matCache = new Map();
function materialFor(m) {
  const prof = materialProfile(m);
  const key = `${m.color}|${m.emissive}|${prof.roughness.toFixed(3)}|${prof.metalness}|${prof.envMapIntensity}|${prof.flatShading}`;
  if (matCache.has(key)) return matCache.get(key);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(m.color),
    roughness: prof.roughness,
    metalness: prof.metalness,
    envMapIntensity: prof.envMapIntensity,
    emissive: new THREE.Color(m.emissive ?? '#000000'),
    emissiveIntensity: (night ? SKY.night : SKY.day).emissive,
    flatShading: prof.flatShading,
    vertexColors: true, // baked contact and roof/facade shading (multiplies the hex colour)
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  matCache.set(key, mat);
  return mat;
}

// Bake one plot's primitives of one material into a single indexed geometry in world
// space, with a per-vertex shading term (contact darkening near the surface each
// primitive stands on, lighter tops, darker undersides).
function mergedGeometry(members, all) {
  let vertices = 0, indices = 0;
  const parts = members.map((m) => {
    const geo = geometryFor(m.geometry);
    const count = geo.attributes.position.count;
    vertices += count;
    indices += geo.index ? geo.index.count : count;
    return { m, geo, count, base: standingBase(m, all) };
  });
  const pos = new Float32Array(vertices * 3);
  const nor = new Float32Array(vertices * 3);
  const col = new Float32Array(vertices * 3);
  const idx = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vo = 0, io = 0;
  for (const { m, geo, count, base } of parts) {
    const P = geo.attributes.position.array;
    const N = geo.attributes.normal.array;
    const [mx, my, mz] = m.position;
    const c = Math.cos(m.rotationY), s = Math.sin(m.rotationY);
    for (let i = 0; i < count; i++) {
      const k = i * 3, o = (vo + i) * 3;
      const x = P[k], y = P[k + 1], z = P[k + 2];
      pos[o] = mx + x * c + z * s;
      pos[o + 1] = my + y;
      pos[o + 2] = mz - x * s + z * c;
      const nx = N[k], ny = N[k + 1], nz = N[k + 2];
      nor[o] = nx * c + nz * s;
      nor[o + 1] = ny;
      nor[o + 2] = -nx * s + nz * c;
      const shade = surfaceShade(ny, my + y - base, my + y);
      col[o] = col[o + 1] = col[o + 2] = shade;
    }
    if (geo.index) {
      const I = geo.index.array;
      for (let i = 0; i < I.length; i++) idx[io + i] = I[i] + vo;
      io += I.length;
    } else {
      for (let i = 0; i < count; i++) idx[io + i] = vo + i;
      io += count;
    }
    vo += count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
  merged.setIndex(new THREE.BufferAttribute(idx, 1));
  merged.computeBoundingSphere();
  return merged;
}

const creaseMat = new THREE.LineBasicMaterial({
  vertexColors: true,
  transparent: true,
  opacity: SKY.day.creaseOpacity,
  depthWrite: false,
});
const contactGeo = new THREE.PlaneGeometry(PLOT_SIZE, PLOT_SIZE);
contactGeo.rotateX(-Math.PI / 2);

// One merged vertex-colored LineSegments per built plot for crisp roof, cornice,
// setback and facade arris definition at city scale (1 draw call per plot).
function buildCreaseLines(plot) {
  const positions = [];
  const colors = [];
  for (const m of plot.meshes) {
    const raw = edgePositionsFor(m.geometry);
    if (!raw || !raw.length) continue;
    const [mx, my, mz] = m.position;
    const cos = Math.cos(m.rotationY);
    const sin = Math.sin(m.rotationY);
    const isRoofShape = m.geometry.type === 'cone' || m.geometry.type === 'prism';
    const topThreshold = m.bounds.max[1] - 0.12;
    for (let i = 0; i < raw.length; i += 6) {
      const x0 = mx + raw[i] * cos + raw[i + 2] * sin;
      const y0 = my + raw[i + 1];
      const z0 = mz - raw[i] * sin + raw[i + 2] * cos;
      const x1 = mx + raw[i + 3] * cos + raw[i + 5] * sin;
      const y1 = my + raw[i + 4];
      const z1 = mz - raw[i + 3] * sin + raw[i + 5] * cos;
      positions.push(x0, y0, z0, x1, y1, z1);
      const isUpperHorizontal = Math.abs(y0 - y1) < 0.05 && y0 >= topThreshold;
      const rgb = edgeColorRgb(m.color, isRoofShape || isUpperHorizontal);
      colors.push(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
    }
  }
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const lines = new THREE.LineSegments(geo, creaseMat);
  lines.renderOrder = 1;
  return lines;
}

// Soft procedural contact ambient occlusion grounding a tower's base onto its
// street pad and plinth terrace.
function buildContactAO(plot) {
  const layers = contactLayersForPlot(plot);
  if (!layers.length) return [];
  const size = 128;
  const pxPerM = size / PLOT_SIZE;
  const out = [];
  for (const layer of layers) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const drawFootprints = (padPx, alpha) => {
      g.fillStyle = `rgba(26, 22, 16, ${alpha})`;
      for (const fp of layer.footprints) {
        const cx = (fp.x + PLOT_SIZE / 2) * pxPerM;
        const cz = (fp.z + PLOT_SIZE / 2) * pxPerM;
        g.save();
        g.translate(cx, cz);
        if (fp.kind === 'circle') {
          g.beginPath();
          g.arc(0, 0, Math.max(1, fp.r * pxPerM + padPx), 0, Math.PI * 2);
          g.fill();
        } else {
          if (fp.rot) g.rotate(-fp.rot);
          const w = fp.w * pxPerM + padPx * 2;
          const d = fp.d * pxPerM + padPx * 2;
          g.fillRect(-w / 2, -d / 2, w, d);
        }
        g.restore();
      }
    };
    // Concentric soft falloff rings (deterministic without relying on ctx.filter blur support).
    drawFootprints(layer.blur * 1.15, layer.alpha * 0.24);
    drawFootprints(layer.blur * 0.65, layer.alpha * 0.38);
    drawFootprints(layer.blur * 0.28, layer.alpha * 0.55);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: (night ? SKY.night : SKY.day).contactOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const mesh = new THREE.Mesh(contactGeo, mat);
    mesh.position.set(plot.center.x, layer.y, plot.center.z);
    mesh.renderOrder = 0;
    out.push({ mesh, tex, mat });
  }
  return out;
}

// Build the world ----------------------------------------------------------
let pickables = []; // meshes and invisible plot pads, each tagged with its plot
let groundMat = null;
let tableMat = null;
let ghostMat = null;
const halos = [];
const HALO_SIZE = 26; // metres across

// A lantern is often inside its own belfry or lamp; pull each halo up to 7 m
// toward the camera so the walls around the lantern do not hide it (towers
// in front still do).
const _toCamera = new THREE.Vector3();
function placeHalos() {
  if (!night) return;
  for (const halo of halos) {
    const at = halo.userData.lantern;
    _toCamera.subVectors(camera.position, at);
    const d = _toCamera.length();
    halo.position.copy(at).addScaledVector(_toCamera, d > 1 ? Math.min(7, d / 2) / d : 0);
  }
}

const lots = new Map();
const lanternTexture = haloTexture();
const projected = new THREE.Vector3();
let visitors = [];
let visiblePieces = [], markerSignature, builtGroundSignature = '';
function build(world) {

  // The table: a large plane under and around the grid. Pushed back in depth
  // so it never shows through the ground 5 cm above it.
  tableMat = new THREE.MeshStandardMaterial({ color: TABLE_COLOR.clone(), map: tableFalloffTexture(), roughness: 1, metalness: 0, envMapIntensity: 0.04, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 4 });
  const table = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), tableMat);
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.05;
  table.receiveShadow = true;
  scene.add(table);

  groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(new Set()), roughness: 1, metalness: 0, envMapIntensity: 0.04 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GRID_W, GRID_D), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const padGeo = new THREE.BoxGeometry(PLOT_SIZE, 0.2, PLOT_SIZE);
  const padMat = new THREE.MeshBasicMaterial({ visible: false });
  ghostMat = new THREE.LineBasicMaterial({color: SKY.day.ghost, transparent:true, opacity: SKY.day.ghostOpacity, depthWrite:false});
  for (const plot of world.plots) {
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(plot.center.x, 0.1, plot.center.z);
    scene.add(pad);
    const g = ghostFor(plot.id);
    const wire = new THREE.BufferGeometry();
    wire.setAttribute('position', new THREE.Float32BufferAttribute(boxEdges(0, 0, g.width, g.height), 3));
    const ghost = new THREE.LineSegments(wire, ghostMat);
    ghost.position.set(plot.center.x, 0, plot.center.z);
    scene.add(ghost);
    lots.set(plot.id, {pad, ghost, plot, art:null, group:null, solids:[], contacts:[], creases:null, halo:null, pin:null, mark:null});
  }
  applySky();
  aimAtBuilt(world);
  if (!walking) fitCamera();
}

// The pads stay in world space while their occupants and work markers change.
function install(lot, plot) {
  if (lot.art === plot) return;
  if (lot.group) scene.remove(lot.group);
  if (lot.creases) {
    lot.creases.geometry.dispose();
    lot.creases = null;
  }
  for (const c of lot.contacts) {
    c.tex.dispose();
    c.mat.dispose();
  }
  lot.contacts = [];
  for (const mesh of lot.solids) mesh.geometry.dispose();
  lot.solids = [];
  if (lot.halo) {
    scene.remove(lot.halo);
    halos.splice(halos.indexOf(lot.halo), 1);
    lot.halo.material.dispose();
  }
  lot.art = plot;
  lot.group = lot.halo = null;
  if (!plot) return;
  lot.group = new THREE.Group();
  // One merged mesh per material (and shadow role) per plot keeps the draw calls
  // to a handful per tower; every primitive is still drawn at its own size and place.
  const groups = groupByMaterial(plot.meshes, (m) => materialFor(m).uuid + (isGroundSlab(m) ? '|slab' : '|cast'));
  for (const [key, members] of groups) {
    const mesh = new THREE.Mesh(mergedGeometry(members, plot.meshes), materialFor(members[0]));
    mesh.castShadow = key.endsWith('|cast');
    mesh.receiveShadow = true;
    mesh.userData.plot = plot;
    mesh.userData.primitives = members.length;
    lot.group.add(mesh);
    lot.solids.push(mesh);
  }
  const creases = buildCreaseLines(plot);
  if (creases) {
    lot.group.add(creases);
    lot.creases = creases;
  }
  const contacts = buildContactAO(plot);
  for (const c of contacts) lot.group.add(c.mesh);
  lot.contacts = contacts;
  scene.add(lot.group);
  if (plot.lantern) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({map:lanternTexture,
      color:plot.lantern.color, blending:THREE.AdditiveBlending, transparent:true, depthWrite:false, opacity:night ? SKY.night.halo : 0}));
    halo.position.set(...plot.lantern.position);
    halo.userData.lantern = halo.position.clone();
    halo.scale.set(HALO_SIZE, HALO_SIZE, 1);
    halo.visible = night;
    scene.add(halo);
    halos.push(halo);
    lot.halo = halo;
  }
}

function workMarker(lot, kind) {
  if (lot.kind === kind) return;
  lot.kind = kind;
  if (lot.mark) {
    scene.remove(lot.mark);
    lot.mark.geometry.dispose();
    lot.mark.material.dispose();
    lot.mark = null;
  }
  if (!kind) return;
  const scaffold = kind === 'claimed';
  const height = scaffold ? 24 : kind === 'historical' ? 29 : 3;
  const points = boxEdges(0, 0, 26, height);
  if (scaffold) points.push(-13,0,13,13,height,13,13,0,13,-13,height,13);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const color = scaffold ? 0xb86e21 : kind === 'arrived' ? 0xe39a29 : 0x875499;
  lot.mark = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({color, transparent:true}));
  lot.mark.position.copy(lot.pad.position);
  scene.add(lot.mark);
}

function updateWorld(pieces, slots, rows, arrivals = [], credits = new Map()) {
  const signature = JSON.stringify([[...slots].map(([id,slot]) => [id,slot.title]),
    [...rows].map(([id,row]) => [id,row?.state,row?.handle])]);
  if (!arrivals.length && signature === markerSignature && pieces.length === visiblePieces.length &&
      pieces.every((plot,i) => visiblePieces[i] === plot)) return;
  visiblePieces = pieces;
  markerSignature = signature;
  const built = new Map(pieces.map(p => [p.id, p]));
  pickables = [];
  for (const [id, lot] of lots) {
    const plot = built.get(id) || null, slot = slots.get(id), row = rows.get(id);
    install(lot, plot);
    lot.ghost.visible = !plot;
    lot.pad.userData.plot = plot || {id, title:slot?.title, status:row ? stateLabel(row) : slot ? 'Open plot' : 'Uncommissioned plot'};
    if (plot || slot || row) pickables.push(lot.pad);
    if (lot.solids.length) pickables.push(...lot.solids);
    if (plot && arrivals.includes(id)) {
      if (!reducedMotion.matches) lot.arrival = performance.now();
      const by = creditHandle(credits.get(id)) || creditHandle(plot.author);
      lot.caption ??= document.createElement('span');
      lot.caption.className = 'arrival-caption';
      lot.caption.textContent = by ? 'Placed by ' + by : 'Tower placed';
      document.getElementById('plot-markers').append(lot.caption);
      lot.captionUntil = performance.now() + 2400;
    }
    if (!plot && lot.caption) { lot.caption.remove(); lot.caption = null; }
    if (!plot) lot.arrival = undefined;
    workMarker(lot, row?.state || (lot.arrival !== undefined ? 'arrived' : null));
    if (slot) {
      if (!lot.pin) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'plot-pin';
        button.dataset.plot = id;
        button.onclick = () => onPick(id);
        button.onfocus = () => {
          if (button.dataset.offscreen) {
            focusPlot({center:lot.plot.center});
            camera.updateMatrixWorld();
            overlays();
          }
          shareLot(lot);
          const rect = button.getBoundingClientRect();
          labelEl.textContent = button.title;
          labelEl.style.left = Math.max(6,Math.min(innerWidth-228,rect.left))+'px';
          labelEl.style.top = Math.max(6,rect.top-36)+'px';
          labelEl.hidden = false;
        };
        button.onblur = () => { labelEl.hidden = true; };
        button.onpointerenter = () => shareLot(lot);
        document.getElementById('plot-markers').append(button);
        lot.pin = button;
      }
      lot.pin.dataset.state = row?.state || 'open';
      lot.pin.textContent = !row ? '+' : row.state === 'claimed' ? '⚑' : '◇';
      lot.pin.title = id + ' · ' + slot.title + ' · ' + stateLabel(row);
      lot.pin.setAttribute('aria-label', lot.pin.title);
    } else if (lot.pin) { lot.pin.remove(); lot.pin = null; }
  }
  const builtSig = [...built.keys()].sort().join(',');
  if (groundMat && builtSig !== builtGroundSignature) {
    builtGroundSignature = builtSig;
    const prevMap = groundMat.map;
    groundMat.map = groundTexture(new Set(built.keys()));
    groundMat.needsUpdate = true;
    prevMap?.dispose();
  }
  fitShadowCamera(pieces);
  canvas.dataset.built = String(built.size);
  renderer.shadowMap.needsUpdate = dirty = true;
}
function shareLot(lot) { onPoint?.({x:lot.pad.position.x, y:lot.pad.position.z, slot:lot.plot.id}); }
function setVisitors(peers) {
  const layer = document.getElementById('visitors');
  visitors = peers.map(peer => {
    const node = document.createElement('span');
    node.className = 'visitor-pin';
    node.title = peer.handle;
    return {node, peer};
  });
  layer.replaceChildren(...visitors.map(v => v.node));
  dirty = true;
}
function projectNode(node, x, y, z, occupied) {
  projected.set(x,y,z).project(camera);
  const outside = Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1 || Math.abs(projected.z) > 1;
  // Offscreen plot buttons stay in keyboard order. Focus brings their lot into view.
  if (occupied && outside) {
    node.dataset.offscreen = 'true';
    node.style.transform = 'translate(-200px,-200px)';
    return;
  }
  delete node.dataset.offscreen;
  node.hidden = outside;
  if (outside) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const anchorX = (projected.x+1)*w/2, anchorY = (1-projected.y)*h/2;
  let px = anchorX, py = anchorY;
  if (occupied) {
    // A steep view can project adjacent rows onto the same pixel. Keep each
    // button reachable and draw a fine leader back to the surveyed position.
    for (let k=0;k<200;k++) {
      const r = 5*Math.sqrt(k), theta = k*2.4;
      px = Math.max(12,Math.min(w-12,anchorX + r*Math.cos(theta)));
      py = Math.max(12,Math.min(h-12,anchorY + r*Math.sin(theta)));
      if (!occupied.some(p=>Math.abs(p.x-px)<25 && Math.abs(p.y-py)<25)) break;
    }
    occupied.push({x:px,y:py});
    node.style.setProperty('--leader-length',Math.hypot(px-anchorX,py-anchorY)+'px');
    node.style.setProperty('--leader-angle',Math.atan2(anchorY-py,anchorX-px)+'rad');
  }
  node.style.transform = 'translate(' + px + 'px,' + py + 'px) translate(-50%, -50%)';
}
function overlays() {
  const occupied = [];
  for (const lot of lots.values()) if (lot.pin) projectNode(lot.pin,lot.pad.position.x,lot.kind ? 24 : 3,lot.pad.position.z,occupied);
  for (const lot of lots.values()) if (lot.caption)
    projectNode(lot.caption,lot.pad.position.x,(lot.art?.lantern?.position[1] || 25)+5,lot.pad.position.z);
  for (const {node,peer} of visitors) projectNode(node,peer.x,5,peer.y);
}
function clearArrivals() {
  for (const lot of lots.values()) {
    lot.caption?.remove();
    lot.caption = null;
    if (lot.arrival === undefined) continue;
    lot.arrival = undefined;
    if (lot.group) lot.group.position.y = 0;
    if (lot.kind === 'arrived') workMarker(lot,null);
    renderer.shadowMap.needsUpdate = dirty = true;
  }
}
function animateWork(now) {
  for (const lot of lots.values()) {
    if (lot.caption && now >= lot.captionUntil) { lot.caption.remove(); lot.caption = null; }
    if (lot.arrival !== undefined && lot.group) {
      const t = reducedMotion.matches ? 1 : Math.min(1,(now-lot.arrival)/1000);
      lot.group.position.y = 8 * (1-t)**2;
      if (t === 1) { lot.arrival = undefined; workMarker(lot,null); }
      renderer.shadowMap.needsUpdate = dirty = true;
    }
    if (lot.mark && ['checked','submitted','agreeing'].includes(lot.kind)) {
      const opacity = reducedMotion.matches ? 1 : .66 + .34 * Math.cos(now/330);
      if (lot.mark.material.opacity !== opacity) { lot.mark.material.opacity = opacity; dirty = true; }
    }
  }
}

// Hover label ---------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const streetPlane = new THREE.Plane(new THREE.Vector3(0,1,0),0);
const groundPoint = new THREE.Vector3();
let pointerInside = false;
canvas.addEventListener('pointermove', (ev) => {
  const r = canvas.getBoundingClientRect();
  pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  pointerInside = ev.pointerType !== 'touch';
  dirty = true;
  labelEl.style.left = `${Math.max(6, Math.min(innerWidth - 228, ev.clientX + 14))}px`;
  labelEl.style.top = `${Math.min(innerHeight - 72, ev.clientY + 14)}px`;
});
canvas.addEventListener('pointerleave', () => {
  pointerInside = false;
  labelEl.hidden = true;
});

function updateLabel() {
  if (!pointerInside || walking) return;
  raycaster.setFromCamera(pointer, camera);
  const hit = raycaster.intersectObjects(pickables, false)[0];
  if (!hit) {
    const at = raycaster.ray.intersectPlane(streetPlane, groundPoint);
    if (at) onPoint?.({x:at.x,y:at.z});
    labelEl.hidden = true;
    return;
  }
  const { id, title, author, status } = hit.object.userData.plot;
  shareLot(lots.get(id));
  labelEl.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = title ? `${id} · ${title}` : `${id} · open plot`;
  labelEl.append(strong);
  const line = document.createElement('span');
  if (status) line.textContent = status;
  else line.textContent = authorLine(title, author);
  labelEl.append(line);
  labelEl.hidden = false;
}

// Day and night -------------------------------------------------------------
function applySky() {
  const s = night ? SKY.night : SKY.day;
  scene.background.set(s.bg);
  scene.fog.color.set(s.bg);
  scene.environment = night ? envTextures.night : envTextures.day;
  hemi.color.set(s.hemiSky);
  hemi.groundColor.set(s.hemiGround);
  hemi.intensity = s.hemi;
  sun.color.set(s.sun);
  sun.intensity = s.sunI;
  fill.color.set(s.fill);
  fill.intensity = s.fillI;
  rim.color.set(s.rim);
  rim.intensity = s.rimI;
  renderer.toneMappingExposure = s.exposure;
  for (const mat of matCache.values()) mat.emissiveIntensity = s.emissive;
  creaseMat.opacity = s.creaseOpacity;
  for (const lot of lots.values()) {
    for (const c of lot.contacts) c.mat.opacity = s.contactOpacity;
  }
  if (groundMat) groundMat.color.copy(s.tint);
  if (tableMat) tableMat.color.copy(TABLE_COLOR).multiply(s.tint);
  if (ghostMat) {
    ghostMat.color.set(s.ghost);
    ghostMat.opacity = s.ghostOpacity;
  }
  for (const halo of halos) {
    halo.material.opacity = s.halo;
    halo.visible = s.halo > 0;
  }
  renderer.shadowMap.needsUpdate = true;
  dirty = true;
}

// Walk mode: WASD or arrow keys to move, drag to look ------------------------
let walking = false;
const keys = new Set();
let yaw = 0;
let pitch = 0;
let dragging = false;
const EYE = 1.7;
function setWalking(value) {
  walking = value;
  dirty = true;
  keys.clear();
  orbit.enabled = !walking;
  modeBtn.textContent = walking ? 'Exit walk' : 'Walk';
  modeBtn.setAttribute('aria-pressed', String(walking));
  helpEl.textContent = walking ? 'Drag to look around. Use the step buttons, WASD or arrow keys to walk.' : orbitHelp;
  if (walking) {
    const target = orbit.target.clone();
    camera.position.set(target.x, EYE, target.z + PLOT_SIZE / 2 + 6);
    yaw = 0;
    pitch = 0;
    labelEl.hidden = true;
  } else {
    orbit.target.set(camera.position.x, 0, camera.position.z - 40);
    camera.position.set(camera.position.x, 120, camera.position.z + 120);
  }
  document.getElementById('steps').hidden = !walking;
  for (const id of ['zoom-in','zoom-out']) document.getElementById(id).disabled = walking;
}
modeBtn.addEventListener('click', () => {
  setWalking(!walking);
  canvas.focus({ preventScroll: true });
});
canvas.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (walking) {
    if (['arrowup','arrowdown','arrowleft','arrowright','w','a','s','d','shift'].includes(key)) {
      e.preventDefault();
      keys.add(key);
    }
  } else if (['arrowup','arrowdown','arrowleft','arrowright'].includes(key)) {
    e.preventDefault();
    const polar = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
    if (key === 'arrowleft') polar.theta -= .12;
    if (key === 'arrowright') polar.theta += .12;
    if (key === 'arrowup') polar.phi -= .08;
    if (key === 'arrowdown') polar.phi += .08;
    polar.phi = THREE.MathUtils.clamp(polar.phi,.1,orbit.maxPolarAngle);
    camera.position.setFromSpherical(polar).add(orbit.target);
    orbit.update();
  }
});
window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('blur', () => keys.clear());
let down;
canvas.addEventListener('pointerdown', e => {
  dragging = true;
  down = [e.clientX,e.clientY];
});
canvas.addEventListener('pointerup', e => {
  if (e.button === 0 && down && Math.hypot(e.clientX-down[0], e.clientY-down[1]) < 5) {
    const r = canvas.getBoundingClientRect();
    pointer.set(2*(e.clientX-r.left)/r.width-1, 1-2*(e.clientY-r.top)/r.height);
    raycaster.setFromCamera(pointer,camera);
    const plot = raycaster.intersectObjects(pickables,false)[0]?.object.userData.plot;
    if (plot) onPick?.(plot.id);
  }
});
window.addEventListener('pointerup', () => { dragging = false; down = null; });
canvas.addEventListener('pointercancel', () => { dragging = false; down = null; });
canvas.addEventListener('pointermove', (e) => {
  if (!walking || !dragging) return;
  yaw -= e.movementX * 0.004;
  pitch = Math.max(-1.2, Math.min(1.2, pitch - e.movementY * 0.004));
});

function stepWalk(dt) {
  const speed = (keys.has('shift') ? 30 : 12) * dt;
  const fwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
  const side = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
  camera.position.x += (-Math.sin(yaw) * fwd + Math.cos(yaw) * side) * speed;
  camera.position.z += (-Math.cos(yaw) * fwd - Math.sin(yaw) * side) * speed;
  camera.position.x = Math.max(bounds.minX, Math.min(bounds.maxX, camera.position.x));
  camera.position.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, camera.position.z));
  camera.position.y = EYE;
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  onPoint?.({x:camera.position.x,y:camera.position.z});
}

// Loop ------------------------------------------------------------------------
function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    dirty = true;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!touched && !walking && !towerFramed) fitCamera();
  }
}

let last = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  if (!visible) { requestAnimationFrame(frame); return; }
  resize();
  if (walking) { stepWalk(dt); dirty = true; }
  else orbit.update(dt);
  animateWork(now);
  if (dirty) {
    camera.updateMatrixWorld();
    overlays();
    updateLabel();
    placeHalos();
    renderer.render(scene, camera);
    dirty = false;
  }
  requestAnimationFrame(frame);
}

let visible = true;
new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
function focusPlot(plot, { initial = false } = {}) {
  towerFramed = true;
  if (!initial) firstInput();
  if (walking) setWalking(false);
  const frame = computePlotFrame(plot, camera.aspect, camera.fov);
  orbit.target.set(...frame.target);
  camera.position.set(...frame.position);
  orbit.update();
  labelEl.hidden = true;
}
export function openModel(world, pick, point) {
  onPick = pick;
  onPoint = point;
  helpEl.textContent = orbitHelp;
  resize();
  build(world);
  function reset() {
    towerFramed = false;
    if (walking) setWalking(false);
    fitCamera();
    dirty = true;
  }
  document.getElementById('reset').onclick = reset;
  function zoom(factor) {
    const offset = camera.position.clone().sub(orbit.target);
    const distance = THREE.MathUtils.clamp(offset.length()*factor, orbit.minDistance, orbit.maxDistance);
    camera.position.copy(orbit.target).add(offset.setLength(distance));
    orbit.update();
  }
  document.getElementById('zoom-in').onclick = () => zoom(.8);
  document.getElementById('zoom-out').onclick = () => zoom(1.25);
  for (const [id, distance] of [['forward', 5], ['backward', -5]]) {
    document.getElementById(id).onclick = () => {
      camera.position.x -= Math.sin(yaw) * distance;
      camera.position.z -= Math.cos(yaw) * distance;
      stepWalk(0);
    };
  }
  requestAnimationFrame(frame);
  return {
    updateWorld, setVisitors, clearArrivals,
    setReplay(active) {
      replaying = active;
      orbit.autoRotate = !replaying && !touched && !reducedMotion.matches;
    },
    setNight(value) { night = value; applySky(); },
    reset,
    focus: focusPlot,
  };
}
