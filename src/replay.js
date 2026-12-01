// Each step is a placement or withdrawal. Equal display intervals compress long gaps.
import { plotNumber } from './geometry.js';

export function makeReplay(index, timeline) {
  const published = new Map(index.plots.map((p) => [p.id, p]));
  const items = (timeline?.items ?? []).filter(
    (r) => plotNumber(r?.item_id) && Number.isFinite(Date.parse(r.accepted_at)),
  );
  const current = new Set(items.filter((r) => !r.removed_at).map((r) => r.item_id));
  // Seeds or pieces outside a truncated history still belong in the final world.
  const undated = index.plots
    .filter((p) => !current.has(p.id))
    .map((p) => ({
      item_id: p.id,
      handle: p.author,
      accepted_at: null,
    }));
  const steps = [];
  for (const item of [...undated, ...items]) {
    steps.push({ item, date: item.accepted_at, remove: false });
    if (Number.isFinite(Date.parse(item.removed_at)))
      steps.push({ item, date: item.removed_at, remove: true });
  }
  const former = new Set(items.filter((r) => r.removed_at).map((r) => r.item_id));
  // Undated seeds open the replay. A replacement with no known date belongs
  // after the previous occupant's withdrawal, never before it.
  const order = (step) =>
    step.date ? Date.parse(step.date) : former.has(step.item.item_id) ? Infinity : -Infinity;
  steps.sort((a, b) => order(a) - order(b) || a.item.item_id.localeCompare(b.item.item_id));
  const length = steps.length;
  return {
    length,
    duration: Math.min(40000, length * 250),
    truncated: Boolean(timeline?.truncated),
    frame(position) {
      const stop = Math.max(0, Math.min(length, Math.floor(position)));
      const visible = new Map();
      for (let i = 0; i < stop; i++) {
        const { item, remove } = steps[i];
        if (!remove) visible.set(item.item_id, item);
        else if (visible.get(item.item_id) === item) visible.delete(item.item_id);
      }
      const footprints = [],
        plots = [];
      for (const [id, item] of visible) {
        if (published.has(id) && !item.removed_at)
          plots.push(published.get(id));
        else footprints.push(item);
      }
      const last = steps[stop - 1];
      const end = stop === length;
      return {
        plots: end ? index.plots : plots,
        footprints: end ? [] : footprints,
        count: end ? index.plots.length : visible.size,
        date: last?.date ?? null,
        last,
      };
    },
  };
}
