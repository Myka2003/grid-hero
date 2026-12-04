// Pattern coordinates are independent of both the iframe and backing pixels.
export function grid(canvas, layer) {
  const h = layer.size;
  const w = h * (['rectangle', 'ascii', 'line'].includes(layer.shape) ? layer.aspect : 1);
  // One number keeps both axes equal. A pair opens them separately, which is how a
  // weave gets two directions or a hatching stays unbroken one way and parted the other.
  const [gx, gy] = Array.isArray(layer.gap) ? layer.gap : [layer.gap, layer.gap];
  const dx = Math.max(3, w + gx), dy = Math.max(3, h + gy);
  return {w, h, dx, dy,
    i0: Math.floor((-w - layer.x) / dx), i1: Math.floor((canvas.width + w - layer.x) / dx),
    j0: Math.floor((-h - layer.y) / dy), j1: Math.floor((canvas.height + h - layer.y) / dy)};
}

// A polar lattice winds its rows into rings around the artboard centre (moved by x/y).
function rings(canvas, layer) {
  const {dx, dy} = grid(canvas, layer);
  const cx = canvas.width/2 + layer.x, cy = canvas.height/2 + layer.y;
  const reach = Math.hypot(Math.max(cx, canvas.width - cx), Math.max(cy, canvas.height - cy)) + dy;
  return {cx, cy, dx, dy, count: Math.ceil(reach / dy)};
}

// Cells a layer may visit; the budget in config.mjs is counted with this.
export function cells(canvas, layer) {
  if (layer.lattice?.polar) {
    const {dx, dy, count} = rings(canvas, layer);
    let n = 0;
    for (let k = 0; k < count; k++) n += Math.max(1, Math.round(2*Math.PI*(k+.5)*dy/dx));
    return n;
  }
  const {i0, i1, j0, j1} = grid(canvas, layer);
  return (i1 - i0 + 1) * (j1 - j0 + 1);
}

function hash(x, y, seed) {
  const n = Math.imul(374761393, x) + Math.imul(668265263, y) + Math.imul(144269, seed);
  const m = Math.imul(1274126177, n ^ (n >>> 13));
  return ((m ^ (m >>> 16)) >>> 0) / 2**32;
}

const TAU = 2 * Math.PI;
const RAD = Math.PI / 180;
const clamp = n => Math.max(0, Math.min(1, n));
const lerp = (a, b, t) => a + (b - a) * t;
const soften = t => t * t * (3 - 2 * t);
function noise(x, y, s) {
  const i = Math.floor(x), j = Math.floor(y), u = soften(x - i), v = soften(y - j);
  return lerp(lerp(hash(i,j,s), hash(i+1,j,s),u),lerp(hash(i,j+1,s),hash(i+1,j+1,s),u),v);
}

// Ordered dither: a value that falls between two inks becomes a texture of both.
const BAYER = [0,8,2,10, 12,4,14,6, 3,11,1,9, 15,7,13,5].map(v => (v + .5) / 16 - .5);
const bayer = (i, j) => BAYER[(j & 3) * 4 + (i & 3)];

// Marks that tile into continuous paths snap to these steps, so turned cells meet.
const SNAP = {arc: 90, diagonal: 90, line: 45, rectangle: 90};

// The focus is one point with two additive drivers: a slow self-drift, and the
// pointer pulling the drifting point toward itself. With drift 0 it is exactly
// the pointer, so scenes written before this existed behave unchanged.
export function focusPoint(scene, elapsed, pointer) {
  const {drift, cycle, reach, mouse} = scene.focus;
  const c = scene.canvas;
  let x = c.width / 2, y = c.height / 2, active = 0;
  if (drift > 0) {
    const w = TAU / cycle, t = elapsed;
    const ax = c.width * reach / 200, ay = c.height * reach / 200;
    x += ax * (0.76 * Math.sin(w*t) + 0.2 * Math.sin(1.93*w*t + 1.2));
    y += ay * (0.72 * Math.sin(0.75*w*t + 0.8) + 0.2 * Math.sin(1.37*w*t + 2.1));
    active = drift / 100;
  }
  if (pointer && mouse > 0) {
    const k = mouse / 100;
    x += (pointer.x - x) * k;
    y += (pointer.y - y) * k;
    active = Math.max(active, k);
  }
  return active > 0 ? {x, y, active} : null;
}

// How far a cell stands out of the plane, 0..1. Depth is one number; lift,
// spread, swell, shade and extrude all read from it.
export function depthAt(dep, c, x, y, f, focus) {
  if (dep.from === 'field') return clamp(f);
  if (dep.from === 'gradient') return clamp(1 - y / c.height);
  if (!focus) return 0;
  const R = Math.min(c.width, c.height) * dep.radius;
  const dist = Math.hypot(x - focus.x, y - focus.y);
  if (dist >= R) return 0;
  const u = 1 - dist / R;
  const shape = dep.falloff === 'bell' ? u*u*(3 - 2*u) : dep.falloff === 'linear' ? u : Math.sqrt(u);
  return shape * focus.active;
}

// One intensity source. Geometric modes are exact; `warp` is how they become organic.
// Fold the coordinates into one wedge, so a field repeats around the pivot. Done
// before anything else reads them, the symmetry is inherited by every mark, colour
// and glyph rather than applied to the finished picture.
function foldPoint(f, canvas, x, y) {
  const n = f.fold?.count ?? 1;
  if (n < 2) return [x, y];
  const cx = f.center[0] * canvas.width, cy = f.center[1] * canvas.height;
  const a = -(f.fold.angle || 0) * RAD, c = Math.cos(a), s = Math.sin(a);
  const px = x - cx, py = y - cy;
  const rx = px * c - py * s, ry = px * s + py * c;
  const sector = TAU / n, r = Math.hypot(rx, ry);
  let t = Math.atan2(ry, rx) % sector;
  if (t < 0) t += sector;
  if (t > sector / 2) t = sector - t;
  const fx = r * Math.cos(t), fy = r * Math.sin(t);
  return [cx + fx * c + fy * s, cy - fx * s + fy * c];
}

