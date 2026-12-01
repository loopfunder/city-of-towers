import { describeWorld, registryEntries } from './geometry.js';

export function measurements(plot) {
  const top = Math.max(...plot.meshes.map((mesh) => mesh.bounds.max[1]));
  return {
    height: Number(top.toFixed(2)),
    lantern: plot.lantern?.position[1] ?? null,
    shapes: plot.meshes.length,
  };
}

async function read(path) {
  const response = await fetch(path, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('Could not read ' + path);
  return response.json();
}

export async function loadAtlas() {
  const index = await read('./plots/index.json');
  if (!Array.isArray(index?.plots)) throw new Error('Missing plot index');
  const entries = registryEntries(index);
  const files = {};
  const queue = [...entries];
  await Promise.all(
    Array.from({ length: Math.min(6, queue.length) }, async () => {
      while (queue.length) {
        const entry = queue.shift();
        try {
          files[entry.id] = await read(entry.file);
        } catch {
          // Other plots can still be inspected when one file is unavailable.
        }
      }
    }),
  );
  const world = describeWorld(index, files);
  const pieces = world.plots.filter((plot) => plot.meshes.length);
  return { world, pieces, openSlots: index.openSlots ?? [], missing: index.plots.length - pieces.length };
}
