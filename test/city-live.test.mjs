import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {setImmediate as turn} from 'node:timers/promises';
import {CityLive, watchCity, label} from '../src/live.js';
import {makeReplay} from '../src/replay.js';
import {worldPresence} from '../src/presence.js';
import {gridBounds} from '../src/geometry.js';

const fixture = name => JSON.parse(readFileSync(new URL('./fixtures/live/' + name,import.meta.url)));
const activity = fixture('p012-activity.json');
const timeline = fixture('timeline.json');
const slot = {id:'p012', title:'A tower'};
function catalog(art) {
  const pieces = art ? [{...slot,meshes:[art]}] : [];
  return {pieces,listed:new Set(pieces.map(p => p.id)),openSlots:art ? [] : [slot]};
}
function page(seq, state, kind) {
  const row = {item_id:slot.id,title:slot.title,handle:'builder',since:activity.now};
  return {cursor:String(seq),live:state ? [{...row,state}] : [], events:kind ? [{...row,seq,kind,at:activity.now}] : []};
}

test('work markers follow authoritative snapshots through checks, release and rejection', () => {
  const state = new CityLive();
  state.publish(catalog());
  for (const [seq,name] of ['claimed','submitted','checked','agreeing'].entries()) {
    state.activity(page(seq,name,name));
    assert.equal(state.status(slot.id).state,name);
    assert.match(label(state.status(slot.id)),/builder/);
    assert.equal(state.pieces().length,0);
  }
  for (const [seq,kind] of [[5,'released'],[7,'rejected']]) {
    state.activity(page(seq-1,'claimed','claimed'));
    state.activity(page(seq,null,kind));
    assert.equal(state.status(slot.id),null);
    assert.ok(state.slots().has(slot.id));
  }
});

test('recorded acceptance, removal, replacement and duplicate pages reconcile with published geometry', () => {
  const state = new CityLive();
  state.publish(catalog());
  const [accept,remove,replace] = activity.events;
  function event(e) { state.activity({...activity,cursor:String(e.seq),events:[e]}); }
  event(accept);
  assert.equal(state.status(slot.id).state,'accepted');
  assert.equal(state.pieces().length,0);
  state.publish(catalog('old art'));
  assert.equal(state.pieces().length,1);
  event(remove);
  assert.equal(state.pieces().length,0);
  event(replace);
  state.publish(catalog('old art'));
  assert.equal(state.pieces().length,0);
  state.publish(catalog('new art'));
  state.activity(activity);
  assert.deepEqual(state.pieces()[0].meshes,['new art']);
  assert.equal(state.accepted.get(slot.id).handle,replace.handle);
  const firstRead = new CityLive();
  firstRead.publish(catalog('new art'));
  firstRead.activity(activity);
  assert.equal(firstRead.pieces().length,1);
});

test('replay places the recorded former occupant as an outline, removes it, and restores only published art', () => {
  const plots = [{id:'p001'},{id:'p012'}];
  const replay = makeReplay({plots},{...timeline,items:[...timeline.items].reverse()});
  assert.equal(replay.frame(0).count,0);
  let sawRemoved = false, previous = -Infinity;
  for (let i=1;i<=replay.length;i++) {
    const f = replay.frame(i);
    if (f.date) { assert.ok(Date.parse(f.date)>=previous); previous=Date.parse(f.date); }
    if (f.last.item.item_id !== 'p012') continue;
    if (f.last.remove) { sawRemoved = true; assert.ok(!f.footprints.some(p=>p.item_id==='p012')); }
    else if (!sawRemoved) { assert.ok(f.footprints.some(p=>p.item_id==='p012')); assert.ok(!f.plots.includes(plots[1])); }
    else assert.ok(f.plots.includes(plots[1]));
  }
  assert.ok(sawRemoved);
  assert.deepEqual(replay.frame(replay.length).plots,plots);
  assert.deepEqual(replay.frame(replay.length).footprints,[]);
  assert.deepEqual(makeReplay({plots},null).frame(2).plots,plots);
  assert.ok(replay.duration<=40000 && replay.duration/replay.length<=250);
});

