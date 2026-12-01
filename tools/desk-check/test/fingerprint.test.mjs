// Copies of another plot are rejected. The shape fingerprint counts geometry
// only (shape, size, position, rotation), so recolouring, renaming or
// reordering a copied tower does not make it new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, realpathSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, cpSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shapeFingerprint, loadFingerprints } from '../lib/fingerprint.mjs';
import { checkPlot } from '../plot.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const starter = JSON.parse(readFileSync(join(ROOT,'test/fixtures/quality/p021.json'),'utf8'));
const limits = { parts:28, forms:10, levels:5, sites:3, distance:12 };
function installSpecs(root, ids) {
  const items = join(root,'desk/items');
  mkdirSync(items,{recursive:true});
  writeFileSync(join(root,'desk/legacy.json'),'{}');
  for (const id of ids) writeFileSync(join(items,id+'.json'),JSON.stringify({item_id:id,spec:{quality:limits}}));
  return items;
}
const PLOT_CLI = join(ROOT, 'tools', 'desk-check', 'plot.mjs');
const clone = (v) => JSON.parse(JSON.stringify(v));
const fp = shapeFingerprint;

const tower = () => ({
  id: 'p050',
  title: 'Test tower',
  author_note: 'A note.',
  primitives: [
    { shape: 'box', size: [10, 30, 6], position: [0, 0, 0], color: '#aa8844', roughness: 0.9 },
    { shape: 'box', size: [2, 2, 2], position: [0, 30, 0], color: '#ffd89a', emissive: '#ffb84d' },
    { shape: 'cylinder', size: [1, 1.5, 4], position: [-8, 0, 8], color: '#6b4a2f' },
    { shape: 'cone', size: [3, 5], position: [0, 32, 0], color: '#4a4f57' },
    { shape: 'prism', size: [4, 2, 6], position: [8, 0, -8], color: '#a5523a', rotation_y: 30 },
  ],
});

function mergedPlots() {
  return ['p001', 'p002', 'p003'].map((id, i) => {
    const plot = { ...tower(), id };
    plot.primitives[0].size[0] = 12 + i * 2;
    return plot;
  });
}

function writePlots(dir, plots) {
  for (const plot of plots) writeFileSync(join(dir, `${plot.id}.json`), JSON.stringify(plot));
}

