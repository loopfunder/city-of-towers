import { countLine } from './count-line.js';
import { COUNT_WORDS, PROJECT, SEED_IDS } from './count-words.js';
import { boardUrl, CityLive, watchCity, label } from './live.js';
import { mountPlayer } from './player.js';
import { worldPresence } from './presence.js';
import { authorLine, creditHandle, PLOT_COUNT, plotCenter } from './geometry.js';
import { atlasReader, measurements } from './atlas-data.js';

const el = (id) => document.getElementById(id);
const join = boardUrl;
const state = new CityLive();
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const readAtlas = atlasReader();
let slots = new Map(), player, selectedSlot, wanted = !reduced.matches;
let slotSignature, inspectorKey, previousPieces, shownFrame, lastDrawn = new Set();
el('join').href = join;
el('source').href = 'https://github.com/loopfunder/city-of-towers';

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
let preference;
try {
  preference = localStorage.getItem('atlas-theme');
} catch {}
let viewer;
function setTheme(night) {
  document.body.classList.toggle('night', night);
  el('daynight').setAttribute('aria-pressed', String(night));
  el('daynight').firstElementChild.textContent = night ? '☼' : '☾';
  viewer?.setNight(night);
}
setTheme(preference ? preference === 'night' : systemTheme.matches);
el('daynight').onclick = () => {
  const night = !document.body.classList.contains('night');
  preference = night ? 'night' : 'day';
  try {
    localStorage.setItem('atlas-theme', preference);
  } catch {}
  setTheme(night);
};
systemTheme.onchange = () => {
  if (!preference) setTheme(systemTheme.matches);
};

let pieces = [],
  selected,
  featured;
const links = new Map();
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 2 });
const metres = (value) => (value === null ? '—' : number.format(value) + ' m');
function text(tag, cls, value) {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = value;
  return node;
}
function tile(plot) {
  const link = document.createElement('a');
  link.href = '#' + plot.id;
  link.className = 'tile';
  const art = text('div', 'tile-art', '');
  const plate = document.createElement('img');
  plate.className = 'drawing';
  plate.src = './thumbs/' + plot.id + '.svg';
  plate.alt = '';
  plate.loading = 'lazy';
  art.append(plate, text('span', 'tile-id', plot.id));
  const info = text('div', 'tile-text', '');
  const stats = measurements(plot);
  info.append(
    text('strong', '', plot.title),
    text('span', 'tile-credit', authorLine(plot.title, plot.author)),
    text('span', 'tile-stats', metres(stats.height) + ' tall · ' + stats.shapes + ' shapes'),
  );
  link.append(art, info);
  link.onclick = (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(plot);
    el('model').scrollIntoView();
    el('piece-title').tabIndex = -1;
    el('piece-title').focus({ preventScroll: true });
  };
  links.set(plot.id, link);
  return link;
}
function select(plot, focusModel) {
  if (!plot) return;
  selectedSlot = null;
  inspectorKey = null;
  el('claim').hidden = true;
  el('plate').hidden = false;
  el('arrows').hidden = pieces.length < 2 || player?.active;
  el('measures').hidden = el('copy-link').hidden = false;
  if (selected) links.get(selected.id)?.removeAttribute('aria-current');
  selected = plot;
  links.get(plot.id)?.setAttribute('aria-current', 'true');
  const stats = measurements(plot);
  el('plot-id').textContent = 'Plot ' + plot.id.slice(1);
  el('piece-title').textContent = plot.title;
  el('credit').textContent = authorLine(plot.title, plot.author);
  el('height').textContent = metres(stats.height);
  el('lantern').textContent = metres(stats.lantern);
  el('shapes').textContent = stats.shapes;
  const illustration = new Image();
  illustration.className = 'drawing';
  illustration.alt = '';
  illustration.src = './thumbs/' + plot.id + '.svg';
  illustration.loading = 'eager';
  el('plate').replaceChildren(illustration);
  el('design-note').textContent = plot.note;
  const counts = new Map();
  for (const mesh of plot.meshes) {
    counts.set(mesh.geometry.type, (counts.get(mesh.geometry.type) ?? 0) + 1);
  }
  const shapeNames = { box: 'boxes', cylinder: 'cylinders', sphere: 'spheres', prism: 'prisms', cone: 'cones' };
  const materials = [...counts].sort((a,b) => b[1]-a[1]).map(([type, n]) => n+' '+(n===1 ? type : shapeNames[type]));
  const width = axis => Math.max(...plot.meshes.map(m => m.bounds.max[axis])) - Math.min(...plot.meshes.map(m => m.bounds.min[axis]));
  el('survey').textContent = 'Footprint '+number.format(width(0))+' × '+metres(width(2))+'. Built from '+materials.join(', ')+'.';
  el('copy-link').firstChild.textContent = 'Copy link ';
  el('copy-field')?.remove();
  if (focusModel) {
    viewer?.focus(plot);
    sendPoint(plot.id);
    document.title = plot.title + ' · City of Towers';
    el('announcement').textContent =
      plot.title + ', ' + el('credit').textContent + ', ' + metres(stats.height) + ' tall.';
  } else document.title = 'City of Towers · A shared city atlas';
}
function navigate(plot) {
  if (location.hash !== '#' + plot.id) history.pushState(null, '', '#' + plot.id);
  select(plot, true);
}
function fromHash(initial = false) {
  if (player?.active) return;
  const id = location.hash.slice(1);
  if (slots.has(id)) { inspectSlot(slots.get(id), true); el('model').scrollIntoView(); return; }
  const plot = pieces.find((p) => p.id === id);
  if (plot) {
    select(plot, true);
    el('model').scrollIntoView();
  } else if (pieces.length && (!id || /^p\d+$/.test(id))) {
    select(featured, false);
    viewer?.focus(featured, { initial: initial === true });
    if (id) el('announcement').textContent = 'This plot is unavailable. Showing ' + selected.title;
  }
}
window.addEventListener('hashchange', fromHash);
for (const [id, step] of [
  ['prev', -1],
  ['next', 1],
])
  el(id).onclick = () => {
    navigate(pieces[(pieces.indexOf(selected) + step + pieces.length) % pieces.length]);
  };
