import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const root = new URL('../', import.meta.url);
const run = path => spawnSync(process.execPath, ['tools/plot-survey.mjs', path], {
  cwd: root, encoding: 'utf8',
});

function workFile(t) {
  const directory = mkdtempSync(join(tmpdir(), 'plot-survey-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'p023.json');
}

test('shows the tier measurements and nearest existing plot for the documented showcase study', () => {
  const result = run('test/fixtures/quality/p023.json');

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Substantial parts: 56 \(minimum 44\)$/m);
  assert.match(result.stdout, /^Forms: 33 \(minimum 20\)$/m);
  assert.match(result.stdout, /^Base levels: 19 \(minimum 10\)$/m);
  assert.match(result.stdout, /^Plan sites: 22 \(minimum 8\)$/m);
  assert.match(result.stdout, /^Nearest structural distance: \d+\.\d{2}% to p\d{3}\.json \(minimum \d+%\)$/m);
  assert.doesNotMatch(result.stdout, /^Nearest structural distance: .* to p023\.json/m);
});

test('measures a well-formed draft even when it falls short of the tier', t => {
  const path = workFile(t);
  copyFileSync(new URL('../test/fixtures/quality/p023-unfinished.json', import.meta.url), path);

  const result = run(path);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^Substantial parts: 33 \(minimum 44\)$/m);
  assert.doesNotMatch(result.stdout, /ACCEPTED|REJECTED/);
});

test('reports invalid plot JSON before trying to measure it', t => {
  const path = workFile(t);
  writeFileSync(path, '{"id":"p023","id":"p023"}\n');

  const result = run(path);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /not valid plot JSON.*duplicate key/i);
  assert.equal(result.stdout, '');
});
