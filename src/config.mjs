import {grid} from './renderer.mjs?v=2';

export const SHAPES = ['dot', 'triangle', 'rectangle', 'rounded-star', 'binary', 'ascii'];
export const MODES = ['random', 'smooth', 'fractal', 'snakes', 'blobs', 'image', 'drift', 'gradient'];
export const ZONES = ['full', 'diagonal', 'upper-island', 'lower-island', 'crosscurrent', 'orbit'];

function fail(path, message) { throw new Error(`${path}: ${message}`); }
const num = (min, max, whole = false) => n => Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n));
const text = max => s => typeof s === 'string' && Array.from(s).length <= max;
const bool = b => typeof b === 'boolean';
const color = s => typeof s === 'string' && /^#[a-f\d]{6}$/i.test(s);
const oneOf = values => v => values.includes(v);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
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
  size: [12, num(1, 120)], gap: [5, num(-24, 240)], aspect: [1, num(.1, 360)], rounding: [0, num(0, 100)],
  density: [100, num(0, 100)], cut: [42, num(0, 100)], scale: [120, num(8, 1000)], range: [0, num(0, 100)],
  phase: [0, num(-10000, 10000)], speed: [0.12, num(-2, 2)], x: [0, num(-4096, 4096)], y: [0, num(-4096, 4096)],
  salt: [0, num(0, 999999, true)], visible: [true, bool], opacity: [1, num(0, 1)],
  chars: ['@%#*+=-:.', s => text(64)(s) && s.length > 0], hollow: [false, bool], union: [false, bool],
  mouse: [false, bool], mouseStrength: [50, num(0, 100)], image: [null, s => s === null || imageName(s)],
};

export function normalizeScene(input) {
  const s = read(input, {
    version: [null, v => v === 1], seed: [2147, num(0, 999999, true)],
    canvas: [{}, object], motion: [{}, object], interaction: [{}, object], label: [{}, object],
    layers: [null, a => Array.isArray(a) && a.length >= 1 && a.length <= 16],
  }, 'scene');
  s.canvas = read(s.canvas, {
    width: [1200, num(64, 4096, true)], height: [384, num(64, 4096, true)],
    background: ['#17211f', color], transparent: [false, bool],
    fit: ['cover', oneOf(['cover', 'contain'])], anchorX: [.5, num(0, 1)], anchorY: [.5, num(0, 1)],
    maxDpr: [2, num(1, 3)],
  }, 'canvas');
  s.motion = read(s.motion, {
    autoplay: [true, bool], fps: [24, num(6, 60, true)], timeScale: [1, num(0, 4)],
  }, 'motion');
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
    if (l.mode === 'image' && !l.image) fail(`${path}.image`, 'image mode requires a local raster filename');
    // All layers are limited, including hidden layers that can later be enabled.
    const {i0,i1,j0,j1} = grid(s.canvas, l);
    const cells = (i1 - i0 + 1) * (j1 - j0 + 1);
    total += cells;
    if (cells > 100000 || total > 220000) fail(path, 'grid budget exceeded; use fewer layers or a larger pitch');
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
