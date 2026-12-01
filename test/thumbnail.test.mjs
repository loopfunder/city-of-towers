import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptedPlate, slotPlate } from '../tools/make-thumbs.mjs';

const tower = {
  id: 'p021',
  title: 'Taper & bell',
  primitives: [
    {
      shape: 'cylinder',
      size: [3, 5, 30],
      position: [0, 0, 0],
      color: '#ae7d6d',
    },
    { shape: 'cone', size: [4, 4], position: [0, 30, 0], color: '#ff9955' },
  ],
};

test('a plate follows actual geometry and colour and fits the published budget', () => {
  const svg = acceptedPlate(tower);
  assert.equal(svg, acceptedPlate(tower));
  assert.ok(Buffer.byteLength(svg) < 20000);
  assert.match(svg, /Taper &amp; bell/);
  const revised = structuredClone(tower);
  revised.primitives[0].size[0] += 1;
  assert.notEqual(svg, acceptedPlate(revised));
  revised.primitives[0].size[0] -= 1;
  revised.primitives[1].color = '#112211';
  assert.notEqual(svg, acceptedPlate(revised));
});

test('a commissioning plate identifies the grid cell and tier', () => {
  const item = {
    item_id: 'p021',
    title: 'Gate study',
    detail: { tier: 'starter' },
  };
  const svg = slotPlate(item);
  assert.match(svg, /starter/i);
  assert.match(svg, /p021/i);
  assert.notEqual(svg, slotPlate({ ...item, item_id: 'p022' }));
});

test('filling and reopening rebuild both catalogue availability and stable preview paths', async () => {
  const { mkdtempSync, readFileSync, existsSync, rmSync } = await import(
    'node:fs'
  );
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { writeThumbnails } = await import('../tools/make-thumbs.mjs');
  const { buildPlotsIndex } = await import(
    '../tools/registry/registry-format.mjs'
  );
  const dir = mkdtempSync(join(tmpdir(), 'atlas-plates-'));
  const item = {
    item_id: tower.id,
    title: 'Ferry stair',
    detail: { tier: 'starter' },
  };
  try {
    assert.equal(buildPlotsIndex([], [item]).index.openSlots.length, 1);
    writeThumbnails([], [item], dir);
    const preview = join(dir, 'slot-p021.svg');
    const ghost = readFileSync(preview);
    const lit = structuredClone(tower);
    lit.primitives[1].emissive = '#ffcc99';
    const entries = [{ file: 'p021.json', text: JSON.stringify(lit) }];
    const { index, skipped } = buildPlotsIndex(entries, [item]);
    assert.deepEqual(skipped, []);
    assert.equal(index.openSlots.length, 0);
    writeThumbnails([lit], [item], dir);
    const accepted = join(dir, 'p021.svg');
    assert.deepEqual(readFileSync(accepted), readFileSync(preview));
    assert.notDeepEqual(readFileSync(preview), ghost);
    writeThumbnails([], [item], dir);
    assert.deepEqual(readFileSync(preview), ghost);
    assert.equal(existsSync(accepted), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
