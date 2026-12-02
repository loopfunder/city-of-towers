import { plotNumber } from './geometry.js';

export const project = 'city-of-towers';
export const boardUrl = 'https://loopfunder.com/help-build/' + project;
const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export async function desk(action, cursor, signal) {
  const url = new URL('https://loopfunder.com/api/desk');
  url.search = new URLSearchParams({ action, project });
  if (cursor) url.searchParams.set('since', cursor);
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(url, { credentials: 'omit', cache: 'no-cache',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}
export function handle(value) {
  return typeof value === 'string' && value !== 'unknown' && /^[~@]?[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i.test(value) ? value : '';
}
export function label(row) {
  if (!row) return 'Open plot';
  if (row.state === 'accepted') return 'Accepted · awaiting publication';
  if (row.state === 'historical') return 'Historical outline';
  if (row.state === 'claimed') return row.handle ? 'Claimed by ' + row.handle : 'Claimed';
  return 'Being checked' + (row.handle ? ' · ' + row.handle : '');
}

export class CityLive {
  live = new Map();
  accepted = new Map();
  removed = new Map();
  observed = new Map();
  departures = new Map();
  board = new Map();
  seq = -1;
  cursor = null;
  atlas = null;
  revision = 0;
  reopened = new Set();

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events))
      throw Error('Incomplete activity');
    const first = this.cursor === null;
    this.cursor = page.cursor;
    this.live = new Map(page.live.filter(r => plotNumber(r?.item_id) && states.has(r.state))
      .map(r => [r.item_id, { ...r, handle: handle(r.handle) }]));
    for (const e of page.events) {
      if (!Number.isSafeInteger(e?.seq) || e.seq <= this.seq || !plotNumber(e.item_id)) continue;
      this.seq = e.seq;
      if (['released','rejected','removed'].includes(e.kind)) this.departures.set(e.item_id,e);
      else this.departures.delete(e.item_id);
      if (e.kind === 'released' || e.kind === 'rejected') this.reopened.add(e.item_id);
      else this.reopened.delete(e.item_id);
      if (!first && (e.kind === 'accepted' || e.kind === 'removed')) this.revision++;
      if (e.kind === 'accepted') {
        this.accepted.set(e.item_id, {...e, handle: handle(e.handle)});
        // The first page can contain a complete past removal and replacement.
        if (first) this.removed.delete(e.item_id);
      }
      if (e.kind === 'removed') {
        const old = this.atlas?.pieces.find(p => p.id === e.item_id);
        this.removed.set(e.item_id, old && JSON.stringify(old.meshes));
        this.accepted.delete(e.item_id);
        this.observed.delete(e.item_id);
      }
    }
  }

  publish(atlas, now = Date.now()) {
    const next = new Map(atlas.pieces.map(p => [p.id, p]));
    const withheld = new Set(this.removed.keys());
    for (const [id, previous] of this.removed) {
      if (!atlas.listed.has(id) || (next.has(id) && this.accepted.has(id) && previous !== JSON.stringify(next.get(id).meshes)))
        this.removed.delete(id);
    }
    if (this.atlas) {
      const before = new Set(this.atlas.pieces.map(p => p.id));
      for (const id of before) if (!next.has(id) && !atlas.listed.has(id)) {
        this.observed.delete(id);
        if (!withheld.has(id)) {
          const prior = this.atlas.pieces.find(p => p.id === id);
          this.departures.set(id,{item_id:id,title:prior.title,kind:'removed',at:new Date(now).toISOString()});
          this.accepted.delete(id);
        }
      }
      for (const id of next.keys()) if (!before.has(id)) {
        this.observed.set(id, new Date(now).toISOString());
        if (!this.removed.has(id)) this.departures.delete(id);
      }
    }
    this.atlas = atlas;
  }

  pieces() { return this.atlas?.pieces.filter(p => !this.removed.has(p.id)) ?? []; }

  slots() {
    const rows = new Map(this.atlas?.openSlots.map(p => [p.id, p]));
    for (const [id, item] of this.board) {
      if (item.state === 'open' || this.live.has(id) || (this.reopened.has(id) && item.state === 'taken')) {
        const local = rows.get(id);
        rows.set(id, {id, title: item.title || local?.title || id, detail: item.detail ?? local?.detail});
      } else if (!this.live.has(id) && !this.accepted.has(id)) rows.delete(id);
    }
    for (const [id, row] of [...this.accepted, ...this.live])
      if (!rows.has(id)) rows.set(id, {id, title: row.title || id});
    for (const id of this.atlas?.listed ?? []) if (!this.removed.has(id)) rows.delete(id);
    return rows;
  }
  status(id) {
    return this.live.get(id) ?? (this.accepted.has(id) ? {state: 'accepted'} : null);
  }
}

// The site and desk have separate clocks. A slow desk cannot hold up local art.
export function watchCity({state, readAtlas, render, readDesk = desk, now = Date.now, onIndexError = () => {}}) {
  let running = false, controller, timer, failures = 0, retry = 0, boardDue = 0;
  async function poll() {
    const started = now();
    const request = controller = new AbortController();
    const {signal} = request;
    const activity = async () => {
      if (now() < retry) return;
      try {
        const data = await readDesk('activity', state.cursor, signal);
        if (signal.aborted) return;
        state.activity(data);
        retry = failures = 0;
      } catch {
        if (signal.aborted) return;
        state.live.clear();
        state.board.clear();
        boardDue = 0;
        retry = now() + Math.min(240000, 15000 * 2 ** ++failures);
      }
      render();
    };
    const board = async () => {
      if (now() < boardDue || now() < retry) return;
      boardDue = now() + 60000;
      const data = await readDesk('board', null, signal);
      if (signal.aborted || retry || data.project?.slug !== project || !Array.isArray(data.items)) return;
      state.board = new Map(data.items.filter(r => plotNumber(r?.item_id)).map(r => [r.item_id, r]));
      state.boardRead = data;
      render();
    };
    const catalog = async () => {
      let atlas;
      try {
        const waitingForReplacement = [...state.removed.keys()].some(id => state.accepted.has(id));
        atlas = await readAtlas(signal, state.revision, waitingForReplacement);
      } catch {
        if (!signal.aborted) onIndexError();
        return;
      }
      if (signal.aborted) return;
      state.publish(atlas);
      render();
    };
    await Promise.allSettled([activity(), catalog(), board()]);
    if (running && !signal.aborted) timer = setTimeout(poll, Math.max(0, 15000 - (now() - started)));
  }
  return enabled => {
    if (enabled === running) return;
    running = enabled;
    clearTimeout(timer);
    controller?.abort();
    if (running) void poll();
  };
}
