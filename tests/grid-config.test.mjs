import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeScene} from '../src/config.mjs';
import {animated, backingSize, cells, depthAt, field, focusPoint, grid, makeSchedule, meltScale, quantise, rampFrom, readsTone, threshold, washActive} from '../src/renderer.mjs';

const raw = JSON.parse(await readFile(new URL('../scene.json', import.meta.url)));
const minimal = (layer = {}) => ({version: 1, layers: [{...layer}]});

test('the shipped scene has motion and a genuinely wide artboard', () => {
  const s = normalizeScene(raw);
  assert.ok(s.canvas.width / s.canvas.height >= 2.5);
  assert.equal(s.motion.autoplay, true);
  assert.ok(s.layers.some(l => l.speed > 0 && l.mode === 'snakes'));
});

test('schema defaults apply without mutating input and salt is stable by order', () => {
  const input = {version: 1, layers: [{}, {name: 'Signal', mouse: true}]};
  const result = normalizeScene(input);
  assert.deepEqual(input.layers, [{}, {name: 'Signal', mouse: true}]);
  assert.equal(result.layers[0].shape, 'dot');
  assert.equal(result.layers[0].salt, 0);
  assert.equal(result.layers[1].salt, 101);
});

test('bad fields are rejected instead of silently changing the art', () => {
  for (const input of [NaN, Infinity, '20', -1, 101]) {
    assert.throws(() => normalizeScene(minimal({density: input})), /layers\[0\]\.density/);
  }
  assert.throws(() => normalizeScene({...minimal(), version: 2}), /version/);
  assert.throws(() => normalizeScene(minimal({densitiy: 20})), /densitiy/);
  assert.throws(() => normalizeScene(minimal({mode: 'other'})), /mode/);
  assert.throws(() => normalizeScene({...minimal(), motion: null}), /motion/);
  assert.throws(() => normalizeScene({...minimal(), layers: []}), /layers/);
});

test('image mode requires a local raster filename, never a URL', () => {
  assert.throws(() => normalizeScene(minimal({mode: 'image'})), /image/);
  for (const image of ['https://host/shape.png', '../shape.png', '/shape.png', 'photo.svg', 'a.png?x=1']) {
    assert.throws(() => normalizeScene(minimal({mode: 'image', image})), /image/);
  }
  assert.equal(normalizeScene(minimal({mode:'image',image:'shape.png'})).layers[0].image,'shape.png');
});

test('renderer pitch is bounded and rejects configurations with excessive total grid work', () => {
  const s = normalizeScene(minimal({size: 4, gap: -20}));
  assert.equal(grid(s.canvas, s.layers[0]).dx, 3);
  assert.throws(() => normalizeScene({version: 1, canvas: {width: 4096, height: 4096}, layers: [{size: 4, gap: -20}]}), /grid budget/);
});

test('phase-driven fields move coherently while random fields do not drift', () => {
  const {canvas, layers: [l]} = normalizeScene(minimal({mode:'smooth'}));
  const staticValue = field(l, canvas, 9, 48, 26, 1, 1, l.phase);
  assert.equal(staticValue, field(l, canvas, 9, 48, 26, 1, 1, l.phase));
  assert.notEqual(staticValue, field(l, canvas, 9, 48, 26, 1, 1, l.phase + .3));
  const r = {...l, mode:'random'};
  assert.equal(field(r, canvas, 9, 48, 26, 1, 1, 0), field(r, canvas, 9, 48, 26, 1, 1, .3));
});

test('high-DPR layered scenes are bounded while common mobile sizes keep their resolution', () => {
  const large = backingSize(1920,388,3,17);
  assert.ok(large.width * large.height * 17 <= 12_000_000);
  assert.ok(Math.abs(large.width / large.height - 1920 / 388) < .02);
  assert.deepEqual(backingSize(370,388,2,5),{width:740,height:776});
  const huge = backingSize(4000,4000,3,1);
  assert.ok(huge.width * huge.height <= 4_000_000);
});

test('frame pacing carries remainder, preserves 6 fps speed, and resets after pause', () => {
  const pace = makeSchedule(24);
  const frames = Array.from({length: 61}, (_,i) => pace.step(i * (1000/60))).filter(t => t !== null);
  assert.equal(frames.length,25); // initial frame plus 24 updates over one second
  assert.ok(Math.abs(frames.reduce((a,b) => a+b,0) - 1) < .001);
  const slow = makeSchedule(6);
  assert.equal(slow.step(0),0);
  assert.ok(Math.abs(slow.step(170)-.170) < .001);
  slow.reset();
  assert.equal(slow.step(10_000),0);
});

