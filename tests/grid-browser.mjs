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
  assert.ok(await evaluate(`document.body.textContent.trim() === ''`), 'invalid scene leaves no text');
  const unexpected = errors.filter(line => !line.startsWith('Grid configuration: scene.version:'));
  assert.deepEqual(unexpected, []);

  console.log(`PASS: desktop ${Math.round(desktop.width)}×${Math.round(desktop.height)}, ` +
    `mobile ${Math.round(mobile.width)}×${Math.round(mobile.height)}, ` +
    'autoplay, pause holds, reduced motion static, manual play, offscreen stop, invalid scene fallback');
} finally {
  await browser.close();
  await server?.close();
}
