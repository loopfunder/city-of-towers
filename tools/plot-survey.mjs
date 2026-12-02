import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeUtf8, readBoundedFile, safeText } from './desk-check/lib/common.mjs';
import { plotPolicy } from './desk-check/lib/plot-policy.mjs';
import { structuralDistance, survey } from './desk-check/lib/survey.mjs';
import { checkPlot, LIMITS } from './desk-check/plot.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

function main(args) {
  if (args.length !== 1) {
    console.error('Usage: node tools/plot-survey.mjs <plot.json>');
    return 2;
  }

  const [file] = args;
  const itemId = basename(file, '.json');
  const { text, reason } = decodeUtf8(readBoundedFile(file, LIMITS.maxBytes, 'plot file', {
    allowEmpty: false,
    nonExecutable: true,
  }));
  if (reason) throw new Error(reason);

  const validation = checkPlot(text, { expectedId: itemId });
  if (!validation.ok) {
    for (const error of validation.errors) console.error(safeText(error));
    return 1;
  }

  const { quality, existing } = plotPolicy({
    items: join(root, 'desk', 'items'),
    catalog: join(root, 'plots'),
    itemId,
    skipName: itemId + '.json',
    text,
  });
  const profile = survey(JSON.parse(text).primitives);
  const { parts, forms, levels, sites } = profile.measures;
  let nearest;
  for (const peer of existing) {
    const distance = structuralDistance(profile, survey(peer.primitives));
    if (!nearest || distance < nearest.distance) nearest = { peer, distance };
  }

  console.log(`Local quality survey for ${itemId}`);
  console.log(`Substantial parts: ${parts} (minimum ${quality.parts})`);
  console.log(`Forms: ${forms} (minimum ${quality.forms})`);
  console.log(`Base levels: ${levels} (minimum ${quality.levels})`);
  console.log(`Plan sites: ${sites} (minimum ${quality.sites})`);
  if (nearest) {
    const minimum = Math.max(quality.distance, nearest.peer.distance);
    console.log(`Nearest structural distance: ${nearest.distance.toFixed(2)}% to ${nearest.peer.name} (minimum ${minimum}%)`);
  } else {
    console.log('Nearest structural distance: no other plots in this checkout');
  }
  console.log('Run the local desk check for the verdict.');
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error(safeText(error.message));
  process.exitCode = 1;
}
