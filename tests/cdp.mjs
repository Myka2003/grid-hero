// Minimal Chrome DevTools Protocol driver used by the browser tests.
// No dependencies: Node's built-in WebSocket talks to headless Chromium.
import {spawn} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile, mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {once} from 'node:events';

export async function waitFor(fn, label, timeout = 8000) {
  const deadline = performance.now() + timeout;
  do {
    const result = await fn();
    if (result) return result;
    await sleep(75);
  } while (performance.now() < deadline);
  throw new Error(`Timed out: ${label}`);
}

export async function launch() {
  const profile = await mkdtemp(join(tmpdir(), 'grid-cdp-'));
  const args = ['--headless', '--disable-gpu', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, '--no-proxy-server', 'about:blank'];
  if (process.env.CHROMIUM_NO_SANDBOX === '1') args.unshift('--no-sandbox');
  const browser = spawn(process.env.CHROMIUM || 'chromium', args, {stdio: 'ignore'});
  const exited = once(browser, 'exit');

  const port = await waitFor(async () => {
    try { return Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }, 'Chromium debug port');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');

  let id = 0;
  const pending = new Map();
  const errors = [];
  const hooks = {consoleError: [], request: []};

  socket.addEventListener('message', ({data}) => {
    const msg = JSON.parse(data);
    if (msg.id && pending.has(msg.id)) {
      const {resolve, reject, timer} = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      const line = msg.params.args.map(a => String(a.value ?? a.description ?? '')).join(' ');
      errors.push(line);
      for (const hook of hooks.consoleError) hook(line);
    } else if (msg.method === 'Fetch.requestPaused') {
      for (const hook of hooks.request) hook(msg.params);
    }
  });

  function send(method, params = {}, timeout = 5000) {
    return new Promise((resolve, reject) => {
      const key = ++id;
      const timer = setTimeout(() => {
        pending.delete(key);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeout);
      pending.set(key, {resolve, reject, timer});
      socket.send(JSON.stringify({id: key, method, params}));
    });
  }

  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', {expression, returnByValue: true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || expression);
    return result.result.value;
  }

  return {
    errors,
    hooks,
    send,
    evaluate,
    async open() {
      await send('Page.enable');
      await send('Runtime.enable');
    },
    navigate: url => send('Page.navigate', {url: String(url)}, 30000),
    viewport: (width, height, mobile = false) =>
      send('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor: 1, mobile}),
    reducedMotion: on => send('Emulation.setEmulatedMedia',
      {features: [{name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference'}]}),
    async shot(name) {
      if (!process.env.GRID_SCREENSHOTS) return;
      await mkdir(process.env.GRID_SCREENSHOTS, {recursive: true});
      const {data} = await send('Page.captureScreenshot', {format: 'png'});
      await writeFile(join(process.env.GRID_SCREENSHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    },
    async close() {
      socket.close();
      browser.kill();
      try { await exited; } finally { await rm(profile, {recursive: true, force: true, maxRetries: 3}); }
    },
  };
}