test('desk outage clears stale leases; index continues during backoff and cancelled reads cannot repaint', async () => {
  const state = new CityLive();
  state.activity(page(1,'claimed','claimed'));
  let time=0,indexReads=0,deskReads=0,release;
  const toggle=watchCity({state,now:()=>time,render(){},
    readDesk:async()=>{deskReads++; throw Error('offline');},
    readAtlas:async()=>{indexReads++; if(indexReads===3) await new Promise(r=>release=r);return catalog(indexReads===1 ? null : 'new');}});
  toggle(true); await turn(); toggle(false);
  assert.equal(state.live.size,0);
  const requests=deskReads;
  time+=15000; toggle(true); await turn(); toggle(false);
  assert.equal(deskReads,requests);
  assert.equal(state.pieces().length,1);
  assert.ok(state.observed.has(slot.id));
  time+=15000; toggle(true); await turn(); toggle(false);
  const last=state.atlas;
  release(); await turn(); assert.equal(state.atlas,last);
});

test('presence filters self, unsafe labels and coordinates; caps peers and moves, ignores callbacks after leave', async () => {
  let callback, moved=[],changes=[],left=0,time=0;
  const channel={move:p=>moved.push(p),leave:()=>left++};
  const presence=worldPresence({now:()=>time,onChange:(...args)=>changes.push(args),
    load:async()=>({join:async(slug,opts)=>{assert.equal(slug,'city-of-towers');callback=opts.onChange;return channel;}})});
  await presence.enable(true);
  callback({enabled:true,count:63,selfKey:'self',visitors:[{key:'self',x:0,y:0},
    {x:Infinity,y:0},...Array.from({length:65},()=>({x:1e9,y:-1e9,handle:'<unsafe>',slot:'bad'}))]});
  const [peers,count]=changes.at(-1);
  assert.equal(count,63);assert.equal(peers.length,50);
  assert.deepEqual(peers[0],{x:gridBounds().maxX,y:gridBounds().minZ,handle:'a visitor'});
  presence.move({x:2,y:3,slot:'p021'}); time=100; presence.move({x:3,y:4});
  time=200;presence.move({x:4,y:5}); assert.equal(moved.length,2);
  await presence.enable(false);callback({enabled:true,visitors:[]});
  assert.equal(left,1);assert.deepEqual(changes.at(-1),[[],0]);
});

test('a removal followed by a new acceptance can span an empty Pages deployment', () => {
  const state = new CityLive();
  state.publish(catalog('former'));
  const [accept, remove, replacement] = activity.events;
  const apply = e => state.activity({...activity,events:[e],cursor:String(e.seq)});
  apply(accept); apply(remove); apply(replacement);
  state.publish(catalog());
  assert.equal(state.status(slot.id).state,'accepted');
  state.publish(catalog('replacement'));
  assert.equal(state.pieces()[0].meshes[0],'replacement');
});

test('unavailable presence fails silently and a join finished after disabling leaves once', async () => {
  const missing=worldPresence({load:async()=>{throw Error('missing');},onChange(){}});
  assert.equal(await missing.enable(true),false);
  let finish, leaves=0;
  const delayed=worldPresence({load:async()=>({join:()=>new Promise(r=>finish=r)}),onChange(){}});
  const joining=delayed.enable(true);
  await turn();
  const leaving=delayed.enable(false);
  finish({active:true,move(){},leave(){leaves++;}});
  assert.equal(await joining,false);
  await leaving;
  assert.equal(leaves,1);
});

test('published commission details survive a sparse board row and board-only slots keep missing estimates', () => {
  const ferry = {id:'p021',title:'The ferry stair',detail:{tier:'starter',effort:{minutes:5,model:'light'}}};
  const state = new CityLive();
  state.publish({pieces:[],listed:new Set(),openSlots:[ferry]});
  state.board = new Map([
    ['p021',{item_id:'p021',title:ferry.title,state:'open',points:1}],
    ['p040',{item_id:'p040',title:'A tower of your own design',state:'open',points:20}],
  ]);
  assert.equal(state.slots().get('p021').detail,ferry.detail);
  assert.equal(state.slots().get('p040').detail,undefined);
  const detail={tier:'standard',effort:{minutes:10,model:'standard'}};
  state.publish({pieces:[],listed:new Set(),openSlots:[ferry,{id:'p040',title:'A tower of your own design',detail}]});
  assert.deepEqual(state.slots().get('p040').detail,detail);
});
