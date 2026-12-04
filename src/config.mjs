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
    // A life cycle is not a breathing threshold: each cell is born, swells and is gone,
    // on its own clock. `shimmer` still decides who is born when.
    life: [0, num(0, 100)],
    with: [null, v => v === null || object(v)],
    // Folding the coordinates before sampling makes the symmetry structural: every
    // mark, colour and glyph downstream inherits it. count 2 is a mirror, more is a kaleidoscope.
    fold: [{}, object],
  },
  // Where cells sit: brick offset, hand-placed jitter, merged blocks, or rings.
  lattice: {
    offset: [0, num(0, 1)], jitter: [0, num(0, 100)], merge: [0, num(0, 100)], polar: [false, bool],
    // Jitter is a mark put down by hand and left there; wander keeps moving it.
    wander: [0, num(0, 100, true)],
    // Stream carries marks along the field, the way a current carries what floats in it.
    stream: [0, num(0, 100, true)],
    // Skew shears the lattice, which is what turns a square screen into a halftone's.
    skew: [0, num(0, 100, true)],
    // A region edge that thins out instead of stopping, so a zone stops looking cut.
    soft: [0, num(0, 100, true)],
  },
  // How each mark turns: a fixed angle, a random spread, or along the field.
  mark: {turn: [0, num(-360, 360)], scatter: [0, num(0, 360)], flow: [false, bool], shade: [false, bool],
    // `chars` read as a ring of directions rather than as weight, chosen by the field's slope.
    arrow: [false, bool],
    // The outline stops being a clean curve and takes a torn edge.
    rough: [0, num(0, 100, true)]},
  // How marks take colour and meet the paper.
  ink: {
    colors: [[], palette], by: ['field', oneOf(INKS)], dither: [0, num(0, 100)],
    offset: [[0, 0], pair(-24, 24)], glow: [0, num(0, 40)], grain: [0, num(0, 100)],
    // Fills between the stops so a few inks read as a continuous ramp.
    steps: [0, num(0, 48, true)],
    // Slides the ramp along the layer's own phase, so colour cycles at the pace the
    // field already moves.
    shift: [0, num(0, 100, true)],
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

// Folding: count 1 is the unfolded field, 2 a mirror, more a kaleidoscope.
const foldParts = {
  count: [1, num(1, 12, true)], angle: [0, num(0, 360)],
};

// A wash is off at zero, and each consequence is independent of the others.
const washParts = {
  melt: [0, num(0, 100)], split: [0, num(0, 4)], band: [0, num(0, 48, true)],
};

export function normalizeScene(input) {
  const s = read(input, {
    version: [null, v => v === 1], seed: [2147, num(0, 999999, true)],
    canvas: [{}, object], motion: [{}, object], interaction: [{}, object], label: [{}, object], focus: [null, v => v === null || object(v)],
    light: [null, v => v === null || object(v)],
    layers: [null, a => Array.isArray(a) && a.length >= 1 && a.length <= 16],
  }, 'scene');
  s.canvas = read(s.canvas, {
    width: [1200, num(64, 4096, true)], height: [384, num(64, 4096, true)],
    background: ['#17211f', color], transparent: [false, bool],
    fit: ['cover', oneOf(['cover', 'contain'])], anchorX: [.5, num(0, 1)], anchorY: [.5, num(0, 1)],
    maxDpr: [2, num(1, 3)],
    grain: [0, num(0, 100, true)],
    scanline: [0, num(0, 100, true)],
    // Grain is isotropic, like film; fibre has a direction, like laid paper.
    fibre: [0, num(0, 100, true)],
  }, 'canvas');
  s.motion = read(s.motion, {
    autoplay: [true, bool], fps: [24, num(6, 60, true)], timeScale: [1, num(0, 4)],
    // The clock keeps one rhythm: it runs fast, then slow, never backwards.
    ease: [0, num(0, 100, true)],
    // Each layer starts a little after the one below, so a scene arrives in canon.
    stagger: [0, num(0, 100, true)],
  }, 'motion');
  // One light for the whole frame. It shades relief from a side and falls off toward
  // the edges; both are consequences of where it stands.
  // Omitted, there is no light and every layer looks exactly as it did before.
  s.light = s.light === null ? null : read(s.light, {
    angle: [0, num(0, 360)], falloff: [0, num(0, 100)],
  }, 'light');
  // One focus point, two additive drivers: drift runs on its own, mouse pulls it.
  s.focus = read(s.focus ?? {}, {
    drift: [0, num(0, 100)], cycle: [4.5, num(.5, 60)],
    reach: [76, num(0, 100)], mouse: [100, num(0, 100)],
  }, 'focus');
  s.interaction = read(s.interaction, {
    radius: [.18, num(.02, .5)], extraMarks: [true, bool],
    // The pointer leaves a wake that fades; marks near where it has been swell.
    trail: [0, num(0, 100, true)],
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
    f.fold = read(f.fold, foldParts, `${path}.field.fold`);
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
    // One glyph means one thing: a set cannot be both a weight ramp and a ring of
    // directions, because both would have to claim the same character.
    if (l.mark.shade && l.mark.arrow) {
      fail(`${path}.mark.arrow`, 'a character set is either weight (shade) or direction (arrow), not both');
    }
    if (l.mark.arrow && l.chars.length < 2) {
      fail(`${path}.chars`, 'arrow needs at least two characters to name directions');
    }
    // Relief and melting ask for opposite things: relief is read from the edges of
    // marks, and a melted layer is painted at a fraction of its size where those
    // edges are gone. Measured, the result is a plaid with the colour washed out.
    if (l.ink.wash.melt > 0) {
      const d = l.depth;
      if (d.lift || d.spread || d.swell || d.shade || d.extrude) {
        fail(`${path}.depth`, 'relief cannot be combined with wash.melt; relief needs edges and melt removes them');
      }
    }
    // Grain and melting disagree the same way: on a melted layer the grain is laid
    // down at the melted size and comes back coarse.
    if (l.ink.wash.melt > 0 && l.ink.grain > 0) {
      fail(`${path}.ink.grain`, 'per-layer grain cannot be combined with wash.melt; use canvas.grain, which is laid at full size');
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
