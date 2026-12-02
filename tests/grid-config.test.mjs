import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {normalizeScene} from '../src/config.mjs';
import {field, grid, backingSize, makeSchedule} from '../src/renderer.mjs';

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
