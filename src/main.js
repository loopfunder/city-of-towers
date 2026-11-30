// The viewer. Trusted code on main: it loads plots/index.json (generated on
// main), fetches each listed plot file from this same site, and builds meshes
// from the pure descriptions in geometry.js. All text from plots is shown with
// textContent, never as HTML.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { describeWorld, registryEntries, plotCenter, prismPositions, PLOT_SIZE, gridBounds } from './geometry.js';

const canvas = document.getElementById('world');
const statusEl = document.getElementById('status');
const labelEl = document.getElementById('label');
const modeBtn = document.getElementById('mode');
const dayBtn = document.getElementById('daynight');
const helpEl = document.getElementById('help');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 4000);
const bounds = gridBounds();
camera.position.set(0, 260, bounds.maxZ + 200);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.maxPolarAngle = Math.PI * 0.49;
orbit.minDistance = 10;
orbit.maxDistance = 1200;

// Lights and sky -----------------------------------------------------------
const hemi = new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.2);
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(-300, 500, 200);
scene.add(hemi, sun);
const SKY = {
  day: { bg: 0x9ccbee, fog: 0x9ccbee, hemi: 1.2, sun: 2.2, emissive: 0.6 },
  night: { bg: 0x0b1026, fog: 0x0b1026, hemi: 0.15, sun: 0.08, emissive: 2.2 },
};
scene.fog = new THREE.Fog(SKY.day.fog, 600, 2200);
let night = false;

