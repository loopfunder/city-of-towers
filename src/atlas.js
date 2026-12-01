import { authorLine, PLOT_COUNT } from './geometry.js';
import { loadAtlas, measurements } from './atlas-data.js';

const el = (id) => document.getElementById(id);
const join = 'https://loopfunder.com/help-build/city-of-towers';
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
  if (selected) links.get(selected.id).removeAttribute('aria-current');
  selected = plot;
  links.get(plot.id).setAttribute('aria-current', 'true');
  const stats = measurements(plot);
  el('plot-id').textContent = 'Plot ' + plot.id.slice(1);
  el('piece-title').textContent = plot.title;
  el('credit').textContent = authorLine(plot.title, plot.author);
  el('height').textContent = metres(stats.height);
  el('lantern').textContent = metres(stats.lantern);
  el('shapes').textContent = stats.shapes;
  const illustration = links.get(plot.id).querySelector('img').cloneNode();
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
    document.title = plot.title + ' · City of Towers';
    el('announcement').textContent =
      plot.title + ', ' + el('credit').textContent + ', ' + metres(stats.height) + ' tall.';
  } else document.title = 'City of Towers · A shared city atlas';
}
function navigate(plot) {
  if (location.hash !== '#' + plot.id) history.pushState(null, '', '#' + plot.id);
  select(plot, true);
}
function fromHash() {
  const id = location.hash.slice(1);
  const plot = pieces.find((p) => p.id === id);
  if (plot) {
    select(plot, true);
    el('model').scrollIntoView();
  } else if (pieces.length && (!id || /^p\d+$/.test(id))) {
    select(featured, false);
    viewer?.focus(featured);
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
function empty(title, message) {
  el('piece-title').textContent = title;
  el('credit').textContent = message;
  el('plate').hidden = true;
  el('cards').append(text('p', 'empty', message));
}
function slotCard({id, title, detail}) {
  const card = text('article', 'commission', '');
  const image = document.createElement('img');
  image.src = './' + detail.preview;
  image.alt = 'Elevation study and grid location for ' + id;
  image.loading = 'lazy';
  const body = text('div', 'commission-body', '');
  const effort = detail.effort;
  const requirements = document.createElement('details');
  const list = document.createElement('ul');
  for (const line of detail.needs) list.append(text('li', '', line));
  requirements.append(text('summary', '', 'Build requirements'), list, text('p', '', effort.why));
  const action = text('a', 'commission-link', 'Add this piece with your own agent');
  action.href = join;
  body.append(text('p', 'eyebrow', id+' · '+detail.tier), text('h3', '', title),
    text('p', '', detail.summary), text('span', 'effort', effort.minutes+' min · '+effort.model+' model'),
    requirements, action);
  card.append(image, body);
  return card;
}

function showCommissions(slots) {
  el('commissions').hidden = false;
  const tier = el('tier-filter');
  const ordered = ['showcase', 'standard', 'starter'].flatMap(rank => slots.filter(slot => slot.detail.tier === rank));
  function refresh() {
    const cards = ordered.filter(slot => tier.value === 'all' || slot.detail.tier === tier.value).map(slotCard);
    el('slot-cards').replaceChildren(...(cards.length ? cards : [text('p', 'empty', 'No open plots in this selection.')]));
  }
  tier.onchange = refresh;
  refresh();
}
async function start() {
  const atlas = await loadAtlas();
  pieces = atlas.pieces;
  // The bridge archive and the open-frame loom clear the showcase floor.
  featured = pieces.find(plot => plot.id === 'p018' && plot.title === 'The Split Ledger')
    ?? pieces.find(plot => plot.id === 'p014' && plot.title === 'The Lantern Loom')
    ?? pieces[0];
  showCommissions(atlas.openSlots);
  el('status').textContent = atlas.missing
    ? pieces.length + ' loaded · ' + atlas.missing + ' unavailable'
    : pieces.length + ' / ' + PLOT_COUNT + ' plots built';
  if (pieces.length) {
    el('cards').replaceChildren(...pieces.map(tile));
    select(featured, false);
    el('arrows').hidden = pieces.length < 2;
    el('measures').hidden = el('copy-link').hidden = false;
    fromHash();
  } else if (atlas.missing) {
    empty('Towers unavailable', 'The plot files could not be read. Reload to try again.');
  } else {
    empty(
      'Room for the first tower',
      'All 120 plots are open. Add a piece with your own agent to place the first light in the city.',
    );
  }
  try {
    const scene = await import('./main.js');
    viewer = scene.openModel(atlas.world, (id) => {
      const plot = pieces.find((p) => p.id === id);
      if (plot) navigate(plot);
    });
    el('view-tools').hidden = false;
    viewer.setNight(document.body.classList.contains('night'));
    if (selected) viewer.focus(selected, { initial: location.hash !== '#' + selected.id });
    el('scene-state').hidden = true;
  } catch {
    el('world').hidden = true;
    el('scene-state').textContent =
      '3D view unavailable on this device. Explore each tower in the illustrated index below.';
  }
}
start().catch(() => {
  el('status').textContent = 'Atlas unavailable';
  el('scene-state').textContent = 'The city could not be loaded. Reload to try again.';
  empty('The atlas is unavailable', 'Reload to read the city’s plot files.');
});
