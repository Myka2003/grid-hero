import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {normalizeScene, presetFromSearch} from '../src/config.mjs';

const dir = new URL('../presets/', import.meta.url);
const index = JSON.parse(await readFile(new URL('index.json', dir), 'utf8'));

test('every bundled preset validates and index lists them all', async () => {
  const files = (await readdir(dir)).filter(f => f.endsWith('.json') && f !== 'index.json');
  assert.equal(index.length, files.length, 'index and files disagree');
  for (const entry of index) {
    const raw = JSON.parse(await readFile(new URL(`${entry.slug}.json`, dir), 'utf8'));
    const scene = normalizeScene(raw);
    assert.ok(scene.layers.length >= 1, `${entry.slug} has no layers`);
    assert.ok(scene.canvas.width > scene.canvas.height || scene.canvas.height >= 700,
      `${entry.slug} is neither wide nor a tall poster`);
    assert.equal(scene.label.title, entry.name, `${entry.slug} subtitle differs from index`);
    // The menu shows these, so a preset rebuilt with more layers must update its entry.
    // Editing a preset file alone left five of them claiming one layer while drawing two.
    assert.equal(entry.layers, scene.layers.length, `${entry.slug} layer count differs from index`);
    assert.equal(entry.size, `${scene.canvas.width}x${scene.canvas.height}`, `${entry.slug} size differs from index`);
  }
});

test('presets that must nest share one salt; independent layers do not collide', async () => {
  const bloom = normalizeScene(JSON.parse(await readFile(new URL('pixel-bloom.json', dir), 'utf8')));
  const salts = bloom.layers.slice(0, 3).map(l => l.salt);
  assert.equal(new Set(salts).size, 1, 'concentric blooms must share a salt');

  const contours = normalizeScene(JSON.parse(await readFile(new URL('contours.json', dir), 'utf8')));
  const distinct = contours.layers.map(l => l.salt);
  assert.equal(new Set(distinct).size, distinct.length, 'isoline layers must not overlap exactly');
});

test('preset lookup only accepts slugs', () => {
  assert.equal(presetFromSearch(''), null);
  assert.equal(presetFromSearch('?other=1'), null);
  assert.equal(presetFromSearch('?preset=contours'), 'contours');
  assert.equal(presetFromSearch('?preset=column-rain'), 'column-rain');
  for (const bad of ['../scene', 'a/b', 'Contours', 'contours.json', '-lead', 'x'.repeat(49), 'a b']) {
    assert.throws(() => presetFromSearch(`?preset=${encodeURIComponent(bad)}`), /not a preset slug/);
  }
});
