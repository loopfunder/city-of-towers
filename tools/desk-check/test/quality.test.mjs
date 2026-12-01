import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { survey, structuralDistance } from '../lib/survey.mjs';
import { runTemplateCheck } from '../template-check.mjs';

const seedText = readFileSync(new URL('../../../plots/p001.json', import.meta.url), 'utf8');
const seed = JSON.parse(seedText);

test('horizontal rotation, reflection, scale, paint and a resized roof preserve the architectural family', () => {
  const altered = structuredClone(seed.primitives);
  for (const p of altered) {
    const [x,y,z] = p.position;
    p.position = [2+z*0.8, y*0.8, 1+x*0.8];
    p.size = p.size.map(n => n*0.8);
    p.color = '#ffffff';
  }
  altered.find(p=>p.shape === 'cone').size[0] += 1;
  assert.ok(structuralDistance(survey(seed.primitives), survey(altered)) < 12);
});

test('repetition and sub-metre pinheads do not earn new architectural parts', () => {
  const initial = survey(seed.primitives);
  const fillers = [seed.primitives[0], { shape:'box', size:[0.1,0.5,0.1], position:[12,25,12] }];
  const padded = survey([...seed.primitives,...fillers]);
  assert.deepEqual(padded.measures,initial.measures);
});

test('only publication of the exact archived bytes can use historical limits', async t => {
  const root = mkdtempSync(join(tmpdir(), 'survey-archive-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'desk/items'),{recursive:true});
  mkdirSync(join(root,'plots'));
  const text = JSON.stringify({...seed, id:'p021'});
  const { createHash } = await import('node:crypto');
  const sha = createHash('sha256').update(text).digest('hex');
  writeFileSync(join(root,'desk/legacy.json'), JSON.stringify({p021:sha}));
  writeFileSync(join(root,'desk/items/p021.json'),JSON.stringify({item_id:'p021',spec:{quality:{parts:63,forms:20,levels:10,sites:8,distance:22}}}));
  const data = {root,itemId:'p021',path:'plots/p021.json',text};
  assert.equal((await runTemplateCheck(data)).accepted,false);
  assert.equal((await runTemplateCheck({...data,published:true})).accepted,true);
  assert.equal((await runTemplateCheck({...data,published:true,text:text+' '})).accepted,false);
});

test('a buried detail or a hairline rod cannot supply the missing craft', () => {
  const initial = survey(seed.primitives).measures;
  const buried = { shape:'box', size:[3,4,2], position:[1,4,0], rotation_y:25 };
  const rod = { shape:'cylinder', size:[0.1,0.1,7], position:[12,4,0] };
  assert.deepEqual(survey([...seed.primitives,buried,rod]).measures,initial);
});

test('each reserved example clears its actual tier against the other reserved examples', async () => {
  const { checkPlot } = await import('../plot.mjs');
  const { shapeFingerprint } = await import('../lib/fingerprint.mjs');
  const records = JSON.parse(readFileSync(new URL('../../../desk/seed-specs.json',import.meta.url)));
  const seeds = Object.keys(records).map(id=>JSON.parse(readFileSync(new URL('../../../plots/'+id+'.json',import.meta.url))));
  for (const example of seeds) {
    const existing = seeds.filter(p=>p!==example).map(p=>({name:p.id+'.json',fingerprint:shapeFingerprint(p),primitives:p.primitives,distance:records[p.id].quality.distance}));
    const result = checkPlot(JSON.stringify(example),{expectedId:example.id,existing,quality:records[example.id].quality});
    assert.ok(result.ok, result.errors.join('\n'));
  }
});

test('a missing item cannot submit and a stronger neighbor retains its required distance', async t => {
  const { checkPlot } = await import('../plot.mjs');
  const { loadFingerprints } = await import('../lib/fingerprint.mjs');
  const root = mkdtempSync(join(tmpdir(),'tower-spec-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'desk/items'),{recursive:true});
  mkdirSync(join(root,'plots'));
  writeFileSync(join(root,'desk/legacy.json'),'{}');
  writeFileSync(join(root,'desk/seed-specs.json'),'{}');
  const changed = structuredClone(seed);
  changed.id = 'p021';
  for (const p of changed.primitives.slice(18,21)) p.shape = 'prism';
  const text = JSON.stringify(changed);
  const data = {root,itemId:'p021',path:'plots/p021.json',text};
  await assert.rejects(()=>runTemplateCheck(data),/trusted parts limit/);
  const quality = {parts:1,forms:1,levels:1,sites:1,distance:1};
  writeFileSync(join(root,'plots/p001.json'),seedText);
  const existing = loadFingerprints(join(root,'plots'));
  assert.equal(checkPlot(text,{existing,quality}).ok,true);
  for (const [id,dist] of [['p021',1],['p001',25]]) {
    writeFileSync(join(root,'desk/items',id+'.json'),JSON.stringify({item_id:id,spec:{quality:{...quality,distance:dist}}}));
  }
  const checked = await runTemplateCheck(data);
  assert.equal(checked.accepted,false);
  assert.match(checked.reason,/p001.json.*needs 25%/);
});