test('the four optional dimensions default to the original look', () => {
  const [l] = normalizeScene(minimal()).layers;
  assert.deepEqual(l.field, {angle: 0, stretch: 1, center: [.5, .5], warp: 0, pulse: 0, shimmer: 0, life: 0, with: null,
    fold: {count: 1, angle: 0}});
  assert.deepEqual(l.lattice, {offset: 0, jitter: 0, merge: 0, polar: false, wander: 0, stream: 0, skew: 0, soft: 0});
  assert.deepEqual(l.mark, {turn: 0, scatter: 0, flow: false, shade: false, arrow: false, rough: 0});
  assert.deepEqual(l.ink, {colors: [], by: 'field', dither: 0, offset: [0, 0], glow: 0, grain: 0, steps: 0, shift: 0,
    wash: {melt: 0, split: 0, band: 0}});
  assert.equal(l.blend, 'normal');
});

test('a scene with no light has none, and every new default is inert', () => {
  const s = normalizeScene(minimal());
  assert.equal(s.light, null, 'omitting light must not light anything');
  assert.deepEqual([s.canvas.scanline, s.canvas.fibre, s.motion.ease, s.motion.stagger, s.interaction.trail], [0, 0, 0, 0, 0]);
});

test('nested dimensions validate strictly and name the offending path', () => {
  const ok = normalizeScene(minimal({mode: 'radial', shape: 'arc', blend: 'mask', bounds: [0, .2, .6, 1],
    field: {angle: -30, stretch: 4, warp: 40, pulse: 40, with: {mode: 'bands', op: 'subtract', scale: 30}},
    lattice: {offset: .5, jitter: 20, merge: 60}, mark: {scatter: 360, flow: true},
    ink: {colors: ['#112233', '#ddeeff'], by: 'y', dither: 80, offset: [2, -1], glow: 6, grain: 30}})).layers[0];
  assert.equal(ok.field.with.op, 'subtract');
  assert.equal(normalizeScene(minimal({scale: 77, field: {with: {}}})).layers[0].field.with.scale, 77);
  for (const [bad, where] of [
    [{palette: ['#000000']}, /palette/], [{angle: 10}, /angle/],
    [{field: {spin: 1}}, /field\.spin/], [{field: {with: {mode: 'image'}}}, /field\.with\.mode/],
    [{field: {with: {op: 'xor'}}}, /field\.with\.op/], [{lattice: {offset: 2}}, /lattice\.offset/],
    [{mark: {flow: 1}}, /mark\.flow/], [{ink: {colors: Array(7).fill('#000000')}}, /ink\.colors/],
    [{ink: {by: 'hue'}}, /ink\.by/], [{ink: {offset: [0]}}, /ink\.offset/], [{field: null}, /field/],
  ]) assert.throws(() => normalizeScene(minimal(bad)), where);
});

test('a character set is weight or direction, never both, and direction needs more than one', () => {
  // Two modes claiming the same string would have to agree on what a glyph means, and
  // they cannot: weight sorts by measured ink, direction reads the set as a ring.
  assert.throws(() => normalizeScene(minimal({shape: 'ascii', chars: '>\\v/<\\^/', mark: {shade: true, arrow: true}})),
    /either weight \(shade\) or direction \(arrow\)/);
  assert.throws(() => normalizeScene(minimal({shape: 'ascii', chars: '>', mark: {arrow: true}})),
    /at least two characters/);
  assert.doesNotThrow(() => normalizeScene(minimal({shape: 'ascii', chars: '>\\v/<\\^/', mark: {arrow: true}})));
  // A ring may be any size: four characters is four directions, not a broken eight.
  assert.doesNotThrow(() => normalizeScene(minimal({shape: 'ascii', chars: '>v<^', mark: {arrow: true}})));
});

