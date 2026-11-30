// Smoke test for the viewer without a browser: the registry builder and the
// pure plot-to-mesh code, with the example plots, zero plots and 120 plots.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeWorld, registryEntries, plotCenter, plotId, prismPositions, ghostFor, lanternFor, boxEdges, GHOST, PLOT_SIZE, PLOT_COUNT, gridBounds } from '../src/geometry.js';
import { buildPlotsIndex, handleFrom } from '../tools/registry/build-plots-index.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const exampleFiles = readdirSync(join(ROOT, 'plots')).filter((f) => /^p[0-9]{3}\.json$/.test(f));
const examples = exampleFiles.map((file) => ({ file, text: readFileSync(join(ROOT, 'plots', file), 'utf8') }));

function insidePlot(mesh, id) {
  const c = plotCenter(id);
  const h = PLOT_SIZE / 2 + 1e-9;
  const { min, max } = mesh.bounds;
  return min[0] >= c.x - h && max[0] <= c.x + h && min[2] >= c.z - h && max[2] <= c.z + h && min[1] >= 0 && max[1] <= 100;
}

test('the registry builder lists the example plots with authors', () => {
  const { index, skipped } = buildPlotsIndex(examples.map((e) => ({ ...e, email: '1234+Example-User@users.noreply.github.com', name: 'Example User' })));
  assert.deepEqual(skipped, []);
  assert.deepEqual(index.plots.map((p) => p.id), ['p001', 'p002', 'p003']);
  assert.ok(index.plots.every((p) => p.author === 'example-user'));
});

test('plots/index.json is built at deploy time, never committed; the viewer accepts what the builder writes', () => {
  assert.match(readFileSync(join(ROOT, '.gitignore'), 'utf8'), /^plots\/index\.json$/m);
  const { index } = buildPlotsIndex(examples);
  assert.deepEqual(registryEntries(JSON.parse(JSON.stringify(index))).map((e) => e.id), exampleFiles.map((f) => f.slice(0, 4)));
});

test('the registry builder skips a file that fails the plot check', () => {
  const bad = { file: 'p009.json', text: '{"id":"p009","title":"x","primitives":[{"shape":"box","size":[99,1,1],"position":[0,0,0],"color":"#000000"}]}' };
  const { index, skipped } = buildPlotsIndex([...examples, bad]);
  assert.equal(index.plots.length, 3);
  assert.equal(skipped[0].file, 'p009.json');
});

test('handles come from noreply e-mails or handle-like names only', () => {
  assert.equal(handleFrom({ email: '99+octo-cat@users.noreply.github.com', name: 'Octo Cat' }), 'octo-cat');
  assert.equal(handleFrom({ email: 'someone@example.com', name: 'octocat' }), 'octocat');
  assert.equal(handleFrom({ email: 'someone@example.com', name: 'Octo <script>' }), null);
});

test('the example world builds the expected meshes inside their plots', () => {
  const { index } = buildPlotsIndex(examples);
  const byId = Object.fromEntries(examples.map((e) => [e.file.slice(0, 4), JSON.parse(e.text)]));
  const world = describeWorld(index, byId);
  assert.equal(world.plots.length, PLOT_COUNT);
  assert.equal(world.built, 3);
  const expected = examples.reduce((s, e) => s + JSON.parse(e.text).primitives.length, 0);
  assert.equal(world.meshCount, expected);
  for (const plot of world.plots.filter((p) => p.meshes.length)) {
    for (const mesh of plot.meshes) assert.ok(insidePlot(mesh, plot.id), `${plot.id} mesh outside its plot`);
  }
  assert.deepEqual(world.plots.filter((p) => p.meshes.length).map((p) => [p.id, p.title, p.meshes.length]), [
    ['p001', 'Lantern tower', 31],
    ['p002', 'Stepped tower', 33],
    ['p003', 'Round tower with a roof garden', 30],
  ]);
  const p002 = world.plots.find((p) => p.id === 'p002');
  assert.ok(Math.abs(Math.max(...p002.meshes.map((m) => m.bounds.max[1])) - 74) < 1e-9);
});