el('copy-link').onclick = async () => {
  const plot = selected;
  const url = new URL(location.href);
  url.hash = plot.id;
  try {
    await navigator.clipboard.writeText(url.href);
    if (plot !== selected) return;
    el('copy-link').firstChild.textContent = 'Copied ';
    el('announcement').textContent = 'Link copied for ' + plot.title;
  } catch {
    if (plot !== selected) return;
    const field = el('copy-field') ?? document.createElement('input');
    field.id = 'copy-field';
    field.className = 'copy-field';
    field.readOnly = true;
    field.setAttribute('aria-label', 'Tower link to copy');
    field.value = url.href;
    el('inspector').append(field);
    field.select();
    el('announcement').textContent = 'The tower link is selected. Use your copy command.';
  }
};
function sendPoint(id) {
  const {x, z} = plotCenter(id);
  presence.move({x, y:z, slot:id});
}
const how = 'How it works: reserve this plot on the board, then give its instructions to your agent.';
function details(slot) {
  const d = slot.detail || {}, minutes = d.effort?.minutes;
  return {
    tier: ['starter','standard','showcase'].includes(d.tier) ? d.tier : 'Tier unlisted',
    effort: Number.isFinite(minutes) && minutes > 0 ? minutes + ' min' +
      (['light','standard','heavy'].includes(d.effort.model) ? ' · ' + d.effort.model + ' effort' : '') : 'Effort unlisted',
    preview: d.preview === 'thumbs/slot-' + slot.id + '.svg' ? './' + d.preview : './src/open-plot.svg',
    summary: d.summary || '',
    needs: Array.isArray(d.needs) ? d.needs : [],
  };
}
function inspectSlot(slot, focus) {
  const row = state.status(slot.id);
  const key = JSON.stringify([slot, row?.state, row?.handle]);
  selectedSlot = slot.id;
  if (selected) links.get(selected.id)?.removeAttribute('aria-current');
  selected = null;
  if (inspectorKey !== key) {
    inspectorKey = key;
    const d = details(slot);
    el('plot-id').textContent = slot.id + ' · ' + label(row);
    el('piece-title').textContent = slot.title;
    el('credit').textContent = d.tier + ' · ' + d.effort;
    el('design-note').textContent = d.summary;
    el('survey').textContent = row ? label(row) : how;
    el('claim').href = join + '?claim=' + slot.id;
    el('claim').hidden = !!row;
    el('arrows').hidden = el('copy-link').hidden = el('measures').hidden = true;
    el('copy-field')?.remove();
    const image = new Image();
    image.onerror = () => { image.onerror = null; image.src = './src/open-plot.svg'; };
    image.src = d.preview;
    image.className = 'drawing';
    image.alt = '';
    el('plate').hidden = false;
    el('plate').replaceChildren(image);
  }
  if (focus) {
    viewer?.focus({center:plotCenter(slot.id)});
    sendPoint(slot.id);
    document.title = slot.title + ' · City of Towers';
  }
}
function pick(id) {
  if (player.active) {
    const plot = shownFrame?.plots.find(p => p.id === id);
    if (plot) { select(plot, true); return; }
    if (!slots.has(id) || el('scrub').value !== el('scrub').max) return;
    el('back-live').click();
  }
  const plot = pieces.find(p => p.id === id);
  if (plot) navigate(plot);
  else if (slots.has(id)) {
    if (location.hash !== '#' + id) history.pushState(null, '', '#' + id);
    inspectSlot(slots.get(id), true);
  } else return;
  el('piece-title').tabIndex = -1;
  el('piece-title').focus({preventScroll:true});
}
function slotCard(slot) {
  const {id, title} = slot, d = details(slot), row = state.status(id);
  const card = text('article','commission','');
  const image = new Image();
  image.onerror = () => { image.onerror = null; image.src = './src/open-plot.svg'; };
  image.src = d.preview;
  image.alt = 'Plot study for ' + id;
  image.loading = 'lazy';
  const body = text('div','commission-body','');
  const inspect = text('a','',title);
  inspect.href = '#' + id;
  inspect.onclick = event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    el('model').scrollIntoView();
    pick(id);
  };
  const heading = document.createElement('h3');
  heading.append(inspect);
  body.append(text('p','eyebrow', id + ' · ' + d.tier), heading, text('span','effort', d.effort));
  if (d.summary) body.append(text('p','',d.summary));
  if (d.needs.length) {
    const requirements = document.createElement('details'), list = document.createElement('ul');
    for (const line of d.needs) list.append(text('li','',line));
    requirements.append(text('summary','','Build requirements'),list);
    if (slot.detail.effort?.why) requirements.append(text('p','',slot.detail.effort.why));
    body.append(requirements);
  }
  if (row) body.append(text('p','',label(row)));
  else {
    const claim = text('a','commission-link','Claim this spot');
    claim.href = join + '?claim=' + id;
    body.append(text('p','',how), claim);
  }
  card.append(image,body);
  return card;
}
const cardCache = new Map();
function showCommissions() {
  const tier = el('tier-filter').value;
  const ordered = ['showcase','standard','starter','Tier unlisted'].flatMap(rank =>
    [...slots.values()].filter(slot => details(slot).tier === rank && (tier === 'all' || rank === tier)));
  const container = el('slot-cards'), keep = new Set();
  for (const [i,slot] of ordered.entries()) {
    const key = JSON.stringify([slot,label(state.status(slot.id))]);
    let entry = cardCache.get(slot.id);
    if (entry?.key !== key) {
      const card = slotCard(slot);
      entry?.card.replaceWith(card);
      cardCache.set(slot.id,entry = {card,key});
    }
    keep.add(entry.card);
    if (container.children[i] !== entry.card) container.insertBefore(entry.card, container.children[i] || null);
  }
  for (const child of [...container.children]) if (!keep.has(child)) child.remove();
  if (!keep.size) container.append(text('p','empty','No open plots in this selection.'));
  el('commissions').hidden = false;
}
el('tier-filter').onchange = showCommissions;

