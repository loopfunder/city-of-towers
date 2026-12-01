// The desk files in this repository must load into the desk server as-is:
// same field names and limits as the server's work_items table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject, matchSlot, isSafePath, ITEM_ID_RE } from '../lib/common.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ITEM_KEYS = ['item_id', 'title', 'brief', 'acceptance', 'slot_path', 'check_kind', 'points', 'depends_on', 'detail', 'spec'].sort();

const project = loadProject(join(ROOT, 'desk', 'project.json'));
const itemsDir = join(ROOT, 'desk', 'items');
const items = readdirSync(itemsDir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => ({ file: f, item: JSON.parse(readFileSync(join(itemsDir, f), 'utf8')) }));

test('project.json is valid and protects the checker', () => {
  for (const p of ['tools/**', '.github/**', 'desk/**', 'package.json']) assert.ok(project.protected.includes(p), p);
});

test('there are example work items', () => {
  assert.ok(items.length >= 4);
});

for (const { file, item } of items) {
  test(`item ${file} matches the desk server's fields and limits`, () => {
    assert.deepEqual(Object.keys(item).sort(), ITEM_KEYS);
    assert.match(item.item_id, ITEM_ID_RE);
    assert.equal(`${item.item_id}.json`, file);
    assert.ok(typeof item.title === 'string' && item.title.length >= 1 && item.title.length <= 120);
    assert.ok(typeof item.brief === 'string' && item.brief.length >= 1 && item.brief.length <= 12000);
    assert.ok(typeof item.acceptance === 'string' && item.acceptance.length >= 1 && item.acceptance.length <= 8000);
    assert.equal(isSafePath(item.slot_path), null);
    assert.ok(!item.slot_path.includes('\\'));
    const slot = matchSlot(project, item.slot_path);
    assert.ok(slot, `slot_path ${item.slot_path} is not inside a slot`);
    assert.equal(slot.itemId, item.item_id, 'the item id must be the one derived from its slot path');
    assert.ok(['auto', 'creator'].includes(item.check_kind));
    assert.ok(Number.isInteger(item.points) && item.points >= 1 && item.points <= 200);
    assert.ok(Array.isArray(item.depends_on));
    for (const dep of item.depends_on) {
      assert.ok(items.some((o) => o.item.item_id === dep), `unknown dependency ${dep}`);
      assert.notEqual(dep, item.item_id);
    }
  });
}

test('slot paths are unique', () => {
  const paths = items.map((i) => i.item.slot_path);
  assert.equal(new Set(paths).size, paths.length);
});

const tiers = { starter: [1, 'light'], standard: [3, 'standard'], showcase: [6, 'heavy'] };

test('every commission fits the desk detail contract and has a permanent preview URL', () => {
  for (const { item } of items) {
    const d = item.detail;
    assert.ok(d, item.item_id);
    assert.deepEqual(Object.keys(d).sort(), ['effort', 'needs', 'preview', 'summary', 'tier']);
    assert.deepEqual(Object.keys(d.effort).sort(), ['minutes', 'model', 'why']);
    assert.ok(d.summary.length >= 20 && d.summary.length <= 600);
    assert.ok(Object.hasOwn(tiers, d.tier));
    assert.deepEqual([item.points, d.effort.model], tiers[d.tier]);
    assert.ok(Number.isInteger(d.effort.minutes) && d.effort.minutes >= 1 && d.effort.minutes <= 600);
    assert.ok(d.effort.why.length > 0 && d.effort.why.length <= 200);
    assert.ok(d.needs.length >= 1 && d.needs.length <= 8);
    for (const line of [d.effort.why, ...d.needs]) assert.doesNotMatch(line, /[\r\n]/);
    for (const line of d.needs) assert.ok(line.trim() && line.length <= 120);
    assert.equal(d.preview, `thumbs/slot-${item.item_id}.svg`);
    assert.ok(existsSync(join(ROOT, d.preview)));
    const { parts, forms, levels, sites, distance } = item.spec.quality;
    const expected = {
      starter: [28, 10, 5, 3, 12],
      standard: [30, 14, 7, 5, 16],
      showcase: [44, 20, 10, 8, 22],
    };
    assert.deepEqual([parts, forms, levels, sites, distance], expected[d.tier]);
    assert.equal(item.acceptance.startsWith(d.needs.join(' ')), true);
  }
  assert.equal(new Set(items.map(({ item }) => item.detail.summary)).size, items.length);
});
