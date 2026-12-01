// Shape fingerprint of a plot: what the tower is made of, not how it is
// painted or named. Trusted code, run from the BASE checkout.
//
// Counted, per primitive: shape, size, position, rotation_y (missing = 0).
// Not counted: id, title, author_note, color, emissive, roughness, the order
// of the primitives, and a primitive repeated in exactly the same place.
// Numbers are rounded to two decimal places (whole centimetres and hundredths
// of a degree). Rotations that give the same solid count as the same: any
// turn of a cylinder, cone or sphere; a half turn of a box or prism; a quarter
// turn of a box with its width and depth swapped.
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readBoundedFile } from './common.mjs';
import { parseStrictJson } from './strict-json.mjs';

const ARITY = { box: 3, cylinder: 3, cone: 2, sphere: 1, prism: 3 };
const ROUND_SHAPES = new Set(['cylinder', 'cone', 'sphere']);
const PLOT_FILE = /^p(?:00[1-9]|0[1-9]\d|1[01]\d|120)\.json$/;
const MAX_BYTES = 32768;

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// Hundredths as an integer; -0 becomes 0.
const hundredths = (v) => Math.round(v * 100) || 0;

export function canonicalPrimitive(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw new Error('primitive is not an object');
  const { shape } = p;
  if (typeof shape !== 'string' || !Object.hasOwn(ARITY, shape)) throw new Error('unknown shape');
  if (!Array.isArray(p.size) || p.size.length !== ARITY[shape] || !p.size.every(isNum)) throw new Error('bad size');
  if (!Array.isArray(p.position) || p.position.length !== 3 || !p.position.every(isNum)) throw new Error('bad position');
  if (p.rotation_y !== undefined && !isNum(p.rotation_y)) throw new Error('bad rotation_y');
  const size = p.size.map(hundredths);
  let rot = 0;
  if (!ROUND_SHAPES.has(shape)) {
    rot = ((hundredths(p.rotation_y ?? 0) % 18000) + 18000) % 18000; // a half turn changes nothing
    if (shape === 'box' && rot >= 9000) {
      rot -= 9000; // a quarter turn is the same box with width and depth swapped
      [size[0], size[2]] = [size[2], size[0]];
    }
  }
  return `${shape}|${size.join(',')}|${p.position.map(hundredths).join(',')}|${rot}`;
}

// Throws when the plot is not a list of well-formed primitives.
export function shapeFingerprint(plot) {
  if (!plot || typeof plot !== 'object' || !Array.isArray(plot.primitives)) throw new Error('plot has no primitives');
  const lines = [...new Set(plot.primitives.map(canonicalPrimitive))].sort();
  return createHash('sha256').update(`city-of-towers shapes v1\n${lines.join('\n')}`).digest('hex');
}

// Fingerprints of the plot files in a trusted folder (the base checkout's
// plots/ in CI, the checkout's plots/ locally). Only regular files named like
// a slot are read; skipName (the slot being checked) is left out; a file that
// cannot be read as a plot is skipped. Throws if the folder cannot be listed,
// so the caller can fail closed.
export function loadFingerprints(dir, { skipName } = {}) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !PLOT_FILE.test(entry.name) || entry.name === skipName) continue;
    try {
      const bytes = readBoundedFile(join(dir, entry.name), MAX_BYTES);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      const plot = parseStrictJson(text, { maxDepth: 4, maxLength: MAX_BYTES });
      if (!Array.isArray(plot.primitives) || plot.primitives.length > 64) continue;
      out.push({ name: entry.name, fingerprint: shapeFingerprint(plot), primitives: plot.primitives,
        digest: createHash('sha256').update(bytes).digest('hex') });
    } catch {
      // not a readable plot: nothing to compare with
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
