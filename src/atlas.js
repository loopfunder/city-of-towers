import { authorLine, PLOT_COUNT } from './geometry.js';
import { loadAtlas, measurements } from './atlas-data.js';
import { elevation } from './elevation.js';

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
  selected;
const plates = new Map(),
  links = new Map();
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
  const plate = elevation(plot);
  plates.set(plot.id, plate);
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
  const plate = plates.get(plot.id);
  const copy = plate.cloneNode();
  copy.getContext('2d').drawImage(plate, 0, 0);
  el('plate').replaceChildren(copy);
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
    select(pieces[0], false);
    viewer?.reset();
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
async function start() {
  const atlas = await loadAtlas();
  pieces = atlas.pieces;
  el('status').textContent = atlas.missing
    ? pieces.length + ' loaded · ' + atlas.missing + ' unavailable'
    : pieces.length + ' / ' + PLOT_COUNT + ' plots built';
  if (pieces.length) {
    el('cards').replaceChildren(...pieces.map(tile));
    select(pieces[0], false);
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
    if (selected && location.hash === '#' + selected.id) viewer.focus(selected);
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