test('life, stream, skew, soft, rough and fibre accept their range and refuse beyond it', () => {
  const l = normalizeScene(minimal({field: {life: 70}, lattice: {stream: 60, skew: 40, soft: 50}, mark: {rough: 80}})).layers[0];
  assert.deepEqual([l.field.life, l.lattice.stream, l.lattice.skew, l.lattice.soft, l.mark.rough], [70, 60, 40, 50, 80]);
  assert.equal(normalizeScene({version: 1, canvas: {fibre: 60}, layers: [{}]}).canvas.fibre, 60);
  for (const [bad, where] of [
    [{field: {life: 101}}, /field\.life/],
    [{lattice: {stream: 101}}, /lattice\.stream/],
    [{lattice: {skew: 101}}, /lattice\.skew/],
    [{lattice: {soft: 101}}, /lattice\.soft/],
    [{mark: {rough: 101}}, /mark\.rough/],
  ]) assert.throws(() => normalizeScene(minimal(bad)), where);
  assert.throws(() => normalizeScene({version: 1, canvas: {fibre: 101}, layers: [{}]}), /canvas\.fibre/);
});

test('melting refuses the two things that need edges, instead of drawing mush', () => {
  // Both were silent before: relief on a melted layer came out as a plaid with the
  // colour washed out, and per-layer grain came back coarse from the small buffer.
  const melted = {ink: {wash: {melt: 60}}};
  assert.throws(() => normalizeScene(minimal({...melted, depth: {lift: 40}})), /relief cannot be combined/);
  assert.throws(() => normalizeScene(minimal({...melted, depth: {swell: 120}})), /relief cannot be combined/);
  assert.throws(() => normalizeScene(minimal({...melted, depth: {shade: 60}})), /relief cannot be combined/);
  assert.throws(() => normalizeScene(minimal({ink: {grain: 40, wash: {melt: 60}}})), /per-layer grain/);
  // A depth object that asks for nothing is not relief, and sheet grain is fine.
  assert.doesNotThrow(() => normalizeScene(minimal({...melted, depth: {from: 'field'}})));
  assert.doesNotThrow(() => normalizeScene({version: 1, canvas: {grain: 40}, layers: [{...melted}]}));
});

test('fold, wander, shift, scanline and trail accept their range and refuse beyond it', () => {
  const s = normalizeScene({
    version: 1, canvas: {scanline: 60}, motion: {ease: 50, stagger: 40}, interaction: {trail: 70},
    layers: [{field: {fold: {count: 6, angle: 30}}, lattice: {wander: 40}, ink: {shift: 50}}],
  });
  assert.deepEqual([s.canvas.scanline, s.motion.ease, s.motion.stagger, s.interaction.trail], [60, 50, 40, 70]);
  assert.deepEqual(s.layers[0].field.fold, {count: 6, angle: 30});
  for (const [bad, where] of [
    [{field: {fold: {count: 13}}}, /field\.fold\.count/],
    [{field: {fold: {count: 0}}}, /field\.fold\.count/],
    [{lattice: {wander: 101}}, /lattice\.wander/],
    [{ink: {shift: 101}}, /ink\.shift/],
  ]) assert.throws(() => normalizeScene(minimal(bad)), where);
  for (const [bad, where] of [
    [{canvas: {scanline: 101}}, /canvas\.scanline/],
    [{motion: {ease: 101}}, /motion\.ease/],
    [{interaction: {trail: 101}}, /interaction\.trail/],
  ]) assert.throws(() => normalizeScene({version: 1, ...bad, layers: [{}]}), where);
});

test('geometric fields are exact and meet a second field by the chosen rule', () => {
  const {canvas, layers: [l]} = normalizeScene(minimal({mode: 'radial', scale: 100}));
  assert.equal(field(l, canvas, 3, 600, 192, 0, 0, 0), 1);
  assert.equal(field(l, canvas, 3, 600, 292, 0, 0, 0), 0);
  const pick = op => normalizeScene(minimal({mode: 'radial', scale: 100,
    field: {with: {mode: 'linear', scale: 100, op}}})).layers[0];
  const at = op => field(pick(op), canvas, 3, 600, 232, 0, 0, 0); // radial .6, linear .1
  assert.ok(Math.abs(at('union') - .6) < 1e-9);
  assert.ok(Math.abs(at('intersect') - .1) < 1e-9);
  assert.ok(Math.abs(at('subtract') - .5) < 1e-9);
  assert.ok(Math.abs(at('multiply') - .06) < 1e-9);
  for (const mode of ['bands', 'ripple', 'spiral', 'linear']) {
    const v = field({...l, mode}, canvas, 3, 400, 100, 0, 0, .2);
    assert.ok(v >= 0 && v <= 1, mode);
  }
});

