import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { checkPlot } from '../tools/desk-check/plot.mjs';
import { loadFingerprints } from '../tools/desk-check/lib/fingerprint.mjs';

const fixture = (name) => readFileSync(new URL('./fixtures/quality/' + name, import.meta.url), 'utf8');
const slot = (id) => JSON.parse(readFileSync(new URL('../desk/items/' + id + '.json', import.meta.url)));
const tiers = [['p021', 'starter'], ['p022', 'standard', 'p021'], ['p023', 'showcase', 'p022']];
for (const [id, tier, lower] of tiers) {
  test(tier + ' architectural witness clears its slot alongside the other designs', () => {
    const { spec, detail } = slot(id);
    assert.equal(detail.tier, tier);
    const existing = loadFingerprints(fileURLToPath(new URL('./fixtures/quality/', import.meta.url)), { skipName: id + '.json' });
    assert.equal(existing.length, 2);
    const result = checkPlot(fixture(id + '.json'), { expectedId: id, quality: spec.quality, existing });
    assert.equal(result.ok, true, result.errors.join('\n'));
  });
  test(tier + ' unfinished design fits the plot but falls below its quality floor', () => {
    const text = fixture(id + '-unfinished.json');
    const format = checkPlot(text, { expectedId: id });
    assert.equal(format.ok, true, format.errors.join('\n'));
    const result = checkPlot(text, { expectedId: id, quality: slot(id).spec.quality, existing: [] });
    assert.equal(result.ok, false);
    assert.match(result.errors.join(' '), /part|solid/i);
    if (lower) {
      const previousTier = checkPlot(text, { expectedId: id, quality: slot(lower).spec.quality, existing: [] });
      assert.equal(previousTier.ok, true, previousTier.errors.join('\n'));
    }
  });
}
