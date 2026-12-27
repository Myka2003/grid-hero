// Browser acceptance test for the standalone hero page.
// Usage: node tests/grid-browser.mjs            (starts its own server)
//        node tests/grid-browser.mjs <url>      (tests an already running copy)
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {launch, waitFor} from './cdp.mjs';
import {serve} from './static-server.mjs';

const provided = process.argv[2];
const server = provided ? null : await serve();
const home = new URL(provided || server.url);
const browser = await launch();

try {
  const {evaluate, send, hooks, errors} = browser;
  const canvas = 'document.getElementById("grid")';
  const motion = () => evaluate(`document.getElementById('motion')?.getAttribute('aria-label')`);
  const signature = () => evaluate(`${canvas}?.toDataURL()`);
  const click = () => evaluate(`document.getElementById('motion').click()`);
  async function layout() {
    return evaluate(`(() => {
      const c=document.getElementById('grid'), r=c.getBoundingClientRect();
      const title=document.querySelector('h1').getBoundingClientRect();
      const button=document.getElementById('motion').getBoundingClientRect();
      return {width:r.width,height:r.height,
        noOverflow:document.documentElement.scrollWidth<=innerWidth,
        readable:title.right<=button.left && button.right<=r.width && title.top>=0 && title.bottom<=r.height};
    })()`);
  }

  await browser.open();
  await browser.viewport(1440, 420, false);
  await browser.navigate(home);
  await waitFor(async () => await motion() === 'Pause animation', 'autoplay controls');
  assert.equal(await evaluate(`document.getElementById('title').textContent`), 'Contour Field');
  assert.equal(await evaluate(`document.getElementById('caption').textContent`), 'GRID STUDY / 01');

  const start = await signature();
  await waitFor(async () => (await signature()) !== start, 'animation changes the canvas');
  await click();
  assert.equal(await motion(), 'Play animation');
  await sleep(125);
  const paused = await signature();
  await sleep(450);
  assert.equal(await signature(), paused, 'manual pause must hold the frame');
  const desktop = await layout();
  assert.ok(desktop.width > 900 && desktop.height > 300 && desktop.noOverflow && desktop.readable,
    JSON.stringify(desktop));
  await browser.shot('desktop');

  await browser.reducedMotion(true);
  await browser.viewport(390, 400, true);
  const mobileURL = new URL(home); mobileURL.searchParams.set('check', 'mobile');
  await browser.navigate(mobileURL);
  await waitFor(async () => await motion() === 'Play animation', 'reduced motion starts paused');
  await sleep(250);
  const still = await signature();
  await sleep(450);
  assert.equal(await signature(), still, 'reduced motion must be static by default');
  const mobile = await layout();
  assert.ok(mobile.width > 280 && mobile.width <= 390 && mobile.noOverflow && mobile.readable,
    JSON.stringify(mobile));
  await browser.shot('mobile');

  await click();
  assert.equal(await motion(), 'Pause animation');
  await waitFor(async () => (await signature()) !== still, 'manual play under reduced motion');

  // Offscreen hero must stop rendering. A standalone page fills the viewport, so
  // create a real scrollable condition by adding a spacer below the hero.
  await evaluate(`(() => {
    const s=document.createElement('div'); s.style.height='2000px';
    s.style.cssText+='height:2000px';
    document.querySelector('.hero').style.height = innerHeight + 'px';
    document.body.appendChild(s);
    document.documentElement.style.overflow='auto';
    document.body.style.height='auto';
  })()`);
  await evaluate(`scrollTo(0, 1400)`);
  await waitFor(async () => await evaluate(`${canvas}.getBoundingClientRect().bottom <= 0`), 'offscreen position');
  await sleep(200);
  const hidden = await signature();
  await sleep(450);
  assert.equal(await signature(), hidden, 'offscreen hero must stop rendering');
  assert.equal(await evaluate(`${canvas}.width`), 1, 'reclaim offscreen backing surfaces');
  await evaluate('scrollTo(0, 0)');
  await waitFor(async () => await evaluate(`${canvas}.width > 1`), 'restore backing surfaces');
  const back = await signature();
  await waitFor(async () => (await signature()) !== back, 'resume animation after re-entry');

  // A sparse layer with `split` must not turn its transparent ground into a solid
  // block. The channel pass paints the whole frame and then has to give the empty
  // parts back; without that step every scene with gaps washes out to white.
  await browser.reducedMotion(false);
  await browser.viewport(1440, 420, false);
  await send('Fetch.enable', {patterns: [{urlPattern: '*/scene.json'}]});
  const sparse = {
    version: 1, seed: 5,
    canvas: {width: 640, height: 200, background: '#102030', maxDpr: 1},
    motion: {autoplay: false, fps: 24, timeScale: 0},
    label: {show: false},
    layers: [{shape: 'dot', mode: 'smooth', fill: '#ff8800', size: 6, gap: 60,
      density: 100, cut: 0, ink: {colors: ['#ff8800'], by: 'field',
        wash: {melt: 0, split: 3, band: 0}}}],
  };
  hooks.request.push(params => {
    void send('Fetch.fulfillRequest', {
      requestId: params.requestId,
      responseCode: 200,
      responseHeaders: [{name: 'content-type', value: 'application/json'}],
      body: Buffer.from(JSON.stringify(sparse)).toString('base64'),
    });
  });
  const sparseURL = new URL(home); sparseURL.searchParams.set('check', 'sparse-split');
  await browser.navigate(sparseURL);
  await waitFor(async () => await evaluate(`!!document.getElementById('grid')`), 'sparse page');
  await sleep(700);
  const painted = await evaluate(`(() => {
    const c = document.getElementById('grid');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i+3] > 0) n++;
    return n / (d.length / 4);
  })()`);
  assert.ok(painted < 0.5, `split must not paint the whole layer (painted ${painted.toFixed(2)})`);
  hooks.request.length = 0;   // the invalid-scene check below needs its own answer

  // Invalid configuration: the module must log the field and leave the canvas blank.
  await browser.reducedMotion(false);
  await browser.viewport(1440, 420, false);
  await send('Fetch.enable', {patterns: [{urlPattern: '*/scene.json'}]});
  let served;
  hooks.request.push(params => {
    served = send('Fetch.fulfillRequest', {
      requestId: params.requestId,
      responseCode: 200,
      responseHeaders: [{name: 'content-type', value: 'application/json'}],
      body: Buffer.from('{"version":2}').toString('base64'),
    });
  });
  let logged = false;
  hooks.consoleError.push(line => {
    if (line.startsWith('Grid configuration: scene.version:')) logged = true;
  });
  const invalidURL = new URL(home); invalidURL.searchParams.set('check', 'invalid');
  await browser.navigate(invalidURL);
  await waitFor(() => served, 'intercepted scene response');
  await waitFor(() => logged, 'invalid configuration rejection logged');
  assert.equal(await evaluate(`document.getElementById('label').hidden`), true,
    'invalid scene must not leave a stale label');
  // The picker is offered from the failure path on purpose, so the body is not empty;
  // what must stay empty is the label the broken scene would have filled in.
  assert.equal(await evaluate(`document.getElementById('title').textContent`), '',
    'invalid scene must not leave a title');
  assert.equal(await evaluate(`document.getElementById('caption').textContent`), '',
    'invalid scene must not leave a caption');
  const unexpected = errors.filter(line => !line.startsWith('Grid configuration: scene.version:'));
  assert.deepEqual(unexpected, []);

  console.log(`PASS: desktop ${Math.round(desktop.width)}×${Math.round(desktop.height)}, ` +
    `mobile ${Math.round(mobile.width)}×${Math.round(mobile.height)}, ` +
    'autoplay, pause holds, reduced motion static, manual play, offscreen stop, sparse split stays clear, invalid scene fallback');
} finally {
  await browser.close();
  await server?.close();
}
