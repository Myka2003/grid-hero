import {normalizeScene, presetFromSearch} from './config.mjs?v=13';
import {BLENDS, animated, backingSize, falloffPass, fibrePass, focusPoint, grainPass, hasDepth, layerScale, makeSchedule, renderLayer, scanlinePass, viewport} from './renderer.mjs?v=13';

const canvas = document.getElementById('grid');
const button = document.getElementById('motion');
const preference = matchMedia('(prefers-reduced-motion: reduce)');

async function loadImage(name) {
  const image = new Image();
  image.src = new URL(`../images/${name}`, import.meta.url).href;
  await image.decode();
  const surface = document.createElement('canvas');
  const scale = Math.min(1, 320 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = surface.width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = surface.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = surface.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(image,0,0,width,height);
  const rgba = ctx.getImageData(0,0,width,height).data, luma = new Uint8Array(width*height);
  for (let i=0; i<luma.length; i++) {
    const p = 4*i;
    luma[i] = Math.round((.2126*rgba[p]+.7152*rgba[p+1]+.0722*rgba[p+2])*rgba[p+3]/255);
  }
  return {width,height,luma};
}

function mount(scene) {
  const context = canvas.getContext('2d');
  const {motion, label} = scene;
  const layers = scene.layers.filter(l => l.visible && l.density && l.opacity).map(l => {
    const buf = document.createElement('canvas');
    return {l, buf, context:buf.getContext('2d'), moving:animated(l), dirty:true};
  });
  const hero = canvas.closest('.hero');
  hero.style.setProperty('--ink', label.color);
  canvas.style.background = scene.canvas.transparent ? 'transparent' : scene.canvas.background;
  if (label.show) {
    document.getElementById('label').hidden = false;
    document.getElementById('caption').textContent = label.caption;
    document.getElementById('title').textContent = label.title;
  }
  // A drifting focus animates on its own, so depth layers keep repainting without a pointer.
  const drifts = scene.focus.drift > 0;
  const canMove = motion.timeScale > 0
    && layers.some(item => item.moving || (drifts && hasDepth(item.l)));
  button.hidden = !label.showMotionToggle || !canMove;

  const schedule = makeSchedule(motion.fps);
  let view, frame = 0, clock = 0, elapsed = 0, pointer = null, intersecting = false;
  // Where the pointer has been, each point fading. A wake needs memory; nothing else
  // in the renderer does, so this is the one place state is kept across frames.
  let wake = [];
  let playing = motion.autoplay && !preference.matches;
  let manual = false;
  const running = () => playing && canMove && !document.hidden && intersecting;

  function resetClock() {
    schedule.reset();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }
  function queue() {
    if (!frame && view && !document.hidden && intersecting && (running() || layers.some(l => l.dirty))) {
      frame = requestAnimationFrame(tick);
    }
  }
  function paint() {
    context.clearRect(0,0,canvas.width,canvas.height);
    const focus = focusPoint(scene, elapsed, pointer);
    layers.forEach((item, index) => {
      const {l, buf} = item;
      if (item.dirty) {
        // Stagger puts each layer a little behind the one below it, so the scene
        // arrives in canon rather than all at once.
        const offset = index * motion.stagger / 100;
        renderLayer(item.context, scene, l, item.view, l.phase + offset + (item.moving ? elapsed*l.speed : 0), pointer, item.image, focus, wake);
        item.dirty = false;
      }
      // Blends act on the layers below, never on the CSS background, so a mask has something to hold.
      context.globalAlpha = l.opacity;
      context.globalCompositeOperation = BLENDS[l.blend];
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(buf,0,0,canvas.width,canvas.height);
    });
    context.globalAlpha = 1;
    context.globalCompositeOperation = 'source-over';
    grainPass(context, scene.canvas.grain);
    fibrePass(context, scene.canvas.fibre);
    scanlinePass(context, scene.canvas.scanline);
    falloffPass(context, scene.light ? scene.light.falloff : 0);
    context.globalCompositeOperation = 'source-over';
  }
  function tick(now) {
    frame = 0;
    const dt = running() ? schedule.step(now) : null;
    if (dt !== null) {
      clock += dt * motion.timeScale;
      // Ease shapes the rate, not the position: the clock runs fast then slow and
      // never backwards, so the whole scene breathes instead of sliding.
      const P = 8, e = motion.ease / 100;
      elapsed = clock - e * (P / (2 * Math.PI)) * Math.cos(2 * Math.PI * clock / P);
      // Age the wake; a point that has faded out stops costing anything.
      if (wake.length) {
        const k = Math.exp(-dt * 2.4);
        for (const p of wake) p.life *= k;
        wake = wake.filter(p => p.life > .04);
      }
      if (pointer && scene.interaction.trail > 0) {
        wake.push({x: pointer.x, y: pointer.y, life: 1});
        if (wake.length > 14) wake.shift();
      }
      for (const item of layers) if (item.moving || (drifts && hasDepth(item.l)) || wake.length) item.dirty = true;
    }
    if (layers.some(l => l.dirty)) paint();
    queue();
  }
  // Keep logical time and the user's pause state, not full-resolution pixel buffers.
  function suspend() {
    resetClock();
    if (!view) return;
    view = undefined;
    pointer = null;
    wake = [];
    for (const surface of [canvas, ...layers.map(l => l.buf)]) {
      surface.width = surface.height = 1;
    }
  }
  function resize() {
    if (document.hidden || !intersecting) return suspend();
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return suspend();
    const dpr = Math.min(devicePixelRatio || 1, scene.canvas.maxDpr);
    const {width,height} = backingSize(w,h,dpr,layers.length+1);
    if (view && width === canvas.width && height === canvas.height) return;
    canvas.width = width;
    canvas.height = height;
    view = viewport(scene.canvas,width,height);
    pointer = null;
    wake = [];
    for (const item of layers) {
      // A melted layer gets a buffer the size of its melt, not the size of the screen.
      const k = layerScale(item.l);
      item.buf.width = Math.max(1, Math.round(width * k));
      item.buf.height = Math.max(1, Math.round(height * k));
      item.view = viewport(scene.canvas, item.buf.width, item.buf.height);
      item.dirty = true;
    }
    paint();
    queue();
  }
  function syncMotion() {
    resetClock();
    button.textContent = playing ? 'Ⅱ' : '▷';
    button.title = playing ? 'Pause animation' : 'Play animation';
    button.setAttribute('aria-label',button.title);
    queue();
  }
  button.addEventListener('click', () => {
    manual = true;
    playing = !playing;
    syncMotion();
  });
  preference.addEventListener('change', () => {
    // A new system preference takes precedence over a previous choice.
    if (preference.matches || !manual) playing = motion.autoplay && !preference.matches;
    if (preference.matches) manual = false;
    syncMotion();
  });
  document.addEventListener('visibilitychange', resize);
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', resize);
  new IntersectionObserver(entries => {
    intersecting = entries.at(-1).isIntersecting;
    resize();
  }).observe(canvas);
  new ResizeObserver(resize).observe(canvas);
  window.addEventListener('resize', resize);

  function redrawPointerLayers() {
    for (const item of layers) if (item.l.mouse && item.l.mouseStrength) item.dirty = true;
    queue();
  }
  if (layers.some(({l}) => l.mouse && l.mouseStrength)) {
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch' || !view) return;
      const r = canvas.getBoundingClientRect();
      pointer = {x:((e.clientX-r.left)*canvas.width/r.width-view.x)/view.zoom,
                 y:((e.clientY-r.top)*canvas.height/r.height-view.y)/view.zoom};
      redrawPointerLayers();
    });
    canvas.addEventListener('pointerleave', () => { pointer = null; redrawPointerLayers(); });
  }
  for (const item of layers) {
    if (item.l.mode === 'image') loadImage(item.l.image).then(image => {
      item.image = image;
      item.dirty = true;
      queue();
    }).catch(() => console.warn(`Grid: could not read image for ${item.l.name}`));
  }
  resize();
  syncMotion();
}

