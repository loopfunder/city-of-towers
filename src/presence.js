import {project, handle} from './live.js';
import {gridBounds, plotNumber} from './geometry.js';

const bounds = gridBounds();
function point(raw) {
  if (!Number.isFinite(raw?.x) || !Number.isFinite(raw.y)) return null;
  const result = {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, raw.x)),
    y: Math.max(bounds.minZ, Math.min(bounds.maxZ, raw.y)),
  };
  if (plotNumber(raw.slot)) result.slot = raw.slot;
  return result;
}

function readVisitors(state) {
  const peers = [];
  for (const raw of state.visitors.slice(0,100)) {
    if (state.selfKey && raw?.key === state.selfKey) continue;
    const location = point(raw);
    if (location) peers.push({...location, handle:handle(raw.handle) || 'a visitor'});
    if (peers.length === 50) break;
  }
  return peers;
}

export function worldPresence({load = () => import('https://loopfunder.com/js/world-presence.js'), onChange, now = Date.now}) {
  let generation = 0, channel, previous, pending, timer, last = -Infinity;
  let queue = Promise.resolve();
  function leave() {
    const old = channel;
    channel = null;
    clearTimeout(timer);
    timer = previous = pending = null;
    last = -Infinity;
    try { return Promise.resolve(old?.leave()).catch(() => {}); } catch {}
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    const next = pending;
    if (!channel || !next) return;
    if (previous && next.x === previous.x && next.y === previous.y && next.slot === previous.slot) return;
    previous = next;
    last = now();
    try { Promise.resolve(channel.move(next)).catch(() => {}); } catch {}
  }
  return {
    enable(enabled) {
      const turn = ++generation, closing = leave();
      onChange([],0);
      // The hosted module is a singleton. Finish an obsolete join and its leave
      // before starting a new one, even if the user toggles during import.
      queue = queue.then(async () => {
        await closing;
        if (!enabled || turn !== generation) return false;
        try {
          const api = await load();
          if (turn !== generation) return false;
          const joined = await api.join(project, {
            endpoint:'https://loopfunder.com/api/desk',
            fetch:(url,init) => fetch(url,{...init,credentials:'omit',signal:AbortSignal.timeout(8000)}),
            onChange(state) {
              if (turn !== generation) return;
              if (state?.enabled === false) { onChange([],0); return; }
              if (!Array.isArray(state?.visitors)) return;
              const peers = readVisitors(state);
              const count = Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : peers.length + 1;
              onChange(peers,count);
            },
          });
          if (joined === false || joined?.active === false) return false;
          channel = typeof joined?.move === 'function' ? joined : api;
          if (turn !== generation) { await leave(); return false; }
          return true;
        } catch { return false; }
      });
      return queue;
    },
    move(raw) {
      if (!channel) return;
      pending = point(raw);
      if (!pending) return;
      const wait = 200 - (now()-last);
      if (wait <= 0) flush();
      else timer ??= setTimeout(flush,wait);
    },
  };
}
