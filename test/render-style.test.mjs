// Pure-Node unit tests for architectural lighting, material profiles, crease colours,
// shadow frustum fitting, contact occlusion layers and aspect-aware tower framing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeWorld, gridBounds, plotCenter } from '../src/geometry.js';
import {
  SUN_DIR, FILL_DIR, RENDER_PALETTE, cardinalLuminance, materialProfile,
  isGroundSlab, edgeColorRgb, plotBounds, computePlotFrame, shadowBoundsForPlots,
  contactLayersForPlot,
} from '../src/render-style.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED_IDS = ['p001', 'p002', 'p003'];

function loadPlots(ids) {
  const byId = {};
  const plots = [];
  for (const id of ids) {
    const data = JSON.parse(readFileSync(join(ROOT, 'plots', `${id}.json`), 'utf8'));
    byId[id] = data;
    plots.push({ id, file: `plots/${id}.json`, title: data.title, author: null });
  }
  return describeWorld({ plots }, byId).plots.filter((p) => p.meshes.length);
}

function projectToNdc(point, frame, aspect, fovDeg = 40) {
  const f = [
    frame.target[0] - frame.position[0],
    frame.target[1] - frame.position[1],
    frame.target[2] - frame.position[2],
  ];
  const fl = Math.hypot(...f);
  f[0] /= fl; f[1] /= fl; f[2] /= fl;
  const rx = -f[2], rz = f[0];
  const rl = Math.hypot(rx, rz);
  const r = [rx / rl, 0, rz / rl];
  const u = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  const dx = point[0] - frame.position[0];
  const dy = point[1] - frame.position[1];
  const dz = point[2] - frame.position[2];
  const zCam = dx * f[0] + dy * f[1] + dz * f[2];
  const xCam = dx * r[0] + dy * r[1] + dz * r[2];
  const yCam = dx * u[0] + dy * u[1] + dz * u[2];
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * aspect;
  return { x: xCam / (zCam * tanH), y: yCam / (zCam * tanV), z: zCam };
}

test('grazing day lighting separates roof, sunlit wall, shaded walls and overhangs in both city and elevation views', () => {
  const day = cardinalLuminance('day');
  // City overview sees east (+X), north (-Z) and top (+Y): all three must be clearly distinct.
  assert.ok(day.east > day.top * 1.4, `east ${day.east} vs top ${day.top}`);
  assert.ok(day.top > day.north * 2.5, `top ${day.top} vs north ${day.north}`);
  // Tower elevation sees east (+X), south (+Z) and top (+Y): all three must be clearly distinct.
  assert.ok(day.east > day.south * 3.0, `east ${day.east} vs south ${day.south}`);
  assert.ok(day.top > day.south * 1.8, `top ${day.top} vs south ${day.south}`);
  // Overhang undersides remain deepest for eaves and cornice relief.
  assert.ok(day.bottom < day.north, `bottom ${day.bottom} vs north ${day.north}`);
  // Grazing key sun sits below 30 deg elevation and fill opposes key sun horizontally.
  assert.ok(SUN_DIR[1] > 0.30 && SUN_DIR[1] < 0.50);
  assert.ok(SUN_DIR[0] * FILL_DIR[0] < 0);
  // Night stays genuinely dark compared to day.
  const night = cardinalLuminance('night');
  assert.ok(night.east < day.east * 0.35);
  assert.ok(night.top < day.top * 0.45);
});

test('material profiles separate glazing/water, metal finials, pitched roofs and matte masonry without altering geometry', () => {
  const glass = materialProfile({ roughness: 0.27, geometry: { type: 'box' } });
  const brass = materialProfile({ roughness: 0.48, emissive: null, geometry: { type: 'sphere' } });
  const roof = materialProfile({ roughness: 0.85, geometry: { type: 'cone' } });
  const prism = materialProfile({ roughness: 0.85, geometry: { type: 'prism' } });
  const wall = materialProfile({ roughness: 0.9, geometry: { type: 'box' } });

  assert.ok(glass.envMapIntensity > roof.envMapIntensity && roof.envMapIntensity > wall.envMapIntensity);
  assert.ok(brass.metalness > glass.metalness && wall.metalness === 0);
  assert.equal(prism.flatShading, true);
  assert.equal(wall.flatShading, false);
});