// The bundled face has to be ready before the first frame: canvas does not reflow
// text when a webfont arrives, so a scene drawn with the fallback would keep that
// fallback shape until something else forced a repaint. It would also mean the same
// seed paints differently on two machines, which is the whole thing this fixes.
async function ready() {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await document.fonts.load('700 40px GridMono');
    await document.fonts.ready;
  } catch {}
}

// A picker for the bundled scenes. The list is read from presets/index.json so the
// gallery and the menu cannot drift apart; choosing one rewrites the query and lets
// the frame reload, which keeps the address copyable and the code on one path.
async function offerPresets(activeSlug) {
  const select = document.getElementById('preset');
  const wrap = select && select.closest('.pick');
  if (!select || !wrap) return;

  let entries;
  try {
    const response = await fetch(new URL('../presets/index.json', import.meta.url), {cache: 'no-cache'});
    if (!response.ok) return;
    entries = await response.json();
  } catch {
    return;   // no list, no menu; the picture still stands
  }
  if (!Array.isArray(entries) || !entries.length) return;

  const add = (value, text) => {
    const el = document.createElement('option');
    el.value = value;
    el.textContent = text;
    select.append(el);
  };
  // scene.json is not part of the gallery, so it gets a line of its own.
  add('', 'Default');
  for (const e of entries) add(e.slug, e.title || e.name || e.slug);
  select.value = activeSlug || '';
  wrap.hidden = false;

  select.addEventListener('change', () => {
    const url = new URL(location.href);
    if (select.value) url.searchParams.set('preset', select.value);
    else url.searchParams.delete('preset');
    location.replace(url);
  });
}

// ?preset=<slug> renders one of the bundled presets instead of scene.json,
// which is how the dashboard can pick artwork without carrying a copy of it.
try {
  await ready();
  const slug = presetFromSearch(location.search);
  const source = slug ? `../presets/${slug}.json` : '../scene.json';
  const response = await fetch(new URL(source, import.meta.url), {cache: 'no-cache'});
  if (!response.ok) throw new Error(`${source} returned ${response.status}`);
  mount(normalizeScene(await response.json()));
  offerPresets(slug);
} catch (e) {
  console.error(`Grid configuration: ${e.message}`);
  // A bad slug would otherwise leave an empty frame with no way out. The picker
  // still knows the real names, so offer it and let the viewer leave.
  offerPresets('');
}