function relative(time) {
  const age = Math.max(0,(Date.now() - Date.parse(time))/1000);
  if (!Number.isFinite(age)) return '';
  if (age < 60) return 'just now';
  if (age < 3600) return Math.floor(age/60) + 'm ago';
  if (age < 86400) return Math.floor(age/3600) + 'h ago';
  return Math.floor(age/86400) + 'd ago';
}
let announced = new Map();
function happening() {
  const lines = [];
  for (const slot of slots.values()) {
    const row = state.status(slot.id);
    if (row) lines.push({id:slot.id,title:slot.title,status:label(row),at:row.since || state.accepted.get(slot.id)?.at});
  }
  const arrivals = pieces.map(p => {
    const e = state.accepted.get(p.id), by = creditHandle(e?.handle) || creditHandle(p.author);
    return {id:p.id,title:p.title,status: by ? 'Placed by ' + by : 'Placed · builder unrecorded', at:e?.at || state.observed.get(p.id)};
  });
  // Removals stay out of the public feed: a removed tower is simply absent and its refill arrives as a placement.
  for (const [id,event] of state.departures) {
    if (event.kind === 'removed') continue;
    if (state.live.has(id) || pieces.some(p => p.id === id) || state.accepted.has(id)) continue;
    arrivals.push({id,title:event.title || id,status:'Plot reopened',at:event.at});
  }
  arrivals.sort((a,b) => (Date.parse(b.at)||0) - (Date.parse(a.at)||0));
  lines.push(...arrivals.slice(0,5));
  const list = el('activity-list');
  const existing = new Map([...list.children].map(li => [li.dataset.id,li]));
  const next = new Map(), changes = [];
  for (const [i,line] of lines.entries()) {
    const {id,title,status,at} = line;
    next.set(id,status);
    if (announced.get(id) !== status) changes.push(title + ' · ' + status);
    let li = existing.get(id);
    if (!li) {
      li = document.createElement('li');
      li.dataset.id = id;
      const link = document.createElement('a');
      link.href = '#' + id;
      link.onclick = e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); pick(id); } };
      li.append(link,document.createElement('small'));
    }
    if (!pieces.some(p => p.id === id) && !slots.has(id)) li.firstChild.removeAttribute('href');
    else li.firstChild.href = '#' + id;
    if (li.firstChild.textContent !== title) li.firstChild.textContent = title;
    const description = [status,relative(at)].filter(Boolean).join(' · ');
    if (li.lastChild.textContent !== description) li.lastChild.textContent = description;
    if (list.children[i] !== li) list.insertBefore(li,list.children[i] || null);
    existing.delete(id);
  }
  for (const li of existing.values()) {
    li.remove();
  }
  if (!lines.length) list.append(text('li','','Waiting for the first arrival.'));
  if (changes.length) el('live-changes').textContent = changes.slice(0,5).join('. ');
  announced = next;
}