test('direction and warp reshape a field; warp also lets a still field drift', () => {
  const {canvas, layers: [l]} = normalizeScene(minimal({mode: 'linear', scale: 200}));
  const turned = {...l, field: {...l.field, angle: 90}};
  assert.equal(field(l, canvas, 3, 100, 192, 0, 0, 0), field(l, canvas, 3, 1100, 192, 0, 0, 0));
  assert.notEqual(field(turned, canvas, 3, 100, 192, 0, 0, 0), field(turned, canvas, 3, 1100, 192, 0, 0, 0));
  assert.equal(animated(l), false);
  assert.equal(animated({...l, field: {...l.field, warp: 30}}), true);
  assert.equal(animated({...l, mode: 'ripple'}), true);
});

test('a layer that only drifts, flows, lives or slides still repaints', () => {
  // All four change on the phase clock alone. A layer that uses only one of them gates
  // nothing and sizes nothing, so it used to be judged static and frozen mid-motion —
  // the feature was there and invisible. Found by a preset reading 0 fps.
  // `linear` without warp is the one field that genuinely holds still.
  const [l] = normalizeScene(minimal({mode: 'linear', speed: .3})).layers;
  assert.equal(animated(l), false, 'a bare still layer must stay static');
  assert.equal(animated({...l, lattice: {...l.lattice, wander: 60}}), true);
  assert.equal(animated({...l, lattice: {...l.lattice, stream: 60}}), true);
  assert.equal(animated({...l, field: {...l.field, life: 80}}), true);
  assert.equal(animated({...l, ink: {...l.ink, shift: 50}}), true);
  // Skew, soft and rough are fixed per frame, so they must not buy a repaint.
  assert.equal(animated({...l, lattice: {...l.lattice, skew: 50, soft: 50}}), false);
  assert.equal(animated({...l, mark: {...l.mark, rough: 70}}), false);
});

test('a moving field repaints even when it is spent only on colour or on glyph choice', () => {
  // colour or on which glyph is drawn, but neither counted as a reason to repaint.
  const [l] = normalizeScene(minimal({mode: 'ripple', cut: 0, range: 0})).layers;
  assert.equal(animated(l), false, 'ripple with no cut, range or colours paints one thing');
  assert.equal(animated({...l, ink: {...l.ink, colors: ['#112233', '#445566']}}), true);
  assert.equal(animated({...l, mark: {...l.mark, arrow: true}}), true);
  assert.equal(animated({...l, mark: {...l.mark, flow: true}}), true);
  // A set with no colours falls back to fill, so by: field has nothing to vary.
  assert.equal(animated({...l, ink: {...l.ink, colors: [], by: 'field'}}), false);
});

test('shade reads the ramp position even when the layer has only one ink', () => {
  // A single ink has no ramp, so the tone used to be skipped and left at zero. Shade
  // reads that value to pick a glyph, so a shaded layer with no ink.colors drew the
  // lightest character in every cell — a preset meant to paint with weight came out as
  // a uniform field of dots. Found by rendering one.
  assert.equal(readsTone([0], false), false, 'one ink and no shade has nothing to read');
  assert.equal(readsTone([0], true), true, 'shade needs the tone even with one ink');
  assert.equal(readsTone([0, 1], false), true, 'a ramp is always worth reading');
});

test('pulse breathes on the shared phase clock and shimmer staggers it per cell', () => {
  const [l] = normalizeScene(minimal({cut: 50})).layers;
  assert.equal(threshold(l, .25), .5);
  const b = {...l, field: {...l.field, pulse: 50}};
  assert.ok(threshold(b, .25) > .5 && threshold(b, .75) < .5);
  assert.notEqual(threshold(b, .25, .3), threshold(b, .25));
  assert.equal(animated({...l, mode: 'random', cut: 0, speed: .2}), false);
  assert.equal(animated({...b, mode: 'random', cut: 0, speed: .2}), true);
});

test('a polar lattice is budgeted by its rings, not by the rectangle around them', () => {
  const s = normalizeScene(minimal({size: 4, gap: 4, lattice: {polar: true}}));
  const n = cells(s.canvas, s.layers[0]);
  const {i0, i1, j0, j1} = grid(s.canvas, s.layers[0]);
  assert.ok(n > 0 && n !== (i1 - i0 + 1) * (j1 - j0 + 1));
  assert.throws(() => normalizeScene(minimal({size: 1, gap: 2, lattice: {polar: true}})), /grid budget/);
});

