// Pure-Node unit tests for architectural lighting, material profiles, crease colours,
// shadow frustum fitting, contact occlusion layers and aspect-aware tower framing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeWorld, gridBounds, plotCenter } from '../src/geometry.js';
import {
  SUN_DIR, FILL_DIR, RIM_DIR, RENDER_PALETTE, cardinalLuminance, materialProfile,
  isGroundSlab, edgeColorRgb, plotBounds, computePlotFrame, shadowBoundsForPlots,
  contactLayersForPlot, materialClass, bevelRadius, BEVEL_MIN, roundedBoxData,
  bevelRidgePoint, surfaceShade, CONTACT_FADE, groupByMaterial, standingBase,
} from '../src/render-style.js';
import { faceTone, projectedFaces } from '../src/elevation.js';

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

test('bevelled boxes keep the exact declared size and wind every triangle outward', () => {
  for (const [w, h, d] of [[6, 30, 6], [25, 0.35, 25], [1.1, 2.4, 0.2], [0.5, 0.5, 0.5]]) {
    const r = bevelRadius([w, h, d]);
    const cuts = h > CONTACT_FADE * 1.5 ? [CONTACT_FADE / 2 - h / 2, CONTACT_FADE - h / 2] : [];
    const { positions, normals, indices } = roundedBoxData(w, h, d, r, cuts);
    const ext = [0, 1, 2].map((k) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = k; i < positions.length; i += 3) { lo = Math.min(lo, positions[i]); hi = Math.max(hi, positions[i]); }
      return [lo, hi];
    });
    assert.deepEqual(ext.map(([lo, hi]) => Number((hi - lo).toFixed(9))), [w, h, d], `size of ${[w, h, d]}`);
    for (let i = 0; i < normals.length; i += 3) assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-9);
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map((i) => positions.slice(i * 3, i * 3 + 3));
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const area = Math.hypot(...n);
      if (area < 1e-12) continue; // degenerate sliver on a zero-radius seam
      const centre = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      assert.ok(n[0] * centre[0] + n[1] * centre[1] + n[2] * centre[2] > 0, 'outward winding');
    }
  }
});

test('bevel radius follows the smallest side, stays small, and leaves thin parts sharp', () => {
  assert.equal(bevelRadius([1.1, 2.4, 0.2]), 0, 'window panes stay sharp');
  assert.equal(bevelRadius([BEVEL_MIN - 0.01, 5, 5]), 0);
  assert.ok(bevelRadius([0.5, 5, 5]) < bevelRadius([1, 5, 5]));
  assert.ok(bevelRadius([25, 0.4, 25]) <= 0.4 * 0.15, 'slab round stays under 15% of its thickness');
  assert.ok(bevelRadius([40, 40, 40]) <= 0.22, 'never a pillow');
  // Crease lines sit on the round's ridge, inside the declared box.
  const half = [3, 15, 3];
  const p = bevelRidgePoint([3, 15, 3], half, 0.2);
  assert.ok(p.every((v, k) => Math.abs(v) <= half[k] && Math.abs(v) > half[k] - 0.2));
  assert.deepEqual(bevelRidgePoint([3, 15, 3], half, 0), [3, 15, 3]);
  // A plain (unbevelled) box is the 12-triangle box.
  assert.equal(roundedBoxData(1, 2, 0.2, 0).indices.length / 3, 12);
});

test('materials are classed from declared roughness, light, shape and colour without changing the colour', () => {
  assert.equal(materialClass({ color: '#2f4756', roughness: 0.3, geometry: { type: 'box' } }), 'glass');
  assert.equal(materialClass({ color: '#efe9dc', emissive: '#ffd89a', roughness: 0.85, geometry: { type: 'box' } }), 'lamp');
  assert.equal(materialClass({ color: '#b08d57', roughness: 0.48, geometry: { type: 'sphere' } }), 'metal');
  assert.equal(materialClass({ color: '#c4683f', roughness: 0.9, geometry: { type: 'box' } }), 'brick');
  assert.equal(materialClass({ color: '#cfc5b0', roughness: 1, geometry: { type: 'box' } }), 'stone');
  assert.equal(materialClass({ color: '#4f7f3a', roughness: 0.9, geometry: { type: 'sphere' } }), 'foliage');
  assert.equal(materialClass({ color: '#4f7f3a', roughness: 0.9, geometry: { type: 'box' } }), 'stone', 'a green wall is not a tree');
  assert.equal(materialClass({ color: '#3a4552', roughness: 0.8, geometry: { type: 'cone' } }), 'roof');
  const brick = materialProfile({ color: '#c4683f', roughness: 0.9, geometry: { type: 'box' } });
  const metal = materialProfile({ color: '#22252a', roughness: 0.5, geometry: { type: 'cylinder' } });
  const glass = materialProfile({ color: '#2f4756', roughness: 0.3, geometry: { type: 'box' } });
  assert.ok(glass.roughness < metal.roughness && metal.roughness < brick.roughness);
  assert.ok(metal.metalness > 0.4 && brick.metalness === 0);
  for (const prof of [brick, metal, glass]) assert.ok(!('color' in prof), 'profiles never carry a colour');
});

