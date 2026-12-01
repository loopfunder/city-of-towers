import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readBaseJson } from './common.mjs';
import { loadFingerprints } from './fingerprint.mjs';

const maxima = { parts:64, forms:64, levels:51, sites:64, distance:100 };
export function readQuality(items, id) {
  if (!/^p(?:00[1-9]|0[1-9]\d|1[01]\d|120)$/.test(id)) throw new Error('invalid plot id');
  const file = join(items, id+'.json');
  let limits;
  if (existsSync(file)) {
    const item = readBaseJson(file, { unsignedIntegers:false });
    if (item.item_id === id) limits = item.spec?.quality;
  } else {
    limits = readBaseJson(join(dirname(items),'seed-specs.json'))[id]?.quality;
  }
  for (const [key,max] of Object.entries(maxima)) {
    if (!Number.isInteger(limits?.[key]) || limits[key]<1 || limits[key]>max)
      throw new Error('missing or invalid trusted '+key+' limit for '+id);
  }
  return limits;
}

export function plotPolicy({ items, catalog, itemId, skipName, text, published=false }) {
  const existing = loadFingerprints(catalog, {skipName});
  const archive = readBaseJson(join(dirname(items),'legacy.json'));
  const old = published && archive[itemId] === createHash('sha256').update(text).digest('hex');
  if (old) return { existing }; // Still apply the original exact-geometry and format checks.
  const quality = readQuality(items,itemId);
  for (const peer of existing) {
    const id = peer.name.slice(0,4);
    peer.distance = archive[id] === peer.digest ? 0 : readQuality(items,id).distance;
  }
  return { existing, quality };
}