// ---- focus and depth -------------------------------------------------------

const scene = (extra = {}) => normalizeScene({version: 1, layers: [{}], ...extra});

test('a scene without a focus block still follows the pointer exactly', () => {
  const s = scene();
  assert.deepEqual(s.focus, {drift: 0, cycle: 4.5, reach: 76, mouse: 100});
  assert.equal(focusPoint(s, 3, null), null, 'no pointer and no drift means no focus');
  assert.deepEqual(focusPoint(s, 3, {x: 90, y: 40}), {x: 90, y: 40, active: 1});
});

test('drift moves the focus on its own and never repeats', () => {
  const s = scene({focus: {drift: 80, mouse: 0}});
  const at = t => focusPoint(s, t, null);
  const seen = new Set();
  for (const t of [0, 1.1, 2.3, 3.7, 5.9]) {
    const p = at(t);
    assert.ok(p, 'a drifting focus exists without a pointer');
    assert.ok(Math.abs(p.active - .8) < 1e-9);
    seen.add(`${p.x.toFixed(3)},${p.y.toFixed(3)}`);
  }
  assert.equal(seen.size, 5, 'each sampled moment is a different point');
});

test('drift and pointer add up instead of one replacing the other', () => {
  const s = scene({focus: {drift: 80, mouse: 50}});
  const drift = focusPoint(s, 1.7, null);
  const mixed = focusPoint(s, 1.7, {x: 900, y: 300});
  assert.notEqual(mixed.x, drift.x, 'the pointer pulled the drifting point');
  assert.ok(mixed.x > drift.x && mixed.x < 900, 'it moved toward the pointer without jumping onto it');
});

test('depth reads height from the focus, a field or a gradient', () => {
  const base = scene({layers: [{depth: {lift: 40}}]}).layers[0].depth;
  assert.equal(base.from, 'focus');
  const focus = {x: 600, y: 192, active: 1};
  const at = (x, y) => depthAt(base, {width: 1200, height: 384}, x, y, .9, focus);
  assert.ok(at(600, 192) > .99, 'the cell under the focus is highest');
  assert.equal(at(1200, 384), 0, 'the rim is flat');

  const viaField = {...base, from: 'field'};
  assert.equal(depthAt(viaField, {width: 1200, height: 384}, 0, 0, .42, null), .42);
  const viaGradient = {...base, from: 'gradient'};
  assert.equal(depthAt(viaGradient, {width: 1200, height: 384}, 0, 0, 0, null), 1);
  assert.equal(depthAt(viaGradient, {width: 1200, height: 384}, 0, 384, 0, null), 0);
});

test('depth raises the grid budget instead of silently clipping', () => {
  // Extrude does not add cells, so the budget must not change.
  const plain = scene({layers: [{size: 12, gap: 5}]});
  const deep = scene({layers: [{size: 12, gap: 5, depth: {lift: 60, extrude: 40, order: 'row'}}]});
  assert.equal(cells(deep.canvas, deep.layers[0]), cells(plain.canvas, plain.layers[0]));
});

test('a height that occludes refuses blends that need the layers below', () => {
  assert.throws(() => scene({layers: [{blend: 'mask', depth: {order: 'row'}}]}), /depth\.order/);
  assert.throws(() => scene({layers: [{blend: 'knockout', depth: {order: 'row'}}]}), /depth\.order/);
  assert.throws(() => scene({layers: [{blend: 'screen', depth: {extrude: 30}}]}), /depth\.extrude/);
  // normal blend with both is fine
  assert.doesNotThrow(() => scene({layers: [{blend: 'normal', depth: {order: 'row', extrude: 30}}]}));
});

test('a layer whose depth reads the field keeps repainting', () => {
  // `bands` advances its phase, and depth.from: field reads that phase directly to set
  // height. With no gate to move, the old rule called the layer still and it froze.
  const s = scene({layers: [{
    mode: 'bands', speed: .25, cut: 0, range: 0, density: 100,
    depth: {from: 'field', swell: 400},
  }]});
  assert.equal(animated(s.layers[0]), true, 'field-driven depth must animate');

  // Without depth, a still field is still still: the old behaviour stands.
  const flat = scene({layers: [{mode: 'bands', speed: .25, cut: 0, range: 0}]});
  assert.equal(animated(flat.layers[0]), false);
});

