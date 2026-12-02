// Render checked geometry with the browser's projection and a per-pixel depth buffer.
// A small RGB plate inside SVG keeps even a 64-sphere plot under the asset budget.
import { deflateSync } from 'node:zlib';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectedFaces } from '../src/elevation.js';
import { plotCenter, plotToMeshes, COLUMNS } from '../src/geometry.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const escapeXml = (text) =>
  String(text).replace(
    /[<>&"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c],
  );
const xml = (title, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 152" role="img"><title>${escapeXml(title)}</title><rect width="240" height="152" fill="#eeede1"/>${content}</svg>\n`;

function chunk(name, data) {
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length);
  chunk.write(name, 4);
  data.copy(chunk, 8);
  let crc = -1;
  for (const byte of chunk.subarray(4, -4)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  chunk.writeUInt32BE(~crc >>> 0, chunk.length - 4);
  return chunk;
}

function raster(faces, width, height) {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const { points } of faces)
    for (const [x, y] of points) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  const scale = Math.min(
    (width * 0.94) / (x1 - x0),
    (height * 0.92) / (y1 - y0),
  );
  const project = ([x, y, z]) => [
    (x - (x0 + x1) / 2) * scale + width / 2,
    (y - y1) * scale + height * 0.96,
    z,
  ];
  const stride = width * 3 + 1;
  const pixels = Buffer.alloc(height * stride);
  const depth = new Float32Array(width * height).fill(-Infinity);
  for (let y = 0; y < height; y++) {
    pixels.fill(Buffer.from([238, 237, 225]), y * stride + 1, (y + 1) * stride);
  }
  for (const { points, color, tone } of faces) {
    const rgb = [1, 3, 5].map((i) =>
      Math.min(255, Math.round(parseInt(color.slice(i, i + 2), 16) * (1 - tone))),
    );
    const vertices = points.map(project);
    for (let i = 1; i + 1 < vertices.length; i++) {
      const [a, b, c] = [vertices[0], vertices[i], vertices[i + 1]];
      const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
      if (Math.abs(det) < 1e-8) continue;
      const xmin = Math.floor(Math.min(a[0], b[0], c[0])),
        xmax = Math.ceil(Math.max(a[0], b[0], c[0]));
      const ymin = Math.floor(Math.min(a[1], b[1], c[1])),
        ymax = Math.ceil(Math.max(a[1], b[1], c[1]));
      for (let y = ymin; y <= ymax; y++)
        for (let x = xmin; x <= xmax; x++) {
          const u =
            ((b[1] - c[1]) * (x + 0.5 - c[0]) +
              (c[0] - b[0]) * (y + 0.5 - c[1])) /
            det;
          const v =
            ((c[1] - a[1]) * (x + 0.5 - c[0]) +
              (a[0] - c[0]) * (y + 0.5 - c[1])) /
            det;
          const w = 1 - u - v;
          if (Math.min(u, v, w) < 0) continue;
          const z = u * a[2] + v * b[2] + w * c[2];
          const k = y * width + x;
          if (z < depth[k]) continue;
          depth[k] = z;
          pixels.set(rgb, y * stride + 1 + x * 3);
        }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function acceptedPlate(plot) {
  const faces = projectedFaces({
    center: plotCenter(plot.id),
    meshes: plotToMeshes(plot),
  });
  for (const width of [360, 240, 160, 80]) {
    const png = raster(faces, width, Math.round((width * 152) / 240));
    const svg = xml(
      plot.title,
      `<image width="240" height="152" href="data:image/png;base64,${png.toString('base64')}"/>`,
    );
    if (Buffer.byteLength(svg) < 20000) return svg;
  }
  throw Error('Plate exceeds 20 KB for ' + plot.id);
}

// Front elevations in survey coordinates, ordered by commission number.
// The low working buildings are part of each study as well as its crown.
const studies = [
  'M18 97V91H30V39H26V25H28L40 8L52 25H54V39H50V91H62V97Z M40 26a5 5 0 1 0 .1 0',
  'M7 97L12 87H24L34 34H31V23H34L40 15L46 23H50V34H47L55 91H64L73 97Z M47 65H28 M30 52H44 M57 91V77L65 70L73 77V94',
  'M5 97V72L19 60L34 72V97Z M35 97V69H49V97 M17 64V96 M54 97L56 19H68L71 97Z M54 23H70',
  'M5 95H73 M9 80Q40 102 69 80Z M25 76Q40 87 55 76Z M38 77V31H33V20L40 12L47 20V31H42V77',
  'M14 97H65L51 47H59L41 28L24 47H30Z M36 48L8 23L12 18L41 43L65 14L71 19L46 48L73 72L68 79L41 53L17 82L11 77Z',
  'M3 68L23 51L43 68Z M8 69V92H37V69 M51 96V25H70V96 M48 25L61 13L73 25Z M55 41Q60 21 66 41Z',
  'M12 96V74H8V70H15V47Q41 5 65 47V70H72V74H66V96Z M15 48H65 M22 57H59',
  'M15 96V77H3L23 64V51H11L29 40V31H20L39 12L59 31H50V40L69 51H56V64L77 77H63V96Z',
  'M6 96V86H14V79H24V26H30V79H51V19H57V91H69V96Z M29 35H51 M40 36V60 M35 61H45V69H35Z',
  'M7 97V70L22 60L39 70V97Z M29 64V35H36V68 M45 97V17H53V97Z M58 97V44H67V97Z',
  'M13 97L21 31H17L38 14L62 31H57L68 97H60L53 36H27L21 97Z M39 31V54 M28 59L40 52L53 59L40 66Z',
  'M27 93V26H23L39 12L56 26H51V93Z M17 84L57 71 M20 68L55 55 M22 51L54 40',
  'M7 89V48H2L21 35H64L75 48H69V67H59V96H53V67H22V96H16V67H7Z M14 53H61V61H14Z',
  'M35 94V53Q11 39 17 19Q26 24 33 39Q28 16 39 9Q51 25 44 41Q53 21 64 21Q60 45 43 54V94Z',
  'M9 96V24H30V96Z M49 96V15H69V96Z M30 47H49V59H30Z',
  'M5 96V88H12V63H19V88H24V44H31V88H36V27H44V88H49V14H57V88H64V54H71V96Z',
  'M5 96V70H30V95 M34 96V39L49 21L64 39V96H59V42H40V96Z M49 41V62 M43 62H55V70H43Z',
  'M4 97V82H14V73H23V64H32V55H42V31H39V23H53V31H50V84H72V96Z M54 78L61 68L72 78Z',
  'M6 96V81Q13 74 21 81V70Q29 62 37 70V58Q45 50 53 58L56 21H66L70 96Z M12 94V87Q15 81 18 87V94 M28 94V79Q32 73 35 79V94',
  'M4 96V64H31V95H26V69H9V96 M31 96V32L49 16L67 32V96H61V39H38V96Z M49 35V46 M40 62Q40 51 45 49H53Q57 52 59 62Z',
  'M8 29Q40 60 71 29Z M35 49V93H45V49 M61 40V73H70V80 M51 96V81H75V96Z',
  'M7 96L36 52L41 57L15 96Z M36 95V27H61V95H56V34H43V95Z M60 48H71V62H60 M21 89H69',
  'M8 96V34H24V96Z M50 96V23H69V96Z M24 49H50V60H24Z M30 92Q34 79 38 92Z',
  'M8 97L26 61H19V41L39 32L61 41V61H53L68 97H61L47 63H32L16 97Z M23 48H57V53H23Z',
  'M5 96V66L22 58L39 66V96Z M40 96L45 26H62L67 96Z M41 27H66V20H42Z M10 79H25L19 94H6Z',
  'M4 67L36 52H70V62H40L4 78Z M10 76V95H15V73 M58 62V94H64V62 M30 51V27L41 20L52 27V52',
  'M5 96V80L19 70L32 80V96Z M42 95L48 19H52L57 95Z M33 35H67L65 40H33Z M46 22L56 14L65 22L55 30Z',
  'M5 96V72L19 62L33 72V96Z M37 96V21H65V96H60V28H42V96Z M42 39H60V44H42Z M42 60H60V65H42Z',
  'M17 96V84H25V66H32V48H38V17H42V46H50V66H57V85H65V96Z M23 32H56L64 26V37L55 32 M29 49H51',
  'M5 96V74L20 62L36 74V96Z M43 96L48 22H59L64 96Z M45 24H62V18H45Z M8 88H30',
  'M14 96V79H9V61H23V44H19V26H36L40 14L45 26H55V44H62V62H54V80H65V96Z M31 35V75 M44 34V87',
  'M6 93V80H24V36H31V60H46V23H54V76H70V93Z M31 64H46V70H31Z M53 80H63V85H70V90',
  'M10 43L39 22L67 43Z M18 44H60V62H65V66H46L55 96H49L40 71L32 96H25L34 66H13V62H18Z M24 52H28 M36 52H40 M48 52H52',
  'M6 96V59L15 53L24 59V96Z M25 96V43L36 35L47 43V96Z M49 96V52H66V96Z M34 35V25H66V51 M8 75H23',
  'M4 96V83Q18 46 41 78V96Z M49 96V36H45L59 18L73 36H69V96Z M40 91H43V85H46V79H50',
  'M7 96V86H16V77H25V68H35V59H45V34L57 18L69 34V96Z M57 37a5 5 0 1 0 .1 0 M19 88H25 M29 79H36',
];

export function slotPlate(item) {
  const number = Number(item.item_id.slice(1)) - 1;
  const row = Math.floor(number / COLUMNS),
    col = number % COLUMNS;
  const outline =
    studies[number - 3] ?? 'M15 96V73H25V45H30V25H48V45H54V74H64V96Z';
  const tier = item.detail.tier;
  return xml(
    item.title + ' · ' + item.item_id + ' · ' + tier,
    `
    <defs><pattern id="grid" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#b8c6b7"/></pattern></defs>
    <g font-family="monospace" fill="#294b41"><text x="14" y="25" font-size="17">${escapeXml(item.item_id)}</text>
    <rect x="15" y="40" width="60" height="50" fill="url(#grid)"/><rect x="${15 + col * 5}" y="${40 + row * 5}" width="5" height="5" fill="#924318"/>
    <text x="14" y="110" font-size="12">R${row + 1} · C${col + 1}</text><text x="14" y="134" font-size="16">${escapeXml(tier)}</text></g>
    <g transform="translate(90 4) scale(1.38)" stroke="#3f6558" stroke-width="1.3" stroke-linejoin="round"><path d="${outline}" fill="#d6dfcf"/>
    <path d="M1 97H82" stroke="#738777"/></g>`,
  );
}

export function readItems(root = ROOT) {
  const dir = join(root, 'desk/items');
  return readdirSync(dir)
    .filter((name) => /^p\d{3}\.json$/.test(name))
    .sort()
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')));
}

export function writeThumbnails(plots, items, dir, check = false) {
  if (!check) mkdirSync(dir, { recursive: true });
  const wanted = new Set();
  function emit(file, data) {
    wanted.add(file);
    let previous;
    try {
      previous = readFileSync(join(dir, file), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (previous === data) return;
    if (check) throw Error('Outdated thumbnail ' + file);
    writeFileSync(join(dir, file), data);
  }
  const plates = new Map();
  for (const plot of plots) {
    const svg = acceptedPlate(plot);
    plates.set(plot.id, svg);
    emit(plot.id + '.svg', svg);
  }
  for (const item of items) {
    emit(
      'slot-' + item.item_id + '.svg',
      plates.get(item.item_id) ?? slotPlate(item),
    );
  }
  for (const name of readdirSync(dir)) {
    if (!/^(?:slot-)?p\d{3}\.svg$/.test(name) || wanted.has(name)) continue;
    if (check) throw Error('Obsolete thumbnail ' + name);
    unlinkSync(join(dir, name));
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const dir = join(ROOT, 'plots');
  const plots = readdirSync(dir)
    .filter((name) => /^p\d{3}\.json$/.test(name))
    .map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')));
  writeThumbnails(
    plots,
    readItems(),
    join(ROOT, 'thumbs'),
    process.argv.includes('--check'),
  );
}