function plotFixtures(t) {
  const dir = mkdtempSync(join(tmpdir(), 'desk-existing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const plots = mergedPlots();
  writePlots(dir, plots);
  return { dir, plots };
}

// A copy dressed up: other id, title and note; every colour, emissive and
// roughness changed; primitives reversed.
function disguise(plot, id = 'p050') {
  const c = clone(plot);
  c.id = id;
  c.title = 'My very own tower';
  c.author_note = 'Built from scratch, honestly.';
  c.primitives = c.primitives.reverse().map((p, n) => {
    const q = { ...p, color: n % 2 ? '#123456' : '#abcdef', roughness: 0.5 };
    if (p.emissive !== undefined) q.emissive = '#00ff00';
    return q;
  });
  return c;
}

test('the fingerprint is a SHA-256 hex digest and is stable', () => {
  assert.match(fp(tower()), /^[0-9a-f]{64}$/);
  assert.equal(fp(tower()), fp(tower()));
});

test('the fingerprint ignores primitive order', () => {
  const a = tower();
  const b = tower();
  b.primitives.reverse();
  assert.equal(fp(a), fp(b));
  const c = tower();
  c.primitives.push(c.primitives.shift());
  assert.equal(fp(a), fp(c));
});

test('the fingerprint ignores id, title, author note and missing note', () => {
  const a = tower();
  const b = { ...tower(), id: 'p099', title: 'Another name', author_note: 'Different words.' };
  const c = tower();
  delete c.author_note;
  assert.equal(fp(a), fp(b));
  assert.equal(fp(a), fp(c));
});

test('the fingerprint ignores colour, emissive and roughness', () => {
  const a = tower();
  const b = tower();
  for (const p of b.primitives) {
    p.color = '#010203';
    p.emissive = '#fefefe';
    p.roughness = 0.1;
  }
  const c = tower();
  for (const p of c.primitives) {
    delete p.emissive;
    delete p.roughness;
  }
  assert.equal(fp(a), fp(b));
  assert.equal(fp(a), fp(c));
  assert.equal(fp(a), fp(disguise(a)));
});

test('the fingerprint ignores numeric noise below two decimal places', () => {
  const a = tower();
  const b = tower();
  b.primitives[0].size = [10.001, 29.9996, 6.004];
  b.primitives[1].position = [0.0001, 30.002, -0.003];
  b.primitives[4].rotation_y = 30.004;
  assert.equal(fp(a), fp(b));
  const c = tower();
  c.primitives[0].position = [-0.001, 0, 0.0049]; // rounds to -0, which counts as 0
  assert.equal(fp(a), fp(c));
});

test('the fingerprint treats rotations that give the same shape as the same', () => {
  const a = tower();
  // a missing rotation_y is 0; a full turn is no turn
  const b = tower();
  b.primitives[0].rotation_y = 0;
  b.primitives[4].rotation_y = 390;
  assert.equal(fp(a), fp(b));
  const c = tower();
  c.primitives[4].rotation_y = -330;
  assert.equal(fp(a), fp(c));
  // a prism and a box look the same turned half way round
  const d = tower();
  d.primitives[4].rotation_y = 210;
  d.primitives[0].rotation_y = 180;
  assert.equal(fp(a), fp(d));
  // a box turned a quarter is the box with width and depth swapped
  const e = tower();
  e.primitives[0].size = [6, 30, 10];
  e.primitives[0].rotation_y = 90;
  assert.equal(fp(a), fp(e));
  const e2 = tower();
  e2.primitives[0].size = [6, 30, 10];
  e2.primitives[0].rotation_y = -90;
  assert.equal(fp(a), fp(e2));
  // round shapes look the same at any turn
  const f = tower();
  f.primitives[2].rotation_y = 37;
  f.primitives[3].rotation_y = -120;
  assert.equal(fp(a), fp(f));
});

test('the fingerprint ignores a primitive repeated in the same place', () => {
  const a = tower();
  const b = tower();
  b.primitives.push({ ...b.primitives[0], color: '#ffffff' });
  assert.equal(fp(a), fp(b));
});

test('the fingerprint changes when a dimension, position, rotation or kind changes', () => {
  const base = fp(tower());
  const changes = [
    ['a size value', (p) => (p.primitives[0].size[1] = 31)],
    ['a size value by one centimetre', (p) => (p.primitives[0].size[0] = 10.01)],
    ['a radius', (p) => (p.primitives[2].size[0] = 1.2)],
    ['an x position', (p) => (p.primitives[2].position[0] = -7)],
    ['a y position', (p) => (p.primitives[3].position[1] = 32.5)],
    ['a z position', (p) => (p.primitives[1].position[2] = 0.5)],
    ['a box rotation', (p) => (p.primitives[0].rotation_y = 30)],
    ['a prism rotation', (p) => (p.primitives[4].rotation_y = 120)],
    ['a prism turned a quarter', (p) => (p.primitives[4].rotation_y = 90)],
    ['a shape kind (box to prism)', (p) => (p.primitives[0].shape = 'prism')],
    ['a shape kind (cone to cylinder)', (p) => ((p.primitives[3].shape = 'cylinder'), (p.primitives[3].size = [3, 3, 5]))],
    ['one more primitive', (p) => p.primitives.push({ shape: 'sphere', size: [1], position: [5, 0, 5], color: '#000000' })],
    ['one primitive fewer', (p) => p.primitives.pop()],
    ['a box width and depth swapped without turning it', (p) => (p.primitives[0].size = [6, 30, 10])],
  ];
  const seen = new Set([base]);
  for (const [name, mutate] of changes) {
    const p = tower();
    mutate(p);
    assert.notEqual(fp(p), base, name);
    seen.add(fp(p));
  }
  assert.ok(seen.size >= changes.length, 'the changes give different fingerprints');
});

test('the fingerprint throws on a plot that is not a list of shapes', () => {
  for (const bad of [null, {}, { primitives: 'x' }, { primitives: [{ shape: 'blob', size: [1], position: [0, 0, 0] }] }, { primitives: [{ shape: 'box', size: [1, 1], position: [0, 0, 0] }] }, { primitives: [{ shape: 'box', size: [1, 1, 1], position: [0, 0] }] }, { primitives: [{ shape: 'box', size: [1, '1', 1], position: [0, 0, 0] }] }, { primitives: [{ shape: 'box', size: [1, 1, 1], position: [0, 0, 0], rotation_y: 'x' }] }]) {
    assert.throws(() => fp(bad), JSON.stringify(bad));
  }
});

test('distinct plot fixtures retain distinct fingerprints and pass the original format', (t) => {
  const { dir, plots } = plotFixtures(t);
  const plotFiles = plots.map(plot=>plot.id+'.json');
  const seen = new Map();
  for (const f of plotFiles) {
    const text = readFileSync(join(dir, f), 'utf8');
    const h = fp(JSON.parse(text));
    assert.ok(!seen.has(h), `${f} has the same shapes as ${seen.get(h)}`);
    seen.set(h, f);
    const existing = loadFingerprints(dir, { skipName: f });
    assert.equal(existing.length, plotFiles.length - 1, 'every other plot was read');
    const r = checkPlot(text, { expectedId: f.slice(0, 4), existing });
    assert.equal(r.ok, true, `${f}: ${r.errors.join('; ')}`);
  }
});

test('an exact copy under another slot is rejected, naming the plot it copies', (t) => {
  const { dir, plots } = plotFixtures(t);
  const existing = loadFingerprints(dir, { skipName: 'p099.json' });
  for (const plot of plots) {
    const copy = { ...plot, id: 'p099' };
    const r = checkPlot(JSON.stringify(copy), { expectedId: 'p099', existing });
    assert.equal(r.ok, false, plot.id);
    assert.deepEqual(r.errors, [`this plot has the same shapes as plots/${plot.id}.json; build your own tower`]);
  }
});

test('a recoloured, renamed and reordered copy is rejected', (t) => {
  const { dir, plots: [first] } = plotFixtures(t);
  const copy = disguise(first, 'p099');
  const r = checkPlot(JSON.stringify(copy), { expectedId: 'p099', existing: loadFingerprints(dir, { skipName: 'p099.json' }) });
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, ['this plot has the same shapes as plots/p001.json; build your own tower']);
});

test('a genuinely different plot passes; a plot is not compared with its own slot', (t) => {
  const { dir, plots: [first] } = plotFixtures(t);
  const r = checkPlot(JSON.stringify(tower()), { expectedId: 'p050', existing: loadFingerprints(dir, { skipName: 'p050.json' }) });
  assert.equal(r.ok, true, r.errors.join('; '));
  // p001 checked as itself (same slot path) is not a copy of itself
  const self = checkPlot(JSON.stringify(first), { expectedId: 'p001', existing: loadFingerprints(dir, { skipName: 'p001.json' }) });
  assert.equal(self.ok, true, self.errors.join('; '));
});

test('existing files that cannot be read as plots are skipped, not a crash', () => {
  const dir = mkdtempSync(join(tmpdir(), 'desk-existing-'));
  try {
    writeFileSync(join(dir, 'p002.json'), '{"id": "p002", "primitives": [');
    writeFileSync(join(dir, 'p003.json'), '{"id":"p003"}');
    writeFileSync(join(dir, 'p004.json'), '{"id":"p004","primitives":[{"shape":"blob","size":[1],"position":[0,0,0]}]}');
    writeFileSync(join(dir, 'p005.json'), Buffer.from([0xff, 0xfe, 0x00]));
    writeFileSync(join(dir, 'p006.json'), '{"a":1,"a":2}');
    mkdirSync(join(dir, 'p007.json'));
    writeFileSync(join(dir, 'index.json'), JSON.stringify(tower()));
    writeFileSync(join(dir, 'notes.txt'), 'x');
    assert.deepEqual(loadFingerprints(dir), []);
    const r = checkPlot(JSON.stringify(tower()), { expectedId: 'p050', existing: loadFingerprints(dir) });
    assert.equal(r.ok, true, r.errors.join('; '));
    // a readable plot next to the broken ones is still found
    writeFileSync(join(dir, 'p010.json'), JSON.stringify({ ...tower(), id: 'p010' }));
    const existing = loadFingerprints(dir);
    assert.deepEqual(existing.map((e) => e.name), ['p010.json']);
    const copy = checkPlot(JSON.stringify(tower()), { expectedId: 'p050', existing });
    assert.deepEqual(copy.errors, ['this plot has the same shapes as plots/p010.json; build your own tower']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a folder of existing plots that does not exist is an error, so CI fails closed', () => {
  assert.throws(() => loadFingerprints(join(tmpdir(), 'desk-no-such-folder-0a1b2c')));
});

// The plot step as CI runs it: gate.json and a submission in a scratch folder,
// the merged plots in a separate trusted folder passed with --existing.
function runPlotStep({ gate, submission, existingDir, args }) {
  const root = mkdtempSync(join(tmpdir(), 'desk-plotstep-'));
  try {
    if (submission !== undefined) writeFileSync(join(root, 'submission.json'), submission);
    writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
    const specs = installSpecs(root,['p001','p002','p003','p099','p050']);
    const extra = args ?? ['--existing', existingDir, '--specs',specs];
    const r = spawnSync(process.execPath, [PLOT_CLI, '--gate', join(root, 'gate.json'), ...extra, '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
    const verdict = JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8'));
    return { r, verdict };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const addGate = (id) => ({ kind: 'add', path: `plots/${id}.json`, item_id: id, file: 'submission.json' });

test('the plot step rejects a recoloured copy of a merged plot and accepts an original', (t) => {
  const { dir, plots: [, , third] } = plotFixtures(t);
  const copy = runPlotStep({ gate: addGate('p099'), submission: JSON.stringify(disguise(third, 'p099')), existingDir: dir });
  assert.notEqual(copy.r.status, 0, copy.r.stdout);
  assert.match(copy.r.stdout, /^REJECTED: this plot has the same shapes as plots\/p003\.json; build your own tower$/m);
  assert.equal(copy.verdict.accepted, false);
  const own = runPlotStep({ gate: addGate('p050'), submission: JSON.stringify({...starter,id:'p050'}), existingDir: dir });
  assert.equal(own.r.status, 0, own.r.stdout);
  assert.equal(own.verdict.accepted, true);
});

test('the plot step fails closed when --existing is missing or unreadable for an added plot', () => {
  const missing = runPlotStep({ gate: addGate('p050'), submission: JSON.stringify(tower()), args: [] });
  assert.notEqual(missing.r.status, 0);
  assert.match(missing.r.stdout, /^REJECTED: .*--existing/m);
  const gone = runPlotStep({ gate: addGate('p050'), submission: JSON.stringify(tower()), existingDir: join(tmpdir(), 'desk-no-such-folder-0a1b2c') });
  assert.notEqual(gone.r.status, 0);
  assert.match(gone.r.stdout, /^REJECTED: .*existing plots/m);
});

test('a removal is unaffected: no file and no comparison, with or without --existing', (t) => {
  const { dir } = plotFixtures(t);
  const gate = { kind: 'remove', path: 'plots/p001.json', item_id: 'p001' };
  for (const args of [[], ['--existing', dir]]) {
    const { r, verdict } = runPlotStep({ gate, args });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^ACCEPTED: removal of plots\/p001\.json by the desk$/m);
    assert.deepEqual([verdict.stage, verdict.accepted, verdict.kind], ['plot', true, 'remove']);
  }
});

// Run local.mjs in a throwaway checkout with only fixture plots.
function localCheck(merged, submission) {
  // Node resolves the CLI module path through symlinks, including macOS's /var.
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'desk-localrepo-'));
  try {
    cpSync(join(ROOT, 'tools', 'desk-check'), join(root, 'tools', 'desk-check'), { recursive: true });
    mkdirSync(join(root, 'desk'));
    cpSync(join(ROOT, 'desk', 'project.json'), join(root, 'desk', 'project.json'));
    installSpecs(root,[...merged,submission].map(p=>p.id));
    const plots = join(root, 'plots');
    mkdirSync(plots);
    writePlots(plots, merged);
    writePlots(plots, [submission]);
    return spawnSync(process.execPath, [join(root, 'tools', 'desk-check', 'local.mjs'), join(plots, `${submission.id}.json`)], { env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir() }, encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('local.mjs rejects a copy of a plot in the checkout and accepts an original', () => {
  const merged = mergedPlots();
  const [first, second] = merged;
  const copy = localCheck(merged, disguise(second, 'p099'));
  assert.notEqual(copy.status, 0, copy.stdout);
  assert.match(copy.stdout, /^REJECTED: this plot has the same shapes as plots\/p002\.json; build your own tower$/m);
  const own = localCheck(merged, {...starter,id:'p050'});
  assert.equal(own.status, 0, own.stdout + own.stderr);
  assert.match(own.stdout, /^ACCEPTED: /m);
  // an existing plot checked in its own slot is not a copy of itself
  const self = localCheck([...merged,starter], starter);
  assert.equal(self.status, 0, self.stdout + self.stderr);
});

test('a symlink among the existing plots is not followed', (t) => {
  const { dir } = plotFixtures(t);
  symlinkSync('p001.json', join(dir, 'p004.json'));
  assert.deepEqual(loadFingerprints(dir).map((entry) => entry.name), ['p001.json', 'p002.json', 'p003.json']);
});