test('ghost towers: deterministic, in range, inside their plot, not all the same', () => {
  const ghosts = [];
  for (let n = 1; n <= PLOT_COUNT; n++) {
    const id = plotId(n);
    const g = ghostFor(id);
    assert.deepEqual(ghostFor(id), g, `${id} is stable across calls`);
    assert.ok(g.height >= GHOST.minHeight && g.height <= GHOST.maxHeight, `${id} height ${g.height}`);
    assert.ok(g.width >= GHOST.minWidth && g.width <= GHOST.maxWidth, `${id} width ${g.width}`);
    assert.ok(GHOST.minHeight === 26 && GHOST.maxHeight === 86 && GHOST.minWidth === 12 && GHOST.maxWidth === 20);
    const c = plotCenter(id);
    assert.ok(Math.abs(g.center.x - c.x) + g.width / 2 <= PLOT_SIZE / 2 && Math.abs(g.center.z - c.z) + g.width / 2 <= PLOT_SIZE / 2, `${id} inside its plot`);
    ghosts.push(g);
  }
  assert.ok(new Set(ghosts.map((g) => g.height)).size > 10, 'heights vary');
  assert.ok(new Set(ghosts.map((g) => g.width)).size > 3, 'widths vary');
  assert.equal(ghostFor('p121'), null);
  assert.equal(ghostFor('../p001'), null);
  const edges = boxEdges(0, 0, 10, 30);
  assert.equal(edges.length, 12 * 2 * 3);
  for (let i = 0; i < edges.length; i += 3) assert.ok(Math.abs(edges[i]) === 5 && (edges[i + 1] === 0 || edges[i + 1] === 30) && Math.abs(edges[i + 2]) === 5);
});

test('the lantern of each example plot is its highest lit part', () => {
  const { index } = buildPlotsIndex(examples);
  const byId = Object.fromEntries(examples.map((e) => [e.file.slice(0, 4), JSON.parse(e.text)]));
  const world = describeWorld(index, byId);
  const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
  const lantern = (id) => world.plots.find((p) => p.id === id).lantern;
  const c1 = plotCenter('p001');
  const c2 = plotCenter('p002');
  const c3 = plotCenter('p003');
  // p001: four amber belfry faces share the highest top, so the lantern is between them
  assert.ok(near(lantern('p001').position, [c1.x, 38.5, c1.z]), JSON.stringify(lantern('p001')));
  assert.equal(lantern('p001').color, '#ffb84d');
  // p002: the light on the spire
  assert.ok(near(lantern('p002').position, [c2.x, 74, c2.z]), JSON.stringify(lantern('p002')));
  assert.equal(lantern('p002').color, '#ffb84d');
  // p003: the pale beacon on the mast of the round tower
  assert.ok(near(lantern('p003').position, [c3.x - 4.5, 36.5, c3.z - 4]), JSON.stringify(lantern('p003')));
  assert.equal(lantern('p003').color, '#fff1c9');
  for (const p of world.plots.filter((q) => !q.meshes.length)) assert.equal(p.lantern, null);
});

test('a plot with no lit part has no lantern', () => {
  const plain = { id: 'p007', title: 'Dark', primitives: [{ shape: 'box', size: [4, 30, 4], position: [0, 0, 0], color: '#d8cdb8' }, { shape: 'box', size: [1, 1, 1], position: [0, 30, 0], color: '#d8cdb8', emissive: '#000000' }] };
  const world = describeWorld({ plots: [{ id: 'p007', file: 'plots/p007.json' }] }, { p007: plain });
  assert.equal(world.built, 1);
  assert.equal(world.plots[6].lantern, null);
  assert.equal(lanternFor([]), null);
  assert.equal(lanternFor(null), null);
});

test('zero plots renders an empty grid', () => {
  const world = describeWorld({ version: 1, plots: [] }, {});
  assert.equal(world.plots.length, 120);
  assert.equal(world.built, 0);
  assert.equal(world.meshCount, 0);
  assert.equal(describeWorld(null, {}).meshCount, 0);
});