test('gap can hold a different pitch on each axis', () => {
  // A single number keeps meaning both axes, so every existing scene is untouched.
  const one = scene({layers: [{size: 4, gap: 22}]}).layers[0];
  assert.equal(one.gap, 22);
  const g = grid({width: 1280, height: 384}, one);
  assert.equal(g.dy, 26);
  assert.equal(g.dx, 26);

  // A pair separates them: wide across, none down. That is what a ribbon needs —
  // the strands stay continuous while the gaps between them open up.
  const pair = scene({layers: [{size: 4, aspect: 1, gap: [22, 0]}]}).layers[0];
  const p = grid({width: 1280, height: 384}, pair);
  assert.equal(p.dx, 26, 'across keeps the wide pitch');
  assert.equal(p.dy, 4, 'down closes to the mark height, so rows touch');

  // Either half may be omitted, and a bad shape is refused like any other value.
  for (const bad of [[1], [1, 2, 3], ['a', 0], [0, null]]) {
    assert.throws(() => scene({layers: [{gap: bad}]}), /layers\[0\]\.gap/);
  }
});

test('few ink stops can become a continuous ramp', () => {
  // Six stops across a field leaves visible steps; `steps` fills between them.
  const stops = ['#141414', '#1a4a28', '#4a8a3c', '#efc255', '#ec6a4d', '#3f4bc4'];
  const asIs = scene({layers: [{ink: {colors: stops}}]}).layers[0].ink;
  assert.equal(asIs.steps, 0, 'omitted means no interpolation, so nothing changes');

  const ramp = rampFrom(stops, 24);
  assert.equal(ramp.length, 24);
  assert.equal(ramp[0], stops[0], 'the ramp must start on the first stop');
  assert.equal(ramp.at(-1), stops.at(-1), 'and end on the last');
  assert.equal(new Set(ramp).size, 24, 'every step is its own colour');

  // Steps land between the stops rather than on them: that is the whole point.
  const between = ramp.filter(c => !stops.includes(c)).length;
  assert.ok(between >= 18, `expected most steps to be new, got ${between}`);

  // A ramp through grey keeps its greys neutral instead of drifting warm.
  const grey = rampFrom(['#101010', '#f0f0f0'], 9);
  for (const c of grey) {
    const [r, g, b] = [1,3,5].map(k => parseInt(c.slice(k, k+2), 16));
    assert.ok(Math.abs(r - g) <= 1 && Math.abs(g - b) <= 1, `${c} drifted off grey`);
  }

  // Fewer steps than stops is not a ramp; the stops themselves are returned.
  assert.deepEqual(rampFrom(stops, 3), stops);

  // Bounds are enforced like any other field.
  assert.equal(scene({layers: [{ink: {steps: 48}}]}).layers[0].ink.steps, 48);
  for (const bad of [-1, 49, 2.5, 'many']) {
    assert.throws(() => scene({layers: [{ink: {steps: bad}}]}), /ink\.steps/);
  }
});

// ---- wash: colour that belongs to the neighbourhood, not to the mark -------

test('wash is off unless asked for, and every existing scene stays untouched', () => {
  const plain = scene({layers: [{ink: {steps: 24}}]}).layers[0].ink;
  assert.deepEqual(plain.wash, {melt: 0, split: 0, band: 0});
  // melt 0 means the pass is skipped entirely, so nothing is paid for it.
  assert.equal(washActive(plain.wash), false);

  assert.equal(washActive({melt: 1}), true, 'any melt turns it on');
  assert.equal(washActive({melt: 0, split: 2}), true, 'split works without melt');
  assert.equal(washActive({melt: 0, band: 8}), true, 'band works without melt');
});

test('wash validates each consequence on its own scale', () => {
  const ok = scene({layers: [{ink: {wash: {melt: 60, split: 3, band: 12}}}]}).layers[0].ink.wash;
  assert.equal(ok.melt, 60);
  for (const [bad, where] of [
    [{melt: 101}, /wash\.melt/], [{melt: -1}, /wash\.melt/], [{split: 5}, /wash\.split/],
    [{band: 49}, /wash\.band/], [{mlet: 10}, /wash\.mlet/],
  ]) {
    assert.throws(() => scene({layers: [{ink: {wash: bad}}]}), where);
  }
});