test('baked shading darkens wall feet, lifts roofs over facades and stays a gentle multiplier', () => {
  assert.ok(surfaceShade(0, 0, 0) < surfaceShade(0, CONTACT_FADE, CONTACT_FADE) - 0.2, 'contact at the foot');
  assert.equal(surfaceShade(0, CONTACT_FADE, 20), surfaceShade(0, CONTACT_FADE * 3, 20), 'contact fades out');
  assert.ok(surfaceShade(1, 10, 30) > surfaceShade(0, 10, 30), 'roofs read lighter than walls');
  assert.ok(surfaceShade(-1, 10, 30) < surfaceShade(0, 10, 30), 'eaves undersides darker');
  for (const ny of [-1, 0, 1]) for (const h of [0, 1, 5, 60]) {
    const v = surfaceShade(ny, h, h);
    assert.ok(v >= 0.55 && v <= 1.1, `shade ${v}`);
  }
  // The tower on p001's plinth darkens where it meets the plinth, not at the street.
  const [p001] = loadPlots(['p001']);
  const slab = p001.meshes.find(isGroundSlab);
  const shaft = p001.meshes.reduce((a, m) => (m.bounds.max[1] > a.bounds.max[1] ? m : a));
  assert.ok(standingBase(slab, p001.meshes) === 0);
  assert.ok(standingBase(shaft, p001.meshes) >= 0 && standingBase(shaft, p001.meshes) <= shaft.bounds.min[1]);
});

test('merged drawing keeps every primitive: each lands in exactly one group, counts by shape unchanged', () => {
  for (const plot of loadPlots(['p001', 'p004', 'p018'])) {
    const groups = groupByMaterial(plot.meshes, (m) => JSON.stringify(materialProfile(m)) + m.color + m.emissive + (isGroundSlab(m) ? 's' : 'c'));
    const members = [...groups.values()].flat();
    assert.equal(members.length, plot.meshes.length);
    assert.equal(new Set(members).size, plot.meshes.length);
    const count = (list) => list.reduce((c, m) => ({ ...c, [m.geometry.type]: (c[m.geometry.type] ?? 0) + 1 }), {});
    assert.deepEqual(count(members), count(plot.meshes));
    assert.ok(groups.size < plot.meshes.length / 2, `${plot.id}: ${groups.size} draw groups for ${plot.meshes.length} primitives`);
  }
});

test('rim light comes from high behind and keeps shaded walls darker than roofs', () => {
  assert.ok(RIM_DIR[1] > 0.6, 'rim is high');
  assert.ok(RIM_DIR[0] * SUN_DIR[0] < 0, 'rim opposes the key sun');
  assert.ok(RENDER_PALETTE.day.rimI < RENDER_PALETTE.day.sunI * 0.2, 'rim is an accent, not a second sun');
  const day = cardinalLuminance('day');
  assert.ok(day.north > day.bottom, 'north walls lifted off the undersides');
});

test('index plates are shaded by the same grazing sun: sunlit east, lighter roofs, shaded south', () => {
  const east = faceTone([1, 0, 0]);
  const top = faceTone([0, 1, 0]);
  const south = faceTone([0, 0, 1]);
  const under = faceTone([0, -1, 0]);
  assert.ok(east < top && top < south && south < under, `${east} ${top} ${south} ${under}`);
  const faces = projectedFaces({ center: { x: 0, z: 0 }, meshes: [{ geometry: { type: 'box', args: [4, 4, 4] }, position: [0, 2, 0], rotationY: Math.PI / 2, color: '#c06040' }] });
  assert.equal(faces.length, 6);
  // A quarter turn moves the sunlit face, so shading follows the turned geometry.
  const unturned = projectedFaces({ center: { x: 0, z: 0 }, meshes: [{ geometry: { type: 'box', args: [4, 4, 4] }, position: [0, 2, 0], rotationY: 0, color: '#c06040' }] });
  assert.notDeepEqual(faces.map((f) => f.tone), unturned.map((f) => f.tone));
});

test('the viewer merges per material, caps pixel ratio at 2 and keeps a modest shadow map', () => {
  const main = readFileSync(join(ROOT, 'src', 'main.js'), 'utf8');
  assert.match(main, /setPixelRatio\(Math\.min\(window\.devicePixelRatio, 2\)\)/);
  const [, size] = /shadow\.mapSize\.set\((\d+)/.exec(main);
  assert.ok(Number(size) <= 2048);
  assert.match(main, /groupByMaterial\(plot\.meshes/);
  assert.ok(!/new THREE\.Mesh\(geometryFor\(/.test(main), 'no per-primitive meshes');
  assert.match(main, /prefers-reduced-motion/);
});