test('ground-slab detection excludes flush plinths from self-shadowing while keeping walls and stairs casting shadows', () => {
  const [p001] = loadPlots(['p001']);
  const slabs = p001.meshes.filter(isGroundSlab);
  const nonSlabs = p001.meshes.filter((m) => !isGroundSlab(m));
  assert.ok(slabs.length >= 1, 'base slab detected');
  assert.ok(nonSlabs.length >= 25, 'tower shaft, belfry, windows, roof and trees still cast shadows');
  for (const s of slabs) assert.ok(s.bounds.max[1] <= 0.55);
});

test('architectural crease colours darken stone roofs/walls and lift very dark slate rims for silhouette separation', () => {
  const stoneRoof = edgeColorRgb('#d8cdb8', true);
  const stoneWall = edgeColorRgb('#d8cdb8', false);
  // Roof/upper edges carry stronger dark contrast than lower vertical seams on pale stone.
  assert.ok(stoneRoof[0] < stoneWall[0] && stoneWall[0] < 0.7);
  // Very dark slate roof gets a subtle lighter cool rim so dark silhouettes do not vanish in shadow.
  const darkRoof = edgeColorRgb('#1e222a', true);
  assert.ok(darkRoof[2] > 0.30);
});

test('computePlotFrame keeps every corner of seed towers and wide/tall footprints inside 375px and 1440px viewports', () => {
  const seedPlots = loadPlots(SEED_IDS);
  // Synthetic wide terraced showcase (like a canal lock) and tall spire, independent of contributed files.
  const widePlot = {
    id: 'p099',
    center: plotCenter('p099'),
    meshes: [
      { bounds: { min: [plotCenter('p099').x - 14, 0, plotCenter('p099').z - 14], max: [plotCenter('p099').x + 14, 0.35, plotCenter('p099').z + 14] } },
      { bounds: { min: [plotCenter('p099').x + 5, 0.35, plotCenter('p099').z - 9], max: [plotCenter('p099').x + 12, 34, plotCenter('p099').z - 1] } },
    ],
  };
  const openSlot = { id: 'p040', center: plotCenter('p040'), meshes: [] };

  for (const plot of [...seedPlots, widePlot, openSlot]) {
    const b = plotBounds(plot);
    for (const aspect of [336 / 244, 873 / 471, 0.85]) {
      const frame = computePlotFrame(plot, aspect, 40);
      assert.ok(frame.distance >= 62);
      for (const x of [b.minX, b.maxX]) {
        for (const y of [b.minY, b.maxY]) {
          for (const z of [b.minZ, b.maxZ]) {
            const ndc = projectToNdc([x, y, z], frame, aspect, 40);
            assert.ok(ndc.z > 1, `${plot.id} corner behind camera`);
            assert.ok(Math.abs(ndc.x) <= 0.86, `${plot.id} clipped horizontally at aspect ${aspect}: ndc.x=${ndc.x}`);
            assert.ok(Math.abs(ndc.y) <= 0.86, `${plot.id} clipped vertically at aspect ${aspect}: ndc.y=${ndc.y}`);
          }
        }
      }
    }
  }
});

test('shadow bounds tighten around built plots and fall back to the full grid when empty', () => {
  const full = gridBounds();
  const empty = shadowBoundsForPlots([], full);
  assert.equal(empty.minX, full.minX);
  assert.equal(empty.maxZ, full.maxZ);

  const built = loadPlots(SEED_IDS);
  const tight = shadowBoundsForPlots(built, full);
  assert.ok((tight.maxZ - tight.minZ) < (full.maxZ - full.minZ) * 0.4, 'shadow frustum tightens dramatically in Z');
  assert.ok(tight.maxY >= 74 && tight.maxY <= 100);
});

test('contact AO layers ground both the street pad and the top of wide plinth slabs', () => {
  const [p001] = loadPlots(['p001']);
  const layers = contactLayersForPlot(p001);
  assert.equal(layers.length, 2, 'street-level contact + plinth-top contact');
  assert.ok(layers[0].y > 0 && layers[0].y < 0.1);
  assert.ok(layers[1].y > 0.2 && layers[1].y < 1.0);
  assert.ok(layers[0].footprints.length > 0 && layers[1].footprints.length > 0);
  assert.deepEqual(contactLayersForPlot({ center: { x: 0, z: 0 }, meshes: [] }), []);
});

test('render-style.js stays offline, static and free of DOM HTML injection', () => {
  const src = readFileSync(join(ROOT, 'src', 'render-style.js'), 'utf8');
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(src));
  assert.ok(RENDER_PALETTE.day.exposure > 0.9 && RENDER_PALETTE.day.exposure < 1.3);
});