test('melt maps to a backing scale that is cheaper, never more expensive', () => {
  // 0 keeps the layer at full resolution; higher melt draws the same picture smaller.
  assert.equal(meltScale(0), 1);
  assert.ok(meltScale(100) < meltScale(50));
  for (const m of [0, 25, 50, 75, 100]) {
    const s = meltScale(m);
    assert.ok(s > 0 && s <= 1, `scale for melt ${m} must be within (0, 1]`);
  }
});

test('band quantises a continuous ramp into visible steps', () => {
  const t = 0.37;
  assert.equal(quantise(t, 0), t, 'band 0 leaves the value alone');
  assert.ok(quantise(t, 4) !== t, 'band 4 snaps to a step');
  assert.equal(quantise(0, 8), 0);
  assert.equal(quantise(1, 8), 1);
  // Every banded value must land inside the range it quantised from.
  for (const b of [2, 4, 8, 16]) {
    for (const v of [0.1, 0.33, 0.5, 0.71, 0.99]) {
      const q = quantise(v, b);
      assert.ok(q >= 0 && q <= 1, `quantise(${v}, ${b}) out of range`);
      assert.ok(Math.abs(q - v) <= 1 / b + 1e-9, `step too coarse at ${v}, ${b}`);
    }
  }
});

// ---- the bundled face -------------------------------------------------------

test('the renderer asks for a face the page actually ships', async () => {
  const {readFile} = await import('node:fs/promises');
  const css = await readFile(new URL('../src/hero.css', import.meta.url), 'utf8');
  const renderer = await readFile(new URL('../src/renderer.mjs', import.meta.url), 'utf8');
  const hero = await readFile(new URL('../src/hero.mjs', import.meta.url), 'utf8');

  // A generic `monospace` resolves differently on every machine, and in one real
  // browser it was not even monospaced: @ % # * M came out 40.28 / 38.52 / 23.6 /
  // 20.28 wide. Same seed, different picture. So the face has to be bundled.
  assert.match(css, /@font-face\s*\{[^}]*font-family:\s*"GridMono"/,
    'hero.css must declare the bundled face');
  const url = css.match(/url\("([^"]+\.woff)"\)/);
  assert.ok(url, 'the face must point at a woff file');
  const file = new URL(`../src/${url[1].replace('./', '')}`, import.meta.url);
  const bytes = await readFile(file);
  assert.ok(bytes.length > 4000, 'the woff looks truncated');
  assert.equal(bytes.subarray(0, 4).toString('latin1'), 'wOFF', 'not a woff container');

  // The renderer must name it first, with a fallback behind it.
  assert.match(renderer, /px GridMono,/, 'renderer must request GridMono');
  assert.match(renderer, /GridMono,[^`]*monospace/, 'a monospace fallback must follow');

  // And the first frame must wait for it: canvas does not reflow text when a font
  // arrives, so drawing early would keep the fallback shape.
  assert.match(hero, /document\.fonts\.load/, 'hero must wait for the face');

  // The licence travels with the file, as OFL requires.
  const licence = await readFile(new URL('../src/fonts/OFL.txt', import.meta.url), 'utf8');
  assert.match(licence, /SIL Open Font License/i);
});

// ---- the preset menu --------------------------------------------------------

test('the picker reads its list from the gallery, not a copy', async () => {
  const {readFile} = await import('node:fs/promises');
  const hero = await readFile(new URL('../src/hero.mjs', import.meta.url), 'utf8');
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // The page must have somewhere to put the menu.
  assert.match(html, /<select id="preset"/, 'index.html needs the select');

  // And the list has to come from presets/index.json, so adding a preset cannot
  // leave the menu listing a set that no longer exists.
  assert.match(hero, /presets\/index\.json/, 'menu must read the shared index');
  assert.match(hero, /searchParams\.set\('preset'/, 'choosing must rewrite the query');
  assert.match(hero, /searchParams\.delete\('preset'\)/, 'choosing Default must clear it');

  // A failed fetch must leave the picture alone rather than throw.
  const start = hero.indexOf('async function offerPresets');
  const end = hero.indexOf('\n}', hero.indexOf('select.addEventListener', start));
  const body = hero.slice(start, end);
  assert.match(body, /catch\s*\{/, 'a failed list fetch must be caught');
});