// Ground: one canvas texture with streets, plot pads and plot numbers ------
function groundTexture(builtIds) {
  const scale = 4; // pixels per metre
  const w = Math.round((bounds.maxX - bounds.minX) * scale);
  const h = Math.round((bounds.maxZ - bounds.minZ) * scale);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#4b4f55';
  g.fillRect(0, 0, w, h);
  g.font = `${8 * scale}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let n = 1; n <= 120; n++) {
    const id = `p${String(n).padStart(3, '0')}`;
    const { x, z } = plotCenter(id);
    const px = (x - PLOT_SIZE / 2 - bounds.minX) * scale;
    const pz = (z - PLOT_SIZE / 2 - bounds.minZ) * scale;
    g.fillStyle = builtIds.has(id) ? '#7c8a63' : '#9aa38c';
    g.fillRect(px, pz, PLOT_SIZE * scale, PLOT_SIZE * scale);
    if (!builtIds.has(id)) {
      g.fillStyle = 'rgba(30,35,30,0.55)';
      g.fillText(id, px + (PLOT_SIZE * scale) / 2, pz + (PLOT_SIZE * scale) / 2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Geometry and material caches --------------------------------------------
const geoCache = new Map();
function geometryFor({ type, args }) {
  const key = `${type}:${args.join(',')}`;
  if (geoCache.has(key)) return geoCache.get(key);
  let geo;
  if (type === 'box') geo = new THREE.BoxGeometry(...args);
  else if (type === 'cylinder') geo = new THREE.CylinderGeometry(args[0], args[1], args[2], 24);
  else if (type === 'cone') geo = new THREE.ConeGeometry(args[0], args[1], 24);
  else if (type === 'sphere') geo = new THREE.SphereGeometry(args[0], 24, 16);
  else if (type === 'prism') {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(prismPositions(...args), 3));
    geo.computeVertexNormals();
  }
  geoCache.set(key, geo);
  return geo;
}

const matCache = new Map();
function materialFor(m) {
  const key = `${m.color}|${m.emissive}|${m.roughness}`;
  if (matCache.has(key)) return matCache.get(key);
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(m.color),
    roughness: m.roughness,
    metalness: 0,
    emissive: new THREE.Color(m.emissive ?? '#000000'),
    emissiveIntensity: SKY.day.emissive,
    flatShading: m.geometry.type === 'prism',
  });
  matCache.set(key, mat);
  return mat;
}

// Build the world ----------------------------------------------------------
const pickables = []; // meshes and invisible plot pads, each tagged with its plot

async function loadJson(path) {
  const res = await fetch(path, { cache: 'no-cache', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

async function load() {
  let index = { plots: [] };
  try {
    index = await loadJson('plots/index.json');
  } catch (e) {
    console.warn('no registry yet', e);
  }
  const entries = registryEntries(index);
  const plotsById = {};
  const queue = [...entries];
  const workers = Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const e = queue.shift();
      try {
        plotsById[e.id] = await loadJson(e.file);
      } catch (err) {
        console.warn('skipping plot', e.id, err);
      }
    }
  });
  await Promise.all(workers);
  return describeWorld(index, plotsById);
}

function build(world) {
  const builtIds = new Set(world.plots.filter((p) => p.meshes.length).map((p) => p.id));
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ),
    new THREE.MeshStandardMaterial({ map: groundTexture(builtIds), roughness: 1 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const padGeo = new THREE.BoxGeometry(PLOT_SIZE, 0.2, PLOT_SIZE);
  const padMat = new THREE.MeshBasicMaterial({ visible: false });
  for (const plot of world.plots) {
    const info = { id: plot.id, title: plot.title, author: plot.author };
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(plot.center.x, 0.1, plot.center.z);
    pad.userData.plot = info;
    scene.add(pad);
    pickables.push(pad);
    for (const m of plot.meshes) {
      const mesh = new THREE.Mesh(geometryFor(m.geometry), materialFor(m));
      mesh.position.set(...m.position);
      mesh.rotation.y = m.rotationY;
      mesh.userData.plot = info;
      scene.add(mesh);
      pickables.push(mesh);
    }
  }
  statusEl.textContent = `${world.built} of 120 plots built`;
}

// Hover label ---------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerInside = false;
canvas.addEventListener('pointermove', (ev) => {
  const r = canvas.getBoundingClientRect();
  pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  pointerInside = true;
  labelEl.style.left = `${ev.clientX + 14}px`;
  labelEl.style.top = `${ev.clientY + 14}px`;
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
    labelEl.hidden = true;
    return;
  }
  const { id, title, author } = hit.object.userData.plot;
  labelEl.replaceChildren();
  const strong = document.createElement('strong');
  strong.textContent = title ? `${id} · ${title}` : `${id} · open plot`;
  labelEl.append(strong);
  const line = document.createElement('span');
  line.textContent = title ? (author && author !== 'unknown' ? `by @${author}` : 'author unknown') : 'Anyone can build here.';
  labelEl.append(line);
  labelEl.hidden = false;
}

// Day and night -------------------------------------------------------------
function applySky() {
  const s = night ? SKY.night : SKY.day;
  scene.background = new THREE.Color(s.bg);
  scene.fog.color.set(s.fog);
  hemi.intensity = s.hemi;
  sun.intensity = s.sun;
  for (const mat of matCache.values()) mat.emissiveIntensity = s.emissive;
  dayBtn.textContent = night ? 'Day' : 'Night';
  dayBtn.setAttribute('aria-pressed', String(night));
}
dayBtn.addEventListener('click', () => {
  night = !night;
  applySky();
});

// Walk mode: WASD or arrow keys to move, drag to look ------------------------
let walking = false;
const keys = new Set();
let yaw = 0;
let pitch = 0;
let dragging = false;
const EYE = 1.7;
modeBtn.addEventListener('click', () => {
  walking = !walking;
  orbit.enabled = !walking;
  modeBtn.textContent = walking ? 'Orbit' : 'Walk';
  modeBtn.setAttribute('aria-pressed', String(walking));
  helpEl.textContent = walking ? 'WASD or arrow keys to walk, drag to look around.' : 'Drag to orbit, scroll to zoom, right-drag to pan. Hover a plot to see who built it.';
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
});
window.addEventListener('keydown', (e) => keys.add(e.key.toLowerCase()));
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', () => (dragging = true));
window.addEventListener('pointerup', () => (dragging = false));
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
}

// Loop ------------------------------------------------------------------------
function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.floor(w * renderer.getPixelRatio()) || canvas.height !== Math.floor(h * renderer.getPixelRatio())) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

let last = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  resize();
  if (walking) stepWalk(dt);
  else orbit.update();
  updateLabel();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

applySky();
load()
  .then(build)
  .catch((e) => {
    statusEl.textContent = 'Could not load the world.';
    console.error(e);
  });
frame();
