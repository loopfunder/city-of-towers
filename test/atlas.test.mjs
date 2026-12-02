import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measurements } from '../src/atlas-data.js';
import { describeWorld } from '../src/geometry.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
test('the static landing page exposes the model, inspector, index, and social artwork', () => {
  for (const id of ['world', 'inspector', 'directory', 'copy-link']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing ' + id);
  }
  assert.match(html, /property="og:image"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
});

test('tower measurements use the plot geometry and highest lantern', () => {
  const plot = {
    id: 'p023',
    title: 'Measurement test tower',
    primitives: [
      { shape: 'box', size: [6, 42.8, 6], position: [0, 0, 0], color: '#aa8844' },
      { shape: 'cone', size: [2, 4.3], position: [0, 42.8, 0], color: '#4a4f57' },
      { shape: 'box', size: [1, 1, 1], position: [3, 37.5, 0], color: '#ffd89a', emissive: '#ffb84d' },
      { shape: 'box', size: [1, 2, 1], position: [3, 28, 0], color: '#ffd89a', emissive: '#ffb84d' },
    ],
  };
  const world = describeWorld(
    { plots: [{ id: plot.id, file: `plots/${plot.id}.json` }] },
    { [plot.id]: plot },
  );
  const measured = world.plots.find(({ id }) => id === plot.id);
  assert.deepEqual(measurements(measured), { height: 47.1, lantern: 38.5, shapes: 4 });
});

test('the city introduction links directly to the contribution board before the model loads', () => {
  const cover = html.match(/<section class="cover"[\s\S]*?<\/section>/)[0];
  assert.match(cover, /<a[^>]*href="https:\/\/loopfunder\.com\/help-build\/city-of-towers"[^>]*>Add a tower\b/);
  assert.match(cover, /href="#model"/);
  assert.match(cover, /href="#commissions"/);
});