function sample(f, canvas, seed, x, y, i, j, phase, image) {
  if (f.mode === 'random') return hash(i, j, seed + 19);
  if (f.mode === 'image') {
    if (!image) return 0;
    const a = Math.min(image.width - 1, Math.floor(clamp(x / canvas.width) * image.width));
    const b = Math.min(image.height - 1, Math.floor(clamp(y / canvas.height) * image.height));
    return image.luma[b * image.width + a] / 255;
  }
  if (f.fold?.count > 1) [x, y] = foldPoint(f, canvas, x, y);
  if (f.warp) {
    const k = f.warp / 100 * f.scale, u = x / f.scale + phase * .3, v = y / f.scale;
    x += (noise(u, v, seed + 71) - .5) * k;
    y += (noise(u + 31.7, v + 11.3, seed + 83) - .5) * k;
  }
  // Direction and stretch pivot on the centre; the grid itself never rotates.
  const cx = f.center[0] * canvas.width, cy = f.center[1] * canvas.height;
  if (f.angle || f.stretch !== 1) {
    const c = Math.cos(f.angle * RAD), s = Math.sin(f.angle * RAD), px = x - cx, py = y - cy;
    [x, y] = [cx + (px*c + py*s) / f.stretch, cy - px*s + py*c];
  }
  const r = Math.hypot(x - cx, y - cy) / f.scale;
  switch (f.mode) {
    case 'radial': return clamp(1 - r);
    case 'linear': return clamp(.5 + (cy - y) / f.scale);
    case 'bands': return .5 + .5 * Math.cos(TAU * ((y - cy) / f.scale - phase));
    case 'ripple': return .5 + .5 * Math.cos(TAU * (r - phase));
    case 'spiral': return .5 + .5 * Math.cos(TAU * (r - phase) + Math.atan2(y - cy, x - cx) * 3);
  }
  const u = x / f.scale + phase, v = y / f.scale + phase * .41;
  const n = noise(u, v, seed);
  switch (f.mode) {
    case 'fractal': return .62*n + .26*noise(2*u,2*v,seed+8) + .12*noise(4*u,4*v,seed+12);
    case 'snakes': return clamp(1 - 6*Math.abs(n + .16*noise(2*u,2*v,seed+9) - .56));
    case 'blobs': return clamp(2.3*(n + .25*noise(2*u,2*v,seed+3) - .41));
    case 'drift': return clamp(.55 + .33*Math.sin(3*v+u+5*n) + .35*(n-.5));
    case 'gradient': return clamp(1.18 - 1.55*y/canvas.height + 1.15*(n-.5));
    default: return n;
  }
}

export const MEET = {
  union: Math.max, intersect: Math.min, multiply: (a, b) => a * b,
  subtract: (a, b) => clamp(a - b), difference: (a, b) => Math.abs(a - b),
};

// A layer's field, optionally met by a second one that shares its direction and warp,
// so a disc can be cut by bands or a ripple can only live inside a blob.
const sources = new WeakMap();
export function field(l, canvas, seed, x, y, i, j, phase, image) {
  let src = sources.get(l);
  if (!src) {
    const f = l.field;
    src = [{...f, mode: l.mode, scale: l.scale}, f.with && {...f, ...f.with}];
    sources.set(l, src);
  }
  const own = sample(src[0], canvas, seed, x, y, i, j, phase, image);
  return src[1] ? MEET[src[1].op](own, sample(src[1], canvas, seed + 4093, x, y, i, j, phase, image)) : own;
}

// How far inside its region a point sits, positive inside and negative outside.
// A hard edge is simply margin > 0; a soft one fades across the margin, so a zone
// thins out rather than stopping at a line of cells.
function margin(zone, u, v, seed) {
  if (zone === 'full') return 1;
  const warp = .085 * (noise(u * 7, v * 7, seed) - .5);
  u += warp;
  v += warp;
  const ellipse = (cx, cy, a, b) => 1 - Math.hypot((u-cx)/a, (v-cy)/b);
  switch (zone) {
    case 'upper-island': return ellipse(.43,.20,.41,.22);
    case 'lower-island': return ellipse(.51,.71,.39,.19);
    case 'orbit': return ellipse(.51,.48,.42,.34);
    case 'diagonal': return (.06+.1*Math.sin(3*u)**2 - Math.abs(v - (.19+.65*u+.10*Math.sin(8*u)))) / .2;
    case 'crosscurrent': return (.10 - Math.abs(v - (.64-.28*u+.11*Math.sin(9*u)))) / .2;
  }
  return 1;
}

