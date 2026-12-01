#!/usr/bin/env node
import { readItems, writeThumbnails } from '../make-thumbs.mjs';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Builds plots/index.json from the plot files and the git history. The file
// is never committed: .github/workflows/main.yml builds it when the site is
// deployed, and you build it locally to preview.
//   node tools/registry/build-plots-index.mjs           write plots/index.json
//   node tools/registry/build-plots-index.mjs --check   exit 1 if it would change
//
// Author: the GitHub handle of whoever added the file, taken from the commit
// that added it (git log --diff-filter=A). A plot can be removed by the desk and
// added again later, so the credit comes from the most recent addition: the
// file as it exists now. With squash merges made through the
// GitHub API that commit's author is the pull request author; the handle is
// read from the noreply e-mail when present, otherwise the author name is used
// if it looks like a handle.
//
// A builder without a GitHub account: the desk's GitHub App opens the pull request and squash-merges
// it with the message "Builder: ~name". Only when the adding commit was authored by that App (its
// noreply e-mail) and its message has that exact line is the author "~name". The same line in
// anyone else's commit is ignored.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlot } from '../desk-check/plot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

// entries: [{ file: 'p001.json', text, email, name, message }] -> { index, skipped }
export function buildPlotsIndex(entries, items = []) {
  const plots = [];
  const skipped = [];
  for (const e of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = e.file.replace(/\.json$/, '');
    const r = checkPlot(e.text, { expectedId: id });
    if (!r.ok) {
      skipped.push({ file: e.file, reason: r.errors[0] });
      continue;
    }
    const plot = JSON.parse(e.text);
    plots.push({ id, title: plot.title, author: authorFrom(e) ?? 'unknown', file: `plots/${e.file}`, primitives: plot.primitives.length });
  }
  const occupied = new Set(plots.map(plot => plot.id));
  const openSlots = items.filter(item => !occupied.has(item.item_id)).map(({item_id, title, detail}) => ({
    id: item_id, title, detail,
  }));
  return { index: { version: 1, generated_by: 'tools/registry/build-plots-index.mjs', plots, openSlots }, skipped };
}

export function serialize(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}

export function addedBy(file, cwd = ROOT) {
  return addedCredit("plots/" + file, cwd);
}

export function main() {
  const dir = join(ROOT, 'plots');
  const files = readdirSync(dir).filter((f) => /^p[0-9]{3}\.json$/.test(f));
  const entries = files.map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8'), ...addedBy(file) }));
  const items = readItems(ROOT);
  const { index, skipped } = buildPlotsIndex(entries, items);
  const accepted = new Set(index.plots.map(plot => plot.id));
  const plots = entries.filter(entry => accepted.has(entry.file.slice(0, -5))).map(entry => JSON.parse(entry.text));
  writeThumbnails(plots, items, join(ROOT, 'thumbs'), process.argv.includes('--check'));
  for (const s of skipped) console.log(`skipped ${s.file}: ${s.reason}`);
  const next = serialize(index);
  const target = join(dir, 'index.json');
  let prev = '';
  try {
    prev = readFileSync(target, 'utf8');
  } catch {}
  if (process.argv.includes('--check')) {
    if (prev !== next) {
      console.log('plots/index.json is out of date');
      process.exit(1);
    }
    return;
  }
  if (prev !== next) writeFileSync(target, next);
  console.log(`plots/index.json: ${index.plots.length} plots${prev === next ? ' (unchanged)' : ''}`);
}
