import {BLENDS, MEET, cells} from './renderer.mjs?v=13';

export const SHAPES = ['dot', 'triangle', 'rectangle', 'rounded-star', 'binary', 'ascii',
  'ring', 'line', 'cross', 'arc', 'diagonal', 'rhombus'];
export const MODES = ['random', 'smooth', 'fractal', 'snakes', 'blobs', 'image', 'drift', 'gradient',
  'radial', 'linear', 'bands', 'ripple', 'spiral'];
export const INKS = ['field', 'x', 'y', 'cell'];
export const ZONES = ['full', 'diagonal', 'upper-island', 'lower-island', 'crosscurrent', 'orbit'];

function fail(path, message) { throw new Error(`${path}: ${message}`); }
const num = (min, max, whole = false) => n => Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n));
const text = max => s => typeof s === 'string' && Array.from(s).length <= max;
const bool = b => typeof b === 'boolean';
const color = s => typeof s === 'string' && /^#[a-f\d]{6}$/i.test(s);
const oneOf = values => v => values.includes(v);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const palette = a => Array.isArray(a) && a.length <= 6 && a.every(color);
const pair = (min, max) => a => Array.isArray(a) && a.length === 2 && a.every(num(min, max));
const bounds = a => Array.isArray(a) && a.length === 4 && a.every(num(0, 1)) && a[0] < a[2] && a[1] < a[3];
const imageName = s => typeof s === 'string' && /^[a-z0-9][a-z0-9_.-]{0,79}\.(png|jpg|jpeg|webp|avif)$/i.test(s);

function read(value, schema, path) {
  if (!object(value)) fail(path, 'expected an object');
  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(schema, key)) fail(`${path}.${key}`, 'unknown field');
  }
  return Object.fromEntries(Object.entries(schema).map(([key, [fallback, valid]]) => {
    const v = Object.hasOwn(value, key) ? value[key] : fallback;
    if (!valid(v)) fail(`${path}.${key}`, 'invalid value (see docs/grid-hero.md)');
    return [key, v];
  }));
}

const layerSchema = {
  name: ['', text(60)], shape: ['dot', oneOf(SHAPES)], mode: ['smooth', oneOf(MODES)], zone: ['full', oneOf(ZONES)],
  fill: ['#899b93', color], stroke: ['#899b93', color], width: [0, num(0, 12)],
  size: [12, num(1, 120)],
  gap: [5, v => num(-24, 240)(v) || (Array.isArray(v) && v.length === 2 && v.every(num(-24, 240)))],
  aspect: [1, num(.1, 360)], rounding: [0, num(0, 100)],
  density: [100, num(0, 100)], cut: [42, num(0, 100)], scale: [120, num(8, 1000)], range: [0, num(0, 100)],
  phase: [0, num(-10000, 10000)], speed: [0.12, num(-2, 2)], x: [0, num(-4096, 4096)], y: [0, num(-4096, 4096)],
  salt: [0, num(0, 999999, true)], visible: [true, bool], opacity: [1, num(0, 1)],
  chars: ['@%#*+=-:.', s => text(64)(s) && s.length > 0], hollow: [false, bool], union: [false, bool],
  mouse: [false, bool], mouseStrength: [50, num(0, 100)], image: [null, s => s === null || imageName(s)],
  blend: ['normal', oneOf(Object.keys(BLENDS))], bounds: [[0, 0, 1, 1], bounds],
  field: [{}, object], lattice: [{}, object], mark: [{}, object], ink: [{}, object], depth: [{}, object],
};

// Four optional dimensions of a layer. Omitted, each one leaves the original look untouched.
const parts = {
  // How intensity is shaped: direction, distortion, a second field to meet, and breath.
  field: {
    angle: [0, num(-360, 360)], stretch: [1, num(.1, 10)], center: [[.5, .5], pair(-1, 2)],
    warp: [0, num(0, 100)], pulse: [0, num(0, 100)], shimmer: [0, num(0, 100)],
    with: [null, v => v === null || object(v)],
  },
  // Where cells sit: brick offset, hand-placed jitter, merged blocks, or rings.
  lattice: {
    offset: [0, num(0, 1)], jitter: [0, num(0, 100)], merge: [0, num(0, 100)], polar: [false, bool],
  },
  // How each mark turns: a fixed angle, a random spread, or along the field.
  mark: {turn: [0, num(-360, 360)], scatter: [0, num(0, 360)], flow: [false, bool], shade: [false, bool]},
  // How marks take colour and meet the paper.
  ink: {
    colors: [[], palette], by: ['field', oneOf(INKS)], dither: [0, num(0, 100)],
    offset: [[0, 0], pair(-24, 24)], glow: [0, num(0, 40)], grain: [0, num(0, 100)],
    // Fills between the stops so a few inks read as a continuous ramp.
    steps: [0, num(0, 48, true)],
    // Colour that belongs to the neighbourhood rather than to the mark.
    wash: [{}, object],
  },
  // How far marks stand out of the plane, and what that height does to them.
  // `from` picks where the height comes from; the rest scale its consequences.
  // `order: row` draws back to front so a lifted mark covers the one behind it.
  depth: {
    from: ['focus', oneOf(['focus', 'field', 'gradient'])],
    radius: [.18, num(.02, .6)], falloff: ['dome', oneOf(['dome', 'bell', 'linear'])],
    lift: [0, num(-200, 200)], spread: [0, num(-300, 300)],
    swell: [0, num(-100, 400)], shade: [0, num(0, 100)],
    extrude: [0, num(0, 300)], order: ['flat', oneOf(['flat', 'row'])],
  },
};
const meeting = {
  mode: ['smooth', oneOf(MODES.filter(m => m !== 'image'))], scale: [null, v => v === null || num(8, 1000)(v)],
  op: ['union', oneOf(Object.keys(MEET))],
};