function mark(p, l, x, y, w, h, turn) {
  if (turn && l.shape !== 'dot' && l.shape !== 'ring') {
    const local = new Path2D();
    mark(local, l, 0, 0, w, h, 0);
    p.addPath(local, new DOMMatrix().translateSelf(x, y).rotateSelf(turn / RAD));
    return;
  }
  const a = w / 2, b = h / 2;
  switch (l.shape) {
    case 'dot':
      if (l.mark.rough) { roughPath(p, x, y, a, b, l.mark.rough); return; }
      p.moveTo(x + a, y); p.arc(x, y, a, 0, TAU); return;
    case 'ring':
      // Opposite windings make the hole a hole, under nonzero fill as well.
      if (l.mark.rough) { roughPath(p, x, y, a, b, l.mark.rough); roughPath(p, x, y, a*.55, b*.55, l.mark.rough); return; }
      p.moveTo(x + a, y); p.arc(x, y, a, 0, TAU);
      p.moveTo(x + a*.55, y); p.arc(x, y, a*.55, 0, TAU, true); return;
    case 'line': {
      const t = Math.max(.5, b * .2);
      p.rect(x - a, y - t, w, 2*t); return;
    }
    case 'cross': {
      const t = Math.max(.5, Math.min(a, b) * .2);
      p.rect(x - a, y - t, w, 2*t); p.rect(x - t, y - b, 2*t, b - t); p.rect(x - t, y + t, 2*t, b - t); return;
    }
    case 'arc': {
      // Truchet: two quarter bands joining edge midpoints; any quarter turn still connects.
      const t = a * .3;
      for (const [cx, cy, o] of [[x - a, y - b, 0], [x + a, y + b, Math.PI]]) {
        p.moveTo(cx + (a+t)*Math.cos(o), cy + (a+t)*Math.sin(o));
        p.arc(cx, cy, a + t, o, o + Math.PI/2);
        p.arc(cx, cy, a - t, o + Math.PI/2, o, true);
        p.closePath();
      }
      return;
    }
    case 'diagonal':
      p.moveTo(x - a, y - b); p.lineTo(x + a, y - b); p.lineTo(x + a, y + b); p.closePath(); return;
    case 'rhombus':
      // One isometric face. Three of these on a shared lattice read as a cube.
      p.moveTo(x, y - b); p.lineTo(x + a, y); p.lineTo(x, y + b); p.lineTo(x - a, y); p.closePath(); return;
    case 'triangle':
      p.moveTo(x,y-b); p.lineTo(x+a,y+b); p.lineTo(x-a,y+b); p.closePath(); return;
    case 'rectangle':
      if (l.rounding) p.roundRect(x-a,y-b,w,h,Math.min(w,h)*l.rounding/200);
      else p.rect(x-a,y-b,w,h);
      return;
  }
  // Repeat the same rounded arm four times around the centre.
  const transform = (u,v,k) => {
    const coords = [[u,v],[-v,u],[-u,-v],[v,-u]][k];
    return [x + a*coords[0], y + b*coords[1]];
  };
  p.moveTo(...transform(-.12,-.90,0));
  for (let k=0; k<4; k++) {
    p.quadraticCurveTo(...transform(0,-1.09,k), ...transform(.12,-.90,k));
    p.quadraticCurveTo(...transform(.19,-.20,k), ...transform(.90,-.12,k));
  }
  p.closePath();
}

export function viewport(canvas, width, height) {
  const ratio = canvas.fit === 'cover' ? Math.max : Math.min;
  const zoom = ratio(width / canvas.width, height / canvas.height);
  return {zoom, x:(width - canvas.width * zoom) * canvas.anchorX, y:(height - canvas.height * zoom) * canvas.anchorY};
}

// Bound the total storage across the main canvas and all layer buffers.
export function backingSize(width, height, maxDpr, surfaces) {
  const pixels = Math.min(4_000_000, 12_000_000 / surfaces);
  const scale = Math.min(maxDpr, Math.sqrt(pixels / (width * height)), 4096 / Math.max(width, height));
  return {width:Math.max(1, Math.floor(width * scale)), height:Math.max(1, Math.floor(height * scale))};
}

export function makeSchedule(fps) {
  const interval = 1000 / fps;
  let previous = null, next;
  return {
    reset() { previous = null; },
    step(now) {
      if (previous === null) { previous = now; next = now + interval; return 0; }
      if (now + .001 < next) return null;
      next += (1 + Math.floor((now + .001 - next) / interval)) * interval;
      const seconds = (now - previous) / 1000;
      previous = now;
      return seconds;
    },
  };
}

export const BLENDS = {
  normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
  darken: 'darken', lighten: 'lighten', difference: 'difference', add: 'lighter',
  mask: 'source-atop', knockout: 'destination-out',
};

// Fields that ignore phase. Random and image never move; a warp sets the geometric ones drifting.
// Whether the ramp position is worth computing. A single ink has no ramp to give it,
// so the work was skipped and the value left at zero — but shade reads it to choose a
// glyph, so a shaded layer with one ink drew the lightest character everywhere and the
// picture collapsed into a field of dots.
export function readsTone(inks, shade) { return inks.length > 1 || shade; }

export function animated(l) {
  const f = l.field;
  const still = m => m === 'random' || m === 'image' || ((m === 'radial' || m === 'linear') && !f.warp);
  const moves = !(still(l.mode) && (!f.with || still(f.with.mode)));
  // Depth read from the field spends that field on height instead of on the gate, so a
  // layer with no gate to move still has something to repaint.
  const fromField = l.depth && l.depth.from === 'field' && hasDepth(l);
  const drifts = ((l.cut > 0 || l.range > 0) && moves) || (fromField && moves);
  // A moving field is also spent on colour, on which glyph is drawn and on how a mark
  // is turned. A layer that gates nothing and sizes nothing still repaints for those,
  // and leaving them out froze the picture with the field visibly mid-motion.
  const readsField = moves && ((l.ink.colors.length > 0 && l.ink.by === 'field')
    || l.mark.shade || l.mark.arrow || l.mark.flow);
  // Four things change on a clock of their own whatever the field is doing. A layer
  // using only one of them has nothing else to repaint, so it has to count here or the
  // feature is silently dead.
  const turns = l.lattice.wander > 0 || l.lattice.stream > 0 || f.life > 0 || l.ink.shift > 0;
  return l.visible && l.speed !== 0 && l.opacity > 0 && l.density > 0
    && (drifts || readsField || f.pulse > 0 || turns);
}

// A layer whose marks stand out of the plane has to repaint whenever the focus moves.
export function hasDepth(l) {
  const d = l.depth;
  return !!(d && (d.lift || d.spread || d.swell || d.shade || d.extrude));
}

