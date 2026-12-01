// Headless capture of the real player. Requires existing Playwright, Chromium and ffmpeg.
import {mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join, resolve} from 'node:path';
import {serveViewer} from './viewer-server.mjs';

if (process.argv.includes('--help')) {
  console.log('node tools/make-replay.mjs [Playwright module] [Chromium executable] [output directory] [saved timeline JSON]\nUses local Pages assets and the public timeline. Default output: shots/');
  process.exit(0);
}
const {chromium} = await import(process.argv[2] || 'playwright');
const out = resolve(process.argv[4] || 'shots');
const history = process.argv[5] ? JSON.parse(await readFile(process.argv[5],'utf8')) : null;
if (history && (history.project !== 'city-of-towers' || !Array.isArray(history.items))) throw Error('Invalid saved timeline');
await mkdir(out,{recursive:true});
const stage = await mkdtemp(join(out,'.city-replay-'));
let browser, server;
try {
  const site = await serveViewer();
  server = site.server;
  browser = await chromium.launch({headless:true,executablePath:process.argv[3],
    args:['--single-process','--in-process-gpu','--disable-gpu','--use-gl=angle','--use-angle=swiftshader-webgl','--enable-unsafe-swiftshader']});
  const page = await browser.newPage({viewport:{width:1280,height:1000},reducedMotion:'reduce'});
  page.setDefaultTimeout(120000);
  // Capture only needs the read-only history; never join presence while recording.
  await page.route(/^https:\/\//,route=>{
    const url = new URL(route.request().url());
    if (route.request().method() === 'GET' && url.origin === 'https://loopfunder.com' &&
      url.pathname === '/api/desk' && url.searchParams.get('action') === 'timeline') {
      if (history) return route.fulfill({json:history,headers:{'Access-Control-Allow-Origin':'*'}});
      return route.continue();
    }
    return route.abort();
  });
  await page.goto(site.url+'?replay=1#model');
  await page.waitForFunction(()=>document.querySelector('#replay-panel').dataset.ready==='true' &&
    document.querySelector('#world').dataset.built==='0');
  console.log('City replay ready');
  const scrub=page.locator('#scrub'), model=page.locator('#model');
  const max=Number(await scrub.getAttribute('max'));
  if (!max) throw Error('No published plots to record');
  const duration=Math.min(40,max*.25), samples=Math.min(max,Math.ceil(duration*24));
  const manifest=[];
  for (let i=0;i<=samples;i++) {
    await scrub.evaluate(async (range,step)=>{
      range.value=String(step);range.dispatchEvent(new Event('input'));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    },Math.round(i*max/samples));
    const name=i===samples ? 'replay.jpg' : String(i).padStart(5,'0')+'.jpg';
    await model.screenshot({path:join(stage,name),type:'jpeg',quality:90});
    manifest.push("file '"+name+"'",'duration '+(i===samples ? 1.5 : duration/samples+(i===0?.5:0)));
    if (i===samples) manifest.push("file 'replay.jpg'");
  }
  await writeFile(join(stage,'frames.txt'),manifest.join('\n')+'\n');
  // Inspector height varies with the tower, so normalize every frame before encoding.
  const encoder=spawn('ffmpeg',['-nostdin','-loglevel','error','-f','concat','-i',join(stage,'frames.txt'),
    '-vf','scale=1200:900:force_original_aspect_ratio=decrease,pad=1200:900:(ow-iw)/2:(oh-ih)/2:color=0xf7f4eb',
    '-r','24','-c:v','libvpx-vp9','-threads','2','-deadline','realtime','-cpu-used','6','-pix_fmt','yuv420p','-crf','34','-b:v','0',join(stage,'replay.webm')],{stdio:'inherit'});
  if ((await once(encoder,'close'))[0]!==0) throw Error('Encoder failed');
  for (const name of ['replay.jpg','replay.webm']) await rename(join(stage,name),join(out,name.replace('replay','city-history')));
  console.log('Rendered '+max+' steps to '+out);
} finally {
  await browser?.close();
  server?.close();
  await rm(stage,{recursive:true,force:true});
}