// A wash is off at zero, and each consequence is independent of the others.
const washParts = {
  melt: [0, num(0, 100)], split: [0, num(0, 4)], band: [0, num(0, 48, true)],
};

export function normalizeScene(input) {
  const s = read(input, {
    version: [null, v => v === 1], seed: [2147, num(0, 999999, true)],
    canvas: [{}, object], motion: [{}, object], interaction: [{}, object], label: [{}, object], focus: [null, v => v === null || object(v)],
    layers: [null, a => Array.isArray(a) && a.length >= 1 && a.length <= 16],
  }, 'scene');
  s.canvas = read(s.canvas, {
    width: [1200, num(64, 4096, true)], height: [384, num(64, 4096, true)],
    background: ['#17211f', color], transparent: [false, bool],
    fit: ['cover', oneOf(['cover', 'contain'])], anchorX: [.5, num(0, 1)], anchorY: [.5, num(0, 1)],
    maxDpr: [2, num(1, 3)],
    grain: [0, num(0, 100, true)],
  }, 'canvas');
  s.motion = read(s.motion, {
    autoplay: [true, bool], fps: [24, num(6, 60, true)], timeScale: [1, num(0, 4)],
  }, 'motion');
  // One focus point, two additive drivers: drift runs on its own, mouse pulls it.
  s.focus = read(s.focus ?? {}, {
    drift: [0, num(0, 100)], cycle: [4.5, num(.5, 60)],
    reach: [76, num(0, 100)], mouse: [100, num(0, 100)],
  }, 'focus');
  s.interaction = read(s.interaction, {
    radius: [.18, num(.02, .5)], extraMarks: [true, bool],
  }, 'interaction');
  s.label = read(s.label, {
    title: ['Grid', text(60)], caption: ['', text(120)], show: [true, bool],
    showMotionToggle: [true, bool], color: ['#dce4d7', color],
  }, 'label');

  let total = 0;
  s.layers = s.layers.map((inputLayer, i) => {
    const path = `layers[${i}]`;
    const l = read(inputLayer, layerSchema, path);
    if (!Object.hasOwn(inputLayer, 'salt')) l.salt = 101 * i;
    if (!l.name) l.name = `Layer ${i + 1}`;
    l.bounds = [...l.bounds];
    for (const [key, schema] of Object.entries(parts)) l[key] = read(l[key], schema, `${path}.${key}`);
    const f = l.field;
    f.center = [...f.center];
    if (f.with) {
      f.with = read(f.with, meeting, `${path}.field.with`);
      f.with.scale ??= l.scale;
    }
    l.ink.colors = [...l.ink.colors];
    l.ink.offset = [...l.ink.offset];
    l.ink.wash = read(l.ink.wash, washParts, `${path}.ink.wash`);
    if (l.mode === 'image' && !l.image) fail(`${path}.image`, 'image mode requires a local raster filename');
    // A height that occludes cannot share a blend that needs the finished layers below.
    if (l.depth.order === 'row' && (l.blend === 'mask' || l.blend === 'knockout')) {
      fail(`${path}.depth.order`, 'row ordering cannot be combined with mask or knockout');
    }
    if (l.depth.extrude > 0 && l.blend !== 'normal') {
      fail(`${path}.depth.extrude`, 'extrude needs blend: normal so its side wall stays visible');
    }
    // All layers are limited, including hidden layers that can later be enabled.
    const n = cells(s.canvas, l);
    total += n;
    if (n > 100000 || total > 220000) fail(path, 'grid budget exceeded; use fewer layers or a larger pitch');
    return l;
  });
  return s;
}

// Presets are addressed by slug from the query string, so anything that is not
// a plain slug is refused before it reaches the filesystem.
export function presetFromSearch(search) {
  const slug = new URLSearchParams(search).get('preset');
  if (slug === null) return null;
  if (!/^[a-z0-9][a-z0-9-]{0,47}$/.test(slug)) {
    throw new Error(`preset: "${slug}" is not a preset slug`);
  }
  return slug;
}