// The threshold breathes on the layer's own phase clock, so layers with one speed inhale
// together. `lag` (0–1) lets a cell fall behind the others: a breath turns into a shimmer.
export function threshold(l, phase, lag = 0) {
  const {pulse} = l.field;
  return pulse ? clamp(l.cut/100 + .3*pulse/100*Math.sin(TAU*(phase - lag))) : l.cut/100;
}

let grainTile;
function grain(ctx) {
  if (!grainTile) {
    const size = 128;
    grainTile = document.createElement('canvas');
    grainTile.width = grainTile.height = size;
    const g = grainTile.getContext('2d'), img = g.createImageData(size, size);
    for (let p = 0; p < size*size; p++) {
      img.data[4*p+3] = Math.round(255 * hash(p % size, Math.floor(p / size), 9091) ** 3);
    }
    g.putImageData(img, 0, 0);
  }
  return ctx.createPattern(grainTile, 'repeat');
}

// Grain belongs to the sheet, not to any one layer. One pass over the finished
// composite costs a single fill however many layers there are, and it reads as
// a printed surface instead of a stack of separately textured films.
export function grainPass(ctx, amount) {
  if (!amount) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = amount / 100;
  ctx.fillStyle = grain(ctx);
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

let scanTile;
// Scanlines are the other half of the sheet: grain says paper, this says tube.
export function scanlinePass(ctx, amount) {
  if (!amount) return;
  if (!scanTile) {
    scanTile = document.createElement('canvas');
    scanTile.width = 1; scanTile.height = 3;
    const g = scanTile.getContext('2d');
    g.fillStyle = '#000';
    g.fillRect(0, 2, 1, 1);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // source-atop, not multiply: multiply would paint the transparent ground too.
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = amount / 100 * .55;
  ctx.fillStyle = ctx.createPattern(scanTile, 'repeat');
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

let fibreTile;
// Grain is isotropic, like film. Fibre has a direction, like the laid lines of paper:
// the same bite, but stretched along one axis so it reads as a weave of threads.
export function fibrePass(ctx, amount) {
  if (!amount) return;
  if (!fibreTile) {
    const w = 96, h = 24;
    fibreTile = document.createElement('canvas');
    fibreTile.width = w; fibreTile.height = h;
    const g = fibreTile.getContext('2d'), img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // Eight pixels wide and one tall, so the noise smears into strands.
      img.data[4 * (y * w + x) + 3] = Math.round(255 * hash(x >> 3, y, 9311) ** 2.2);
    }
    g.putImageData(img, 0, 0);
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.globalAlpha = amount / 100 * .7;
  ctx.fillStyle = ctx.createPattern(fibreTile, 'repeat');
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.restore();
}

// A light standing in the frame falls off toward the corners. Same source-atop
// reasoning as the scanlines.
export function falloffPass(ctx, amount) {
  if (!amount) return;
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const g = ctx.createRadialGradient(w/2, h/2, Math.min(w,h) * .28, w/2, h/2, Math.hypot(w,h) * .56);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, `rgba(0,0,0,${(amount / 100 * .85).toFixed(3)})`);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// A handful of inks across a wide field reads as steps. `steps` fills between them,
// interpolating in OKLab so the middle of a jump keeps its chroma instead of sagging
// toward grey the way a straight sRGB blend does.
export function rampFrom(stops, steps) {
  if (!steps || steps <= stops.length) return stops;
  const s2l = c => c <= .04045 ? c/12.92 : ((c + .055)/1.055)**2.4;
  const l2s = c => c <= .0031308 ? 12.92*c : 1.055*c**(1/2.4) - .055;
  const lin = h => [1,3,5].map(k => parseInt(h.slice(k, k+2), 16)/255).map(s2l);
  const toLab = rgb => {
    const r = rgb[0], g = rgb[1], b = rgb[2];
    const l = .4122214708*r + .5363325363*g + .0514459929*b;
    const m = .2119034982*r + .6806995451*g + .1073969566*b;
    const q = .0883024619*r + .2817188376*g + .6299787005*b;
    const L = Math.cbrt(l), M = Math.cbrt(m), S = Math.cbrt(q);
    return [.2104542553*L + .7936177850*M - .0040720468*S,
            1.9779984951*L - 2.4285922050*M + .4505937099*S,
            .0259040371*L + .7827717662*M - .8086757660*S];
  };
  const fromLab = lab => {
    const L = lab[0], a = lab[1], b = lab[2];
    const l_ = L + .3963377774*a + .2158037573*b;
    const m_ = L - .1055613458*a - .0638541728*b;
    const s_ = L - .0894841775*a - 1.2914855480*b;
    const l = l_**3, m = m_**3, q = s_**3;
    return [4.0767416621*l - 3.3077115913*m + .2309699292*q,
            -1.2684380046*l + 2.6097574011*m - .3413193965*q,
            -.0041960863*l - .7034186147*m + 1.7076147010*q].map(l2s);
  };
  const span = stops.length - 1;
  const labs = stops.map(h => toLab(lin(h)));
  const out = [];
  for (let k = 0; k < steps; k++) {
    const u = k / (steps - 1) * span;
    const i0 = Math.min(span, Math.floor(u)), i1 = Math.min(span, i0 + 1);
    const w = u - i0;
    const lab = [0,1,2].map(j => labs[i0][j] + (labs[i1][j] - labs[i0][j]) * w);
    const to = v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0');
    out.push('#' + fromLab(lab).map(to).join(''));
  }
  return out;
}

// How far a wash pulls colour away from its own mark. Off costs nothing at all:
// every consequence is skipped, so existing scenes pay neither time nor difference.
export function washActive(wash) {
  return !!(wash && (wash.melt || wash.split || wash.band));
}

// Melt is measured in backing scale, not blur radius: the picture is drawn once and
// then loses resolution, so a quarter step is a real quarter of the pixels.
export function meltScale(melt) {
  return Math.pow(2, -(melt / 25));
}

// A melted layer is smooth by definition, so painting it at full size and then
// shrinking it throws away the whole full-size pass. The buffer is allocated
// small instead and the composite stretches it back: same picture, a fraction of
// the pixels.
export function layerScale(l) {
  const melt = l.ink?.wash?.melt ?? 0;
  return melt ? meltScale(melt) : 1;
}

// Fewer tonal steps than the ramp holds turns a continuous wash into flat plates
// with dithered edges, the way a screen separates a photograph into inks.
export function quantise(t, band) {
  if (!band) return t;
  return Math.round(t * band) / band;
}

const washScratch = [];
function scratchAt(i, w, h) {
  let c = washScratch[i];
  if (!c) c = washScratch[i] = document.createElement('canvas');
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  return c;
}

// Three tinted copies, each shifted a pixel or two: the channels stop lining up,
// which reads as a misregistered press or a cheap lens rather than a blur.
// Kept at 1:1 blits on purpose: compositing at half size needs three upscales, and
// measured slower than the plain three full-size passes.
function chromatic(ctx, px) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  const copy = scratchAt(0, w, h), tint = scratchAt(1, w, h);
  const cg = copy.getContext('2d'), tg = tint.getContext('2d');
  cg.clearRect(0, 0, w, h);
  cg.drawImage(ctx.canvas, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'lighter';
  for (const [color, dx] of [['#ff0000', -px], ['#00ff00', 0], ['#0000ff', px]]) {
    tg.globalCompositeOperation = 'source-over';
    tg.clearRect(0, 0, w, h);
    tg.drawImage(copy, 0, 0);
    tg.globalCompositeOperation = 'multiply';
    tg.fillStyle = color;
    tg.fillRect(0, 0, w, h);
    // multiply paints the whole frame, transparent parts included, so a sparse
    // layer would turn into a solid block. Keep only what the copy actually drew.
    tg.globalCompositeOperation = 'destination-in';
    tg.drawImage(copy, 0, 0);
    ctx.drawImage(tint, dx, 0);
  }
  ctx.globalCompositeOperation = 'source-over';
}

// The outline stops being a clean curve. The seed comes from where the mark sits, so
// a mark keeps the same torn edge from frame to frame.
function roughPath(p, x, y, a, b, amount) {
  const n = 16, sv = Math.round(x * 3.1 + y * 7.7);
  for (let k = 0; k < n; k++) {
    const t = TAU * k / n;
    const r = 1 + (hash(k, sv, 911) - .5) * amount / 100 * 1.1;
    const px = x + a * r * Math.cos(t), py = y + b * r * Math.sin(t);
    if (k) p.lineTo(px, py); else p.moveTo(px, py);
  }
  p.closePath();
}

// A character set read as a density ramp is only a ramp if it is ordered by the ink
// each glyph actually lays down, and hand-ordered sets are usually wrong: in
// `@%#*+=-:.` the colon carries more than the hyphen, and `·∘∙●◉◎` is out of order
// almost throughout. Measuring costs a handful of small reads once per set.
const inkCache = new Map(), orderCache = new Map();
let inkCanvas;
function inkOf(ch) {
  if (inkCache.has(ch)) return inkCache.get(ch);
  const S = 48;
  if (!inkCanvas) { inkCanvas = document.createElement('canvas'); inkCanvas.width = inkCanvas.height = S; }
  const g = inkCanvas.getContext('2d', {willReadFrequently: true});
  g.clearRect(0, 0, S, S);
  g.font = `700 ${S}px GridMono, ui-monospace, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.fillText(ch, S/2, S/2);
  const d = g.getImageData(0, 0, S, S).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 127) n++;
  inkCache.set(ch, n);
  return n;
}

function rampOrder(chars) {
  const key = chars.join('');
  if (!orderCache.has(key)) orderCache.set(key, [...chars].sort((a, b) => inkOf(a) - inkOf(b)));
  return orderCache.get(key);
}

export function renderLayer(ctx, scene, l, view, phase, pointer, image, focus, wakePoints) {
  const c = scene.canvas;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if (!l.density || !l.opacity || (l.mode === 'image' && !image)) return;
  ctx.save();
  ctx.setTransform(view.zoom,0,0,view.zoom,view.x,view.y);
  ctx.beginPath();
  ctx.rect(0,0,c.width,c.height);
  ctx.clip();
  const {w,h,dx,dy,i0,i1,j0,j1} = grid(c,l);
  const s = scene.seed + l.salt;
  const {lattice:lat, mark:mk, ink} = l;
  const glyph = l.shape === 'ascii' || l.shape === 'binary';
  const set = glyph ? Array.from(l.shape === 'binary' ? '01' : l.chars) : [];
  // Shading asks for a density ramp, and a set is only a ramp if it is ordered by
  // how much ink each glyph really lays down. A set left to shade is measured.
  const chars = glyph && mk.shade ? rampOrder(set) : set;
  const density = l.density/100;
  const inks = rampFrom(ink.colors.length ? ink.colors : [l.fill], ink.steps);
  const wash = ink.wash;
  const dither = ink.dither/100;
  const snap = SNAP[l.shape] && (mk.flow || mk.scatter) ? SNAP[l.shape] * RAD : 0;
  const weight = l.width || (l.hollow ? 1 : 0);
  const dep = l.depth;
  const strength = focus && l.mouse ? l.mouseStrength / 100 : 0;
  const radius = Math.min(c.width,c.height) * scene.interaction.radius;
  const trail = (scene.interaction.trail || 0) / 100;
  // One light for the frame. It only has something to fall on where height has a
  // face: around the focus the normal points outward, along a gradient it points up.
  // Height taken from the field has no face, so the light leaves it alone.
  const light = scene.light;
  const lx = light ? Math.cos(light.angle * RAD) : 0, ly = light ? Math.sin(light.angle * RAD) : 0;
  const lit = light && (dep.from === 'focus' || dep.from === 'gradient') ? 1 : 0;
  function litBy(x, y) {
    if (!lit) return 0;
    let nx = 0, ny = -1;
    if (dep.from === 'focus') {
      if (!focus) return 0;
      const ox = x - focus.x, oy = y - focus.y, len = Math.hypot(ox, oy) || 1;
      nx = ox / len; ny = oy / len;
    }
    return nx * lx + ny * ly;
  }
  function boost(x,y) {
    if (!strength) return 0;
    const d = Math.hypot(x - focus.x, y - focus.y);
    return d >= radius ? 0 : strength * (1 - d / radius)**2;
  }
  // The wake the pointer leaves behind: each past position still counts, less and
  // less. It is the same shape as the live boost, aged.
  function wake(x,y) {
    if (!trail || !wakePoints || !wakePoints.length) return 0;
    let w = 0;
    for (let k = 0; k < wakePoints.length; k++) {
      const p = wakePoints[k];
      const d = Math.hypot(x - p.x, y - p.y);
      if (d < radius) w = Math.max(w, p.life * (1 - d / radius)**2);
    }
    return w * trail;
  }
  ctx.lineWidth = weight || 1;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = l.stroke;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Glow is in artboard units; canvas shadows ignore the transform, so scale it here.
  ctx.shadowBlur = ink.glow * view.zoom;

  // One batch list per ink keeps a multi-ink layer as cheap as a single-colour one.
  const batches = inks.map(() => []), paths = inks.map(() => new Path2D()), counts = inks.map(() => 0);
  const walls = [];
  const texts = [];
  let fontSize;
  // Back-to-front drawing: a row is flushed as soon as it is complete, so the row
  // in front covers the one behind instead of merging into it.
  const rowOrder = dep.order === 'row';
  function flushRow() {
    if (!walls.length && !texts.length && !counts.some(n => n)) return;
    if (walls.length) {
      ctx.fillStyle = ctx.shadowColor = l.stroke;
      for (const w of walls) ctx.fill(w);
      walls.length = 0;
    }
    batches.forEach((list, k) => { if (!list.length) return; ctx.fillStyle = ctx.shadowColor = inks[k]; for (const p of list) ctx.fill(p); list.length = 0; });
    paths.forEach((p, k) => { ctx.fillStyle = ctx.shadowColor = inks[k]; ctx.fill(p); paths[k] = new Path2D(); counts[k] = 0; });
    for (const args of texts) paintGlyph(...args, 'fillText');
    texts.length = 0;
  }
  function paintGlyph(text, x, y, h, w, k, turn, method) {
    if (fontSize !== h) { fontSize = h; ctx.font = `700 ${h}px GridMono, ui-monospace, monospace`; }
    ctx.fillStyle = ctx.shadowColor = inks[k];
    if (turn) { ctx.save(); ctx.translate(x,y); ctx.rotate(turn); x = y = 0; }
    if (method) ctx[method](text,x,y,w);
    else {
      if (weight) ctx.strokeText(text,x,y,w);
      if (!l.hollow) ctx.fillText(text,x,y,w);
    }
    if (turn) ctx.restore();
  }
  // `axis` is the lattice's own direction at this cell: zero on a square grid, the
  // tangent on a polar one. Tiling marks snap relative to it so their ends still meet.
  function heading(x,y,i,j,axis) {
    let a = mk.turn * RAD;
    if (mk.scatter) a += (hash(i,j,s+47) - .5) * mk.scatter * RAD;
    if (mk.flow) {
      const e = Math.max(1, Math.min(dx, dy) / 2);
      const gx = field(l,c,s,x+e,y,i,j,phase,image) - field(l,c,s,x-e,y,i,j,phase,image);
      const gy = field(l,c,s,x,y+e,i,j,phase,image) - field(l,c,s,x,y-e,i,j,phase,image);
      if (gx || gy) a += Math.atan2(gy,gx) + Math.PI/2 - axis;
    }
    if (snap) a = Math.round(a / snap) * snap;
    return a + axis;
  }
  function tone(f, gate, x, y, i, j) {
    switch (ink.by) {
      case 'x': return x / c.width;
      case 'y': return y / c.height;
      case 'cell': return hash(i,j,s+67);
      default: return (f - gate) / Math.max(1e-6, 1 - gate);
    }
  }
  // `k` is the block span in cells; merged blocks are drawn as one larger mark.
  function add(x,y,i,j,gate,k = 1,axis = 0) {
    const f = field(l,c,s,x,y,i,j,phase,image);
    const d = dither ? bayer(i,j) * dither : 0;
    if (f + d * .5 < gate) return;
    // One height per cell; lift, spread, swell, shade and extrude all read it.
    const z = dep.lift || dep.spread || dep.swell || dep.shade || dep.extrude
      ? depthAt(dep, c, x, y, f, focus) : 0;
    if (z > 0) {
      if (dep.lift) y -= dep.lift * z;
      if (dep.spread && focus) {
        const R = Math.min(c.width,c.height) * dep.radius;
        const ox = x - focus.x, oy = y - focus.y, len = Math.hypot(ox,oy) || 1;
        const push = dep.spread/100 * R * z;
        x += ox/len * push; y += oy/len * push;
      }
    }
    const wk = wake(x, y);
    // A life cycle: born small, swelling fast, holding, then gone. `shimmer` decides
    // who is born when, so the field renews itself instead of breathing in unison.
    let lv = 1;
    if (l.field.life) {
      const lag = l.field.shimmer ? hash(i,j,s+131) * l.field.shimmer/100 : 0;
      const u = (((phase - lag) % 1) + 1) % 1;
      const env = u < .16 ? u / .16 : u > .72 ? (1 - u) / .28 : 1;
      lv = 1 - l.field.life / 100 * (1 - env);
    }
    const size = (1 - (1-f)*l.range/100) * (1 + dep.swell/100 * z) * (1 + .6*wk) * lv;
    const mw = (w + (k-1)*dx) * size, mh = (h + (k-1)*dy) * size;
    if (mh < .35) return;
    // `t` is where on the ramp a cell sits. A layer with a single ink has no ramp to
    // read, so it used to skip the computation and get 0 — but shade still hands the
    // field a glyph to draw from that value, so it picked the lightest character
    // everywhere and the picture collapsed to a field of dots.
    let t = readsTone(inks, mk.shade) ? tone(f,gate,x,y,i,j) + d : 0;
    // Shade turns height into ink: at 100 the colour comes only from how high the cell is.
    if (dep.shade) t = lerp(t, 1 - z, dep.shade/100);
    // A light to one side makes a height read as a surface: the flank turned toward
    // it brightens, the far flank falls into shadow. Only the focus and the gradient
    // have a face to light; a height taken from the field has none.
    if (lit && z > 0) t = clamp(t + litBy(x, y) * z * .5);
    // Fewer tonal steps than the ramp holds turns a wash into flat plates.
    if (wash.band) t = quantise(t, wash.band);
    // Sliding the ramp along the phase cycles the colour at the pace the field moves.
    if (ink.shift) { t += ink.shift/100 * phase; t -= Math.floor(t); }
    const n = Math.max(0, Math.min(inks.length - 1, Math.floor(t * inks.length)));
    const a = heading(x,y,i,j,axis);
    // A side wall behind the mark; rows drawn back to front so it hides what is behind.
    if (dep.extrude > 0 && z > 0) {
      const wall = new Path2D();
      wall.rect(x - mw/2, y - mh*0.20, mw, dep.extrude * z);
      walls.push(wall);
    }
    if (glyph) {
      // The glyph is drawn at random from the set by default, so a field only decides
      // which cells appear. With shade on, the field picks the glyph as well: dense
      // marks where it is bright and sparse where it is dark, so the picture reads
      // through character density instead of through colour alone. With arrow on, the
      // set is a ring of directions and the field's slope picks the heading.
      let g;
      if (mk.arrow) {
        const e = Math.max(1, Math.min(dx, dy) / 2);
        const gx = field(l,c,s,x+e,y,i,j,phase,image) - field(l,c,s,x-e,y,i,j,phase,image);
        const gy = field(l,c,s,x,y+e,i,j,phase,image) - field(l,c,s,x,y-e,i,j,phase,image);
        const n = chars.length;
        g = chars[(((Math.round(Math.atan2(gy, gx) / (TAU / n)) % n) + n) % n)];
      } else {
        const pick = mk.shade ? Math.max(0, Math.min(.9999, t)) : hash(i,j,s+34);
        g = chars[Math.floor(pick*chars.length)];
      }
      const args = [g,x,y,Math.max(1,Math.round(mh)),mw,n,a];
      if (l.union) texts.push(args);
      else paintGlyph(...args);
      return;
    }
    mark(paths[n],l,x,y,mw,mh,a);
    if (weight && !l.union) {
      ctx.fillStyle = ctx.shadowColor = inks[n];
      ctx.stroke(paths[n]);
      if (!l.hollow) ctx.fill(paths[n]);
      paths[n] = new Path2D();
    } else if (++counts[n] % 400 === 0) {
      batches[n].push(paths[n]);
      paths[n] = new Path2D();
    }
  }
  // Every lattice funnels through here: zone, density, pointer and the breathing gate.
  function visit(x,y,i,j,k,axis) {
    const b = boost(x,y), u = x/c.width, v = y/c.height;
    // One margin for both the rectangle and the zone, so a soft edge thins either.
    const m = Math.min(Math.min(u-l.bounds[0], l.bounds[2]-u, v-l.bounds[1], l.bounds[3]-v), margin(l.zone,u,v,s));
    const inside = m > 0;
    if (!inside && !b) return;
    // A soft edge does not stop the region, it lets it thin out toward its border.
    const fade = lat.soft && inside ? clamp(m * 100 / lat.soft) : 1;
    if (hash(i,j,s+1) >= (density+(1-density)*b) * (inside ? fade : b)) return;
    const gate = threshold(l, phase, l.field.shimmer ? hash(i,j,s+131) * l.field.shimmer/100 : 0);
    add(x,y,i,j,l.mode === 'image' ? gate : gate*(1-.65*b),k,axis);
  }
  function place(i,j) {
    let x = i*dx + l.x + (lat.offset && (j & 1) ? dx * lat.offset : 0), y = j*dy + l.y;
    if (lat.skew) x += (y - c.height/2) * lat.skew/100 * .4;
    if (lat.jitter) {
      x += (hash(i,j,s+211) - .5) * dx * lat.jitter/100;
      y += (hash(i,j,s+307) - .5) * dy * lat.jitter/100;
    }
    if (lat.wander) {
      // Jitter is a mark set down by hand; wander keeps moving it, so the field
      // drifts like plankton rather than sitting still.
      const k = lat.wander/100, u = i * .37 + phase * .9, v = j * .37 - phase * .7;
      x += (noise(u, v, s+401) - .5) * dx * k;
      y += (noise(u + 19.3, v + 7.1, s+409) - .5) * dy * k;
    }
    if (lat.stream) {
      // The field becomes a current. Each mark is carried along its slope and then
      // set back down, on its own beat, so the lattice stays a lattice and still flows.
      const e = Math.max(1, Math.min(dx, dy) / 2);
      const gx = field(l,c,s,x+e,y,i,j,phase,image) - field(l,c,s,x-e,y,i,j,phase,image);
      const gy = field(l,c,s,x,y+e,i,j,phase,image) - field(l,c,s,x,y-e,i,j,phase,image);
      const len = Math.hypot(gx, gy);
      if (len > 1e-6) {
        const u = (((phase + hash(i,j,s+503)) % 1) + 1) % 1;
        const k = (u - .5) * 1.7 * lat.stream / 100;
        x += gx/len * dx * k; y += gy/len * dy * k;
      }
    }
    return [x, y];
  }
  // Quadtree merging: a 4×4 block may stay whole, split into 2×2 blocks, or into cells.
  function block(i,j,k) {
    if (k > 1 && hash(i,j,s+k*17) >= lat.merge/100) {
      const q = k/2;
      for (const [a,b] of [[0,0],[q,0],[0,q],[q,q]]) block(i+a,j+b,q);
      return;
    }
    const [x, y] = place(i + (k-1)/2, j + (k-1)/2);
    visit(x,y,i,j,k,0);
  }
  // Cull marks that cannot enter the visible portion of a cropped artboard.
  const xa = Math.max(0,-view.x / view.zoom), ya = Math.max(0,-view.y / view.zoom);
  const xb = Math.min(c.width,(ctx.canvas.width-view.x)/view.zoom);
  const yb = Math.min(c.height,(ctx.canvas.height-view.y)/view.zoom);
  if (lat.polar) {
    const {cx, cy, count} = rings(c,l);
    const pad = Math.max(w, h) + weight + 1;
    for (let k = 0; k < count; k++) {
      const r = (k + .5) * dy, n = Math.max(1, Math.round(TAU * r / dx));
      if (Math.hypot(Math.max(xa - cx, 0, cx - xb), Math.max(ya - cy, 0, cy - yb)) > r + pad) continue;
      for (let i = 0; i < n; i++) {
        const t = TAU * (i + (lat.offset && (k & 1) ? lat.offset : 0)) / n;
        let rr = r + (lat.jitter ? (hash(i,k,s+307) - .5) * dy * lat.jitter/100 : 0);
        let tt = t;
        if (lat.wander) {
          // On rings the wander moves along the ring as well as across it, so the
          // angular part shrinks as the ring grows.
          const kw = lat.wander/100, u = i * .37 + phase * .9, v = k * .37 - phase * .7;
          rr += (noise(u, v, s+401) - .5) * dy * kw;
          tt += (noise(u + 19.3, v + 7.1, s+409) - .5) * kw * dx / Math.max(dx, rr);
        }
        const x = cx + rr*Math.cos(tt), y = cy + rr*Math.sin(tt);
        if (x < xa - pad || x > xb + pad || y < ya - pad || y > yb + pad) continue;
        visit(x,y,i,k,1,t + Math.PI/2);
      }
    }
  } else {
    const pad = weight + 1 + (lat.offset + lat.jitter/200) * dx;
    const lo = (a,p,offset,step) => Math.floor((a-p-offset)/step);
    const hi = (a,p,offset,step) => Math.floor((a+p-offset)/step);
    const jlo = Math.max(j0,lo(ya,h+pad,l.y,dy)), jhi = Math.min(j1,hi(yb,h+pad,l.y,dy));
    const ilo = Math.max(i0,lo(xa,w+pad,l.x,dx)), ihi = Math.min(i1,hi(xb,w+pad,l.x,dx));
    if (lat.merge) {
      for (let j = jlo & ~3; j <= jhi; j += 4) for (let i = ilo & ~3; i <= ihi; i += 4) block(i,j,4);
    } else {
      for (let j = jlo; j <= jhi; j++) {
        for (let i = ilo; i <= ihi; i++) visit(...place(i,j),i,j,1,0);
        if (rowOrder) flushRow();
      }
    }
  }
  if (strength && l.cut < 100 && scene.interaction.extraMarks) {
    const x0=l.x+dx/2, y0=l.y+dy/2, chance=density*density*(1-l.cut/100);
    const minX=Math.max(xa,focus.x-radius), maxX=Math.min(xb,focus.x+radius);
    const minY=Math.max(ya,focus.y-radius), maxY=Math.min(yb,focus.y+radius);
    for(let j=Math.ceil((minY-y0)/dy);j<=(maxY-y0)/dy;j++) {
      for(let i=Math.ceil((minX-x0)/dx);i<=(maxX-x0)/dx;i++) {
        const x=i*dx+x0, y=j*dy+y0;
        if(hash(i,j,s+59)<chance*boost(x,y)) add(x,y,i+6187,j+4051,threshold(l,phase));
      }
    }
  }
  paths.forEach((p, k) => batches[k].push(p));
  // Medial walls belong behind every cap of their row, so they go first when flushed.
  if (walls.length) {
    ctx.fillStyle = ctx.shadowColor = l.stroke;
    for (const w of walls) ctx.fill(w);
    walls.length = 0;
  }
  // Each further ink is printed slightly off register, like a second pass through a press.
  const [ox, oy] = ink.offset;
  const pass = op => {
    batches.forEach((list, k) => {
      ctx.fillStyle = ctx.shadowColor = inks[k];
      ctx.translate(ox*k, oy*k);
      for (const p of list) ctx[op](p);
      ctx.translate(-ox*k, -oy*k);
    });
    for (const args of texts) paintGlyph(...args, op+'Text');
  };
  if (l.union && weight) {
    pass('stroke');
    if (l.hollow) ctx.globalCompositeOperation = 'destination-out';
    pass('fill');
  } else if (!l.hollow && !rowOrder) pass('fill');

  // Channels that no longer line up read as a press out of register. The offset is
  // in buffer pixels, so it has to shrink with the buffer to land the same distance out.
  if (wash.split) chromatic(ctx, wash.split * layerScale(l));
  // Grain bites into the ink only, as if the paper showed through; empty cells stay clean.
  if (ink.grain) {
    ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = ink.grain / 100;
    ctx.fillStyle = grain(ctx);
    ctx.setTransform(1,0,0,1,0,0);
    ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
  }
  ctx.restore();
}
