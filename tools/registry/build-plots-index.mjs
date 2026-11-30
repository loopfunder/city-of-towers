#!/usr/bin/env node
// Builds plots/index.json from the plot files and the git history. The file
// is never committed: .github/workflows/main.yml builds it when the site is
// deployed, and you build it locally to preview.
//   node tools/registry/build-plots-index.mjs           write plots/index.json
//   node tools/registry/build-plots-index.mjs --check   exit 1 if it would change
//
// Author: the GitHub handle of whoever added the file, taken from the commit
// that added it (git log --diff-filter=A). With squash merges made through the
// GitHub API that commit's author is the pull request author; the handle is
// read from the noreply e-mail when present, otherwise the author name is used
// if it looks like a handle.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPlot } from '../desk-check/plot.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
const NOREPLY_RE = /^(?:[0-9]+\+)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$/i;

export function handleFrom({ email, name }) {
  const m = NOREPLY_RE.exec(email ?? '');
  if (m) return m[1].toLowerCase();
  if (typeof name === 'string' && HANDLE_RE.test(name)) return name.toLowerCase();
  return null;
}

// entries: [{ file: 'p001.json', text, email, name }] -> { index, skipped }
export function buildPlotsIndex(entries) {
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
    plots.push({ id, title: plot.title, author: handleFrom(e) ?? 'unknown', file: `plots/${e.file}`, primitives: plot.primitives.length });
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-plots-index.mjs', plots }, skipped };
}

export function serialize(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}

function addedBy(file) {
  try {
    const out = execFileSync('git', ['log', '--diff-filter=A', '--format=%ae%x00%an', '--', `plots/${file}`], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
      .split('\n')
      .filter(Boolean);
    const last = out[out.length - 1]; // the oldest commit that added it
    if (!last) return {};
    const [email, name] = last.split('\0');
    return { email, name };
  } catch {
    return {};
  }
}

function main() {
  const dir = join(ROOT, 'plots');
  const files = readdirSync(dir).filter((f) => /^p[0-9]{3}\.json$/.test(f));
  const entries = files.map((file) => ({ file, text: readFileSync(join(dir, file), 'utf8'), ...addedBy(file) }));
  const { index, skipped } = buildPlotsIndex(entries);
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