function clearInspector(title, message) {
  selected = selectedSlot = inspectorKey = null;
  el('plot-id').textContent = 'City survey';
  el('piece-title').textContent = title;
  el('credit').textContent = message;
  el('design-note').textContent = el('survey').textContent = '';
  for (const id of ['plate','claim','measures','copy-link','arrows']) el(id).hidden = true;
  el('copy-field')?.remove();
}
function liveRows() { return new Map([...slots.keys()].map(id => [id,state.status(id)])); }
function drawLive() {
  shownFrame = null;
  const ids = new Set(pieces.map(p => p.id));
  const arrivals = previousPieces ? [...ids].filter(id => !lastDrawn.has(id)) : [];
  viewer?.updateWorld(pieces,slots,liveRows(),arrivals,new Map(arrivals.map(id => [id,state.accepted.get(id)?.handle])));
  lastDrawn = ids;
  const status = countLine(pieces.map(p => p.id), state.boardRead, COUNT_WORDS, SEED_IDS, PROJECT).text +
    (state.atlas.missing ? ' · ' + state.atlas.missing + ' unavailable' : '');
  if (el('status').textContent !== status) el('status').textContent = status;
  const changed = !previousPieces || pieces.length !== previousPieces.length || pieces.some((p,i) => p !== previousPieces[i]);
  if (changed) {
    links.clear();
    el('cards').replaceChildren(...pieces.map(tile));
    previousPieces = pieces;
  }
  const id = selectedSlot || selected?.id || location.hash.slice(1);
  if (slots.has(id)) inspectSlot(slots.get(id),false);
  else if (pieces.length) {
    featured = pieces.find(p => p.id === 'p018' && p.title === 'The Split Ledger') ??
      pieces.find(p => p.id === 'p014' && p.title === 'The Lantern Loom') ?? pieces[0];
    const plot = pieces.find(p => p.id === id) || featured;
    if (changed || selected !== plot) select(plot,false);
  } else if (state.atlas.missing) {
    clearInspector('Towers unavailable','The viewer will retry the published plot files.');
  } else clearInspector('Room for the first tower','Choose an open commission to explore its plot.');
  const signature = JSON.stringify([...slots.values()].map(s => [s,label(state.status(s.id))]));
  if (signature !== slotSignature) { slotSignature = signature; showCommissions(); }
  happening();
}

