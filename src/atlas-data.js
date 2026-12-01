import { describeWorld, registryEntries } from './geometry.js';

export function measurements(plot) {
  const top = Math.max(...plot.meshes.map((mesh) => mesh.bounds.max[1]));
  return {
    height: Number(top.toFixed(2)),
    lantern: plot.lantern?.position[1] ?? null,
    shapes: plot.meshes.length,
  };
}

async function read(path, signal) {
  const response = await fetch(path, { credentials: 'omit', cache: 'no-cache', signal });
  if (!response.ok) throw new Error('Could not read ' + path);
  return response.json();
}

// Cache decoded files across unchanged index reads, retry missing files and
// keep the last good mesh when a deployment is briefly incomplete.
export function atlasReader() {
  let previous, signature, cache = new Map();
  return async function loadAtlas(signal, revision = 0, refreshFiles = false) {
    signal = signal ? AbortSignal.any([signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000);
    const index = await read('./plots/index.json', signal);
    if (!Array.isArray(index?.plots)) throw Error('Missing plot index');
    const key = revision + JSON.stringify(index);
    if (previous && !refreshFiles && !previous.missing && signature === key) return previous;
    const entries = registryEntries(index);
    const next = new Map(), files = {};
    const queue = [...entries];
    await Promise.all(Array.from({length: Math.min(6, queue.length)}, async () => {
      while (queue.length && !signal?.aborted) {
        const entry = queue.shift();
        let file;
        try { file = await read(entry.file, signal); } catch {}
        if (file?.id === entry.id && Array.isArray(file.primitives)) next.set(entry.id, file);
        files[entry.id] = next.get(entry.id) || cache.get(entry.id);
      }
    }));
    signal?.throwIfAborted();
    const world = describeWorld(index, files);
    const pieces = world.plots.filter(plot => plot.meshes.length);
    signature = key;
    cache = new Map(Object.entries(files));
    previous = {world, pieces, listed: new Set(entries.map(e => e.id)), openSlots: index.openSlots ?? [],
      missing: entries.filter(entry => !next.has(entry.id) || !pieces.some(p => p.id === entry.id)).length};
    return previous;
  };
}
