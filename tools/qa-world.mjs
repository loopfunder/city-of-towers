// Optional browser checks. Use an installed Playwright module and headless Chromium.
import assert from 'node:assert/strict';
import { serveViewer } from './viewer-server.mjs';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve, sep } from 'node:path';

async function checkFallback(page,url) {
  await page.route(/^https:\/\//,r=>r.abort());
  await page.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args) {
      return type.startsWith('webgl') ? null : get.call(this,type,...args);
    };
  });
  await page.goto(url+'#p021');
  await page.waitForFunction(()=>document.querySelector('#world').hidden,undefined,{polling:100});
  assert.equal(await page.locator('#piece-title').textContent(),'The ferry stair');
  assert.match(await page.locator('#claim').getAttribute('href'),/claim=p021$/);
  await page.locator('#replay-link').click();
  await page.waitForFunction(()=>document.querySelector('#replay-panel').dataset.ready==='true',undefined,{polling:100});
  await page.locator('#scrub').press('End');
  assert.match(await page.locator('#replay-date').innerText(),/dates unavailable/);
  await page.locator('#back-live').click();
  assert.equal(await page.locator('#piece-title').textContent(),'The ferry stair');
}

const args = process.argv.slice(2).filter(a => !['--fallback-only','--compact-fixture'].includes(a));
const { chromium } = await import(args[0] || 'playwright');
const root = new URL('../', import.meta.url);
const siteRoot = args[2] ? pathToFileURL(resolve(args[2]) + sep) : root;
const {server,url} = await serveViewer(siteRoot);
try {
  for (const width of [375, 1440]) {
    const browser = await chromium.launch({ headless: true, executablePath: args[1],
      args: ['--disable-gpu', '--use-gl=angle', '--use-angle=swiftshader-webgl', '--enable-unsafe-swiftshader', '--single-process', '--in-process-gpu'] });
    try {
      const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(120000);
      if (process.argv.includes('--fallback-only')) {
        await checkFallback(page,url);
        console.log(width+'px · offline and WebGL fallback passed');
        continue;
      }
      const errors = [], failedAssets = [];
      page.on('pageerror', error => errors.push(String(error)));
      page.on('response', r => { if (r.url().startsWith(url) && r.status() >= 400) failedAssets.push(r.url()); });
      const index = JSON.parse(await readFile(new URL('plots/index.json',siteRoot)));
      if (process.argv.includes('--compact-fixture')) index.plots = index.plots.filter(p => ['p001','p012'].includes(p.id));
      // Reproduce the observed board-ahead-of-Pages layout across newer catalogues.
      index.openSlots = index.openSlots.filter(slot => slot.id !== 'p040');
      const timeline = JSON.parse(await readFile(new URL('test/fixtures/live/timeline.json',root)));
      const n = index.plots.length;
      const replaced = {...JSON.parse(await readFile(new URL('plots/p001.json',siteRoot))),id:'p021',title:'Ferry lantern'};
      // A later, different tower for the same plot after the first one is removed.
      const refill = {...JSON.parse(await readFile(new URL('plots/p002.json',siteRoot))),id:'p021',title:'Ferry beacon'};
      let arrival = {piece:replaced,author:'~ada'};
      let online=false, snapshot='open', published=false, timelines=0, imports=0;
      const cursors=[];
      await page.route(/^https:\/\//,async route => {
        const u=new URL(route.request().url());
        assert.equal(route.request().method(),'GET');
        if (u.pathname === '/js/world-presence.js') {
          imports++;
          return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:
            `export function join(project,options) {
                window.testPresence = {project,moves:[],left:0};
                options.onChange({enabled:true,selfKey:'me',count:2,visitors:[
                  {key:'me',x:0,y:0},{key:'other',x:12,y:20,handle:'visitor-one'}]});
                return {active:true,move:p=>window.testPresence.moves.push(p),leave:()=>window.testPresence.left++};
              }`});
        }
        if (!online) return route.abort();
        assert.equal(u.pathname,'/api/desk');
        assert.equal(u.searchParams.get('project'),'city-of-towers');
        const action=u.searchParams.get('action');
        let data;
        if (action==='timeline') {timelines++;data=timeline;}
        else if (action==='board') data={project:{slug:'city-of-towers'},items:[
          {item_id:'p040',title:'A tower of your own design',state:'open'}]};
        else {
          assert.equal(action,'activity');
          cursors.push(u.searchParams.get('since'));
          // The feed fixture keeps the removal event; the site must not show it.
          const seq=['open','claimed','submitted','checked','agreeing','accepted','removed','released','refilled'].indexOf(snapshot);
          const kind=snapshot==='refilled' ? 'accepted' : snapshot;
          const row={item_id:'p021',title:'The ferry stair',handle:arrival.author,since:new Date().toISOString()};
          data={now:row.since,cursor:String(seq),live:['claimed','submitted','checked','agreeing'].includes(snapshot) ?
            [{...row,state:snapshot}] : [],events:seq>0?[{...row,seq,kind,at:row.since}]:[]};
        }
        return route.fulfill({json:data,headers:{'Access-Control-Allow-Origin':'*'}});
      });
      await page.route('**/plots/index.json',route => route.fulfill({json:!published ? index : {...index,
        openSlots:index.openSlots.filter(s=>s.id!=='p021'),plots:[...index.plots,
          {id:'p021',file:'plots/p021.json',title:arrival.piece.title,author:arrival.author}]}}));
      await page.route('**/plots/p021.json',route => route.fulfill({json:arrival.piece}));
      // Only the network fixture refers to the arrival. No piece is written.
      await page.route('**/thumbs/p021.svg',route=>route.fulfill({path:new URL('../thumbs/p001.svg',import.meta.url).pathname,contentType:'image/svg+xml'}));
      await page.goto(url + '#p021');
      const world=page.locator('#world'), title=page.locator('#piece-title');
      const wait=async fn=>{
        try { await page.waitForFunction(fn,undefined,{timeout:120000,polling:100}); }
        catch (error) { console.error(await page.locator('#scene-state').textContent(),errors,failedAssets);throw error; }
      };
      await wait(()=>document.querySelector('#world').dataset.built);
      assert.equal(await title.textContent(),'The ferry stair');
      assert.equal(await page.locator('#claim').getAttribute('href'),'https://loopfunder.com/help-build/city-of-towers?claim=p021');
      assert.match(await page.locator('#credit').innerText(), /starter · 5 min · light/);
      assert.deepEqual(await page.locator('#plot-markers button').evaluateAll(nodes=>nodes.map(n=>n.dataset.plot)),index.openSlots.map(s=>s.id));
      assert.equal(imports,0);
      const cards = await page.locator('.commission').evaluateAll(nodes => nodes.map(node => ({
        id:node.querySelector('h3 a').hash.slice(1), href:node.querySelector('.commission-link').href,
        tier:node.querySelector('.eyebrow').textContent, effort:node.querySelector('.effort').textContent,
      })));
      for (const slot of index.openSlots) {
        const card = cards.find(c => c.id === slot.id);
        assert.equal(card.href,'https://loopfunder.com/help-build/city-of-towers?claim='+slot.id);
        assert.match(card.tier,new RegExp(slot.detail.tier,'i'));
        assert.match(card.effort,new RegExp(slot.detail.effort.minutes+' min'));
      }
      const fullWidth=await page.evaluate(()=>document.documentElement.scrollWidth);
      assert.ok(fullWidth<=width, 'No horizontal overflow: '+fullWidth);
      // A board-only plot has no published effort estimate or commissioned picture.
      online=true;
      await page.reload();
      await wait(()=>document.querySelector('#plot-markers [data-plot=p040]'));
      console.log(width+'px · published fallback and open cards passed');
      const open = page.locator('[data-plot="p040"]');
      await page.locator('#reset').click();
      await page.locator('#slot-cards a[href="#p040"]').click();
      await open.focus();
      await open.press('Enter');
      assert.equal(await title.textContent(),'A tower of your own design');
      assert.equal(await page.locator('#credit').innerText(),'Tier unlisted · Effort unlisted');
      assert.equal(await page.locator('#claim').getAttribute('href'),'https://loopfunder.com/help-build/city-of-towers?claim=p040');
      await page.locator('#people').click();
      await wait(()=>document.querySelector('#people-count').textContent==='2 people here');
      assert.equal(await page.locator('.visitor-pin').count(),1);
      assert.equal(await page.evaluate(()=>window.testPresence.project),'city-of-towers');
      await wait(()=>window.testPresence.moves.some(p=>p.slot==='p040' && p.x===-105 && p.y===-63));
      await page.locator('#people').click();
      assert.equal(await page.locator('.visitor-pin').count(),0);
      assert.equal(await page.evaluate(()=>window.testPresence.left),1);

      // Resume visibility to trigger the same poll as a returning visitor.
      const refresh=async()=>page.evaluate(()=>{
        Object.defineProperty(document,'hidden',{configurable:true,value:true});
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.locator('#reset').click();
      snapshot='claimed';await refresh();
      const pin=page.locator('#plot-markers [data-plot=p021]');
      await wait(()=>document.querySelector('[data-plot=p021]')?.dataset.state==='claimed');
      await pin.click();
      assert.match(await page.locator('#plot-id').innerText(),/Claimed by ~ada/i);
      assert.ok(await page.locator('#claim').isHidden());
      for (const stage of ['submitted','checked','agreeing']) {
        snapshot=stage;await refresh();
        await page.waitForFunction(s=>document.querySelector('[data-plot=p021]')?.dataset.state===s,stage);
        assert.match(await page.locator('#activity-list').innerText(),/Being checked · ~ada/i);
      }
      snapshot='accepted';await refresh();
      await wait(()=>document.querySelector('#survey').textContent.includes('awaiting publication'));
      assert.equal(await world.getAttribute('data-built'),String(n));
      // Record the transient world caption at insertion, before a slow GPU
      // or automation round trip can run past its visible lifetime.
      await page.evaluate(()=>{
        window.placedCaptions=[];
        new MutationObserver(records=>{
          for (const record of records) for (const node of record.addedNodes)
            if (node.classList?.contains('arrival-caption')) window.placedCaptions.push(node.textContent);
        }).observe(document.querySelector('#plot-markers'),{childList:true});
      });
      published=true;await refresh();
      await page.waitForFunction(n=>document.querySelector('#world').dataset.built===String(n+1),n);
      assert.equal(await title.textContent(),'Ferry lantern');
      assert.match(await page.locator('#activity-list').innerText(),/Placed by ~ada/);
      assert.ok((await page.evaluate(()=>window.placedCaptions)).includes('Placed by ~ada'));
      // Removals stay out of the public feed: the tower is simply absent.
      const feed=async()=>(await page.locator('#activity-list').innerText())+' '+(await page.locator('#live-changes').textContent());
      snapshot='removed';await refresh();
      await page.waitForFunction(n=>document.querySelector('#world').dataset.built===String(n),n);
      assert.equal(await pin.count(),0);
      await wait(()=>!document.querySelector('#activity-list').innerText.includes('Ferry lantern'));
      assert.doesNotMatch(await feed(),/remov/i);
      published=false;snapshot='released';await refresh();
      await wait(()=>document.querySelector('[data-plot=p021]')?.dataset.state==='open');
      assert.doesNotMatch(await feed(),/remov/i);
      assert.ok(cursors.includes('1') && cursors.includes('5'));
      // A refill reads as a normal arrival, with no trace of the earlier removal.
      arrival={piece:refill,author:'~bea'};
      snapshot='refilled';await refresh();
      await wait(()=>document.querySelector('#survey').textContent.includes('awaiting publication') ||
        document.querySelector('#activity-list').innerText.includes('awaiting publication'));
      published=true;await refresh();
      await page.waitForFunction(n=>document.querySelector('#world').dataset.built===String(n+1),n);
      await wait(()=>document.querySelector('#activity-list').innerText.includes('Placed by ~bea'));
      assert.ok((await page.evaluate(()=>window.placedCaptions)).includes('Placed by ~bea'));
      assert.doesNotMatch(await feed(),/remov|Ferry lantern/i);
      await page.locator('#activity-list a[href="#p021"]').click();
      assert.equal(await title.textContent(),'Ferry beacon');
      assert.ok(cursors.includes('7'));
      const built=n+1;
      console.log(width+'px · presence, claim, checks, publication, withdrawal and refill passed');

      await page.locator('#replay-link').click();
      await wait(()=>document.querySelector('#replay-panel').dataset.ready==='true');
      assert.equal(await world.getAttribute('data-built'),'0');
      assert.equal(await page.locator('#play').innerText(),'Play');
      assert.match(page.url(),/replay=1/);
      const scrub=page.locator('#scrub');
      await scrub.focus();await scrub.press('ArrowRight');
      assert.equal(await world.getAttribute('data-built'),'1');
      // The timeline fixture holds a removed tower and its refill. Step through:
      // the removal is never a step, the count never drops and the refill is a placement.
      const steps=[];
      for (let i=1, last=Number(await scrub.getAttribute('max')); i<=last; i++) {
        if (i>1) await scrub.press('ArrowRight');
        steps.push({built:Number(await world.getAttribute('data-built')),caption:await page.locator('#replay-event').textContent()});
      }
      for (const [i,step] of steps.entries()) {
        assert.doesNotMatch(step.caption,/remov/i);
        if (i) assert.ok(step.built>=steps[i-1].built,'Replay count dropped at step '+(i+1));
      }
      const bare=h=>String(h).replace(/^[~@]/,'');
      for (const gone of timeline.items.filter(r=>r.removed_at)) {
        const refilled=timeline.items.filter(r=>!r.removed_at && r.item_id===gone.item_id);
        if (!refilled.some(r=>bare(r.handle)===bare(gone.handle)))
          assert.ok(!steps.some(s=>s.caption.startsWith(gone.item_id+' ') && s.caption.includes(bare(gone.handle))),
            'Removed '+gone.item_id+' appears in the replay');
        for (const r of refilled)
          assert.equal(steps.filter(s=>s.caption.startsWith(r.item_id+' placed') && s.caption.includes(bare(r.handle))).length,1);
      }
      assert.equal(steps.at(-1).built,built);
      await scrub.press('Home');
      await page.locator('[data-speed="4"]').click();
      await page.locator('#play').click();
      await page.locator('#play').click();
      await page.locator('[data-speed="16"]').click();
      await scrub.focus();await scrub.press('End');
      assert.equal(await world.getAttribute('data-built'),String(built));
      assert.match(await page.locator('#replay-count').innerText(),new RegExp(built+' plots'));
      await page.locator('#back-live').click();
      assert.ok(!page.url().includes('replay=1'));
      await page.locator('#replay-link').click();
      await wait(()=>document.querySelector('#replay-panel').dataset.ready==='true');
      assert.equal(timelines,1);
      await page.locator('#back-live').click();
      await page.locator('#cards a[href="#p001"]').click();
      assert.equal(await title.textContent(),index.plots[0].title);
      await page.goto(url+'?replay=1');
      await wait(()=>document.querySelector('#replay-panel').dataset.ready==='true' && document.querySelector('#world').dataset.built==='0');
      // Turn on motion and advance replay deliberately.
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.locator('[data-speed="16"]').click();await page.locator('#play').click();
      await wait(()=>document.querySelector('#scrub').value===document.querySelector('#scrub').max);
      assert.equal(await world.getAttribute('data-built'),String(built));
      assert.deepEqual(errors,[]);assert.deepEqual(failedAssets,[]);
      await page.emulateMedia({reducedMotion:'reduce'});
      published=false;
      await checkFallback(page,url);
      assert.deepEqual(errors,[]);
      console.log(width + 'px passed');
    } finally { await browser.close(); }
  }
} finally { server.close(); }
