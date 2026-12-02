import { desk, project } from './live.js';
import { creditHandle } from './geometry.js';
import { makeReplay } from './replay.js';

const $ = (id) => document.getElementById(id);
const dateFormat = new Intl.DateTimeFormat('en', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function mountPlayer({ getWorld, render, restore }) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const scrub = $('scrub'),
    play = $('play');
  let active = false,
    playing = false,
    speed = 1,
    position = 0,
    clock = 0;
  let request,
    replay,
    source,
    epoch = 0,
    timer,
    lastTick;
  function pause() {
    playing = false;
    cancelAnimationFrame(timer);
    play.textContent = replay && position === replay.length ? 'Play again' : 'Play';
    if (active && replay) $('announcement').textContent = scrub.getAttribute('aria-valuetext');
  }
  function seek(value, animate = false) {
    position = value;
    scrub.value = value;
    const frame = replay.frame(value);
    const { last } = frame;
    const count = value === replay.length ? getWorld().plots.length : frame.count;
    $('replay-count').textContent = count + (count === 1 ? ' plot' : ' plots');
    $('replay-date').textContent = frame.date
      ? dateFormat.format(new Date(frame.date)) + ' UTC'
      : source?.items?.length && !value
        ? 'Before the first placement'
        : 'Published order · dates unavailable';
    const by = creditHandle(last?.item.handle);
    let caption = last
      ? last.item.item_id + (last.remove ? ' removed' : (by ? ' placed by ' + by : ' placed'))
      : 'The empty world';
    if (value === replay.length) caption = replay.truncated ? 'Present day · partial history' : 'Present day';
    $('replay-event').textContent = caption;
    scrub.setAttribute(
      'aria-valuetext',
      [caption, $('replay-date').textContent, $('replay-count').textContent].join(', '),
    );
    render(frame, value === replay.length, animate);
  }
  function tick(t) {
    if (!playing) return;
    if (lastTick !== null) clock = Math.min(replay.duration, clock + (t - lastTick) * speed);
    lastTick = t;
    const next = Math.min(replay.length, Math.floor((clock * replay.length) / replay.duration));
    if (next !== position) seek(next, true);
    if (next === replay.length) pause();
    else timer = requestAnimationFrame(tick);
  }
  function start() {
    if (!replay?.length) return;
    if (position === replay.length) seek(0);
    clock = (position * replay.duration) / replay.length;
    playing = true;
    lastTick = null;
    play.textContent = 'Pause';
    timer = requestAnimationFrame(tick);
  }
  function prepare() {
    if (!active || replay || source === undefined || !getWorld()) return;
    replay = makeReplay(getWorld(), source);
    scrub.max = replay.length;
    scrub.disabled = play.disabled = !replay.length;
    seek(0);
    $('replay-panel').dataset.ready = 'true';
    if (!reduced.matches && !document.hidden) start();
  }
  async function mode(enabled, focus = false) {
    if (enabled === active) return;
    active = enabled;
    const run = ++epoch;
    pause();
    replay = null;
    delete $('replay-panel').dataset.ready;
    $('happening').hidden = enabled;
    $('status').setAttribute('aria-live', enabled ? 'off' : 'polite');
    $('replay-panel').hidden = !enabled;
    $('replay-link').hidden = enabled;
    $('back-live').hidden = !enabled;
    if (focus) $(enabled ? 'back-live' : 'replay-link').focus();
    document.body.classList.toggle('replaying', enabled);
    if (!enabled) {
      restore();
      return;
    }
    scrub.disabled = play.disabled = true;
    $('replay-date').textContent = 'Opening history…';
    $('replay-count').textContent = $('replay-event').textContent = '';
    if (getWorld()) render({ plots: [], footprints: [], count: 0 }, false, false);
    request ??= desk('timeline').then(data => data.project === project && Array.isArray(data.items) ? data : null).catch(() => null);
    source = await request;
    if (run === epoch) prepare();
  }
  function change(enabled) {
    const url = new URL(location.href);
    if (enabled) url.searchParams.set('replay', '1');
    else url.searchParams.delete('replay');
    history.pushState(null, '', url);
    mode(enabled, true);
  }
  $('replay-link').onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    change(true);
  };
  $('back-live').onclick = () => change(false);
  scrub.oninput = () => {
    seek(scrub.valueAsNumber);
    pause();
  };
  play.onclick = () => (playing ? pause() : start());
  const speeds = [...document.querySelectorAll('[data-speed]')];
  for (const b of speeds)
    b.onclick = () => {
      speed = Number(b.dataset.speed);
      for (const other of speeds) other.setAttribute('aria-pressed', String(other === b));
    };
  const sync = () => mode(new URLSearchParams(location.search).get('replay') === '1');
  addEventListener('popstate', sync);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  reduced.addEventListener('change', () => {
    if (reduced.matches) pause();
  });
  return {
    get active() {
      return active;
    },
    sync,
    update() {
      if (replay && position === replay.length) seek(position);
      else prepare();
    },
  };
}