test('120 full plots: 7680 meshes, each inside its own plot, plots never overlap', () => {
  const plots = [];
  const byId = {};
  for (let n = 1; n <= 120; n++) {
    const id = plotId(n);
    const primitives = Array.from({ length: 64 }, (_, k) => ({ shape: ['box', 'cylinder', 'cone', 'sphere', 'prism'][k % 5], size: [[2, 50, 2], [1, 1, 30], [1, 20], [1], [3, 2, 3]][k % 5], position: [-14 + (k % 8) * 4, 0, -14 + Math.floor(k / 8) * 4], color: '#808080' }));
    primitives.forEach((p) => {
      if (p.shape !== 'box') {
        p.position[0] = Math.max(-13.5, Math.min(13.5, p.position[0]));
        p.position[2] = Math.max(-13.5, Math.min(13.5, p.position[2]));
      }
    });
    byId[id] = { id, title: `Plot ${n}`, primitives };
    plots.push({ id, title: `Plot ${n}`, author: 'someone', file: `plots/${id}.json`, primitives: 64 });
  }
  const world = describeWorld({ version: 1, plots }, byId);
  assert.equal(world.built, 120);
  assert.equal(world.meshCount, 120 * 64);
  const b = gridBounds();
  for (const plot of world.plots) {
    for (const mesh of plot.meshes) {
      assert.ok(insidePlot(mesh, plot.id), `${plot.id}`);
      assert.ok(mesh.bounds.min[0] >= b.minX && mesh.bounds.max[0] <= b.maxX && mesh.bounds.min[2] >= b.minZ && mesh.bounds.max[2] <= b.maxZ);
    }
  }
  const centers = world.plots.map((p) => p.center);
  for (let i = 0; i < centers.length; i++) {
    for (let j = i + 1; j < centers.length; j++) {
      const gap = Math.max(Math.abs(centers[i].x - centers[j].x), Math.abs(centers[i].z - centers[j].z));
      assert.ok(gap >= PLOT_SIZE + 10, 'a street separates every pair of plots');
    }
  }
});

test('hostile registry entries are dropped by the viewer', () => {
  const entries = registryEntries({
    plots: [
      { id: 'p001', file: '../../etc/passwd', title: 'x' },
      { id: 'p002', file: 'https://evil.example/p002.json' },
      { id: 'p003', file: 'plots/p004.json' },
      { id: 'p999', file: 'plots/p999.json' },
      { id: 'p005', file: 'plots/p005.json', title: 'ok', author: '<img src=x onerror=alert(1)>' },
      { id: 'p005', file: 'plots/p005.json', title: 'duplicate' },
    ],
  });
  assert.deepEqual(entries, [{ id: 'p005', file: 'plots/p005.json', title: 'ok', author: null }]);
});

test('malformed primitives are skipped, not rendered', () => {
  const world = describeWorld({ plots: [{ id: 'p001', file: 'plots/p001.json' }] }, { p001: { id: 'p001', primitives: [{ shape: 'box', size: [1, 1, 1], position: [0, 0, 0], color: '#000000' }, { shape: 'box', size: [1, 'x', 1], position: [0, 0, 0], color: '#000000' }, { shape: 'teapot' }] } });
  assert.equal(world.meshCount, 1);
});

test('prism geometry is 8 triangles inside its box', () => {
  const pos = prismPositions(4, 2, 6);
  assert.equal(pos.length, 8 * 3 * 3);
  for (let i = 0; i < pos.length; i += 3) {
    assert.ok(Math.abs(pos[i]) <= 2 && Math.abs(pos[i + 1]) <= 1 && Math.abs(pos[i + 2]) <= 3);
  }
});

test('index.html: no build step, relative paths only, CSP hash matches the import map', async () => {
  const { createHash } = await import('node:crypto');
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1];
  const hash = createHash('sha256').update(map, 'utf8').digest('base64');
  assert.ok(html.includes(`'sha256-${hash}'`), 'update the CSP hash in index.html after editing the import map');
  assert.ok(!/(?:src|href)="\//.test(html), 'no absolute paths');
  assert.ok(!/(?:src|href)="https?:/.test(html), 'no third-party resources');
  for (const target of Object.values(JSON.parse(map).imports)) {
    assert.ok(target.startsWith('./'), target);
  }
  for (const f of ['vendor/three/three.module.js', 'vendor/three/three.core.js', 'vendor/three/addons/controls/OrbitControls.js', 'src/main.js', 'src/style.css']) {
    assert.ok(readFileSync(join(ROOT, f)).length > 0, f);
  }
  const main = readFileSync(join(ROOT, 'src', 'main.js'), 'utf8');
  assert.ok(!/https?:\/\//.test(main), 'the viewer fetches nothing from other sites');
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML/.test(main), 'plot text is never inserted as HTML');
});