let peers = [], presenceOn;
const presence = worldPresence({onChange(rows,count) {
  peers = rows;
  viewer?.setVisitors(rows);
  el('people-count').textContent = count ? count + (count === 1 ? ' person here' : ' people here') : '';
}});
function syncPresence() {
  const enabled = wanted && !document.hidden && !player.active;
  el('people').setAttribute('aria-pressed', String(wanted));
  el('people').textContent = wanted ? 'Hide visitors' : 'Show visitors';
  if (presenceOn === enabled) return;
  presenceOn = enabled;
  void presence.enable(enabled).then(ok => {
    if (!enabled || presenceOn !== enabled) return;
    if (!ok) { wanted = false; syncPresence(); }
    else if (selectedSlot || selected) sendPoint(selectedSlot || selected.id);
  });
}
el('people').onclick = () => { wanted = !wanted; syncPresence(); };
reduced.addEventListener('change', () => { wanted = !reduced.matches; syncPresence(); });

player = mountPlayer({
  getWorld: () => state.atlas && {plots:pieces},
  render(frame,end,animate) {
    const before = new Set(shownFrame?.plots.map(p => p.id));
    shownFrame = end ? {...frame,plots:pieces} : frame;
    viewer?.setReplay(true);
    if (!animate || end) viewer?.clearArrivals();
    const marks = end ? liveRows() : new Map(frame.footprints.map(r => [r.item_id,{state:'historical'}]));
    const current = shownFrame.plots;
    viewer?.updateWorld(current,end ? slots : new Map(),marks,animate && !end ? current.filter(p => !before.has(p.id)).map(p => p.id) : []);
    el('status').textContent = 'Replay · ' + (current.length + (end ? 0 : frame.footprints.length)) + ' plots';
    const plot = current.find(p => p.id === frame.last?.item.item_id) || current.at(-1);
    if (plot) select(plot,false);
    else clearInspector('City replay', frame.footprints.length ? 'An outline marks a former tower.' : 'Before the first tower.');
    syncPresence();
  },
  restore() {
    viewer?.clearArrivals();
    viewer?.setReplay(false);
    selected = selectedSlot = null;
    if (state.atlas) { lastDrawn = new Set(pieces.map(p => p.id)); drawLive(); fromHash(); }
    syncPresence();
  },
});
let opening;
async function openScene() {
  try {
    const {openModel} = await import('./main.js');
    viewer = openModel(state.atlas.world,pick,point => presence.move(point));
    viewer.setNight(document.body.classList.contains('night'));
    el('view-tools').hidden = false;
    el('scene-state').hidden = true;
    viewer.setVisitors(peers);
    if (player.active) {
      viewer.setReplay(true);
      const marks = new Map((shownFrame?.footprints ?? []).map(r => [r.item_id,{state:'historical'}]));
      viewer.updateWorld(shownFrame?.plots ?? [],new Map(),marks);
      player.update();
    } else { drawLive(); fromHash(true); }
  } catch {
    el('world').hidden = true;
    el('scene-state').textContent = '3D view unavailable on this device. Explore the towers and plots in the illustrated index.';
  }
}
const watch = watchCity({state,readAtlas,onIndexError() {
  if (state.atlas) return;
  el('status').textContent = 'Atlas unavailable';
  el('scene-state').textContent = 'Waiting for the published plot index.';
  clearInspector('Waiting for the atlas','The viewer will try the plot index again.');
},render() {
  if (!state.atlas) return;
  pieces = state.pieces();
  slots = state.slots();
  if (player.active) player.update();
  else drawLive();
  opening ??= openScene();
}});
function visibility() { watch(!document.hidden); syncPresence(); }
player.sync();
visibility();
document.addEventListener('visibilitychange',visibility);
window.addEventListener('pagehide',() => { watch(false); presenceOn = false; presence.enable(false); });
window.addEventListener('pageshow',visibility);
