import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = p => readFile(join(root, p), 'utf8');

// The bench embeds a copy of the renderer so it runs from file:// with no
// server. That copy goes stale the moment src/ changes, which is exactly how
// the previous bench ended up supporting only the old schema. Recompute the
// same fingerprint the build script writes and compare.
test('docs/scene-lab.html matches the current sources', async () => {
  const lab = await read('docs/scene-lab.html');
  const declared = lab.match(/<!-- grid-hero-lab:([0-9a-f]{16}) -->/);
  assert.ok(declared, 'bench is missing its build fingerprint');

  const [renderer, config, hero, css, markup] = await Promise.all([
    read('src/renderer.mjs'), read('src/config.mjs'), read('src/hero.mjs'),
    read('src/hero.css'), read('index.html'),
  ]);

  const index = JSON.parse(await read('presets/index.json'));
  const presets = [];
  for (const meta of index) {
    presets.push({slug: meta.slug, title: meta.title, name: meta.name, size: meta.size,
      scene: JSON.parse(await read(`presets/${meta.slug}.json`))});
  }
  const defaultScene = JSON.parse(await read('scene.json'));

  const expected = createHash('sha256')
    .update(renderer).update(config).update(hero).update(css).update(markup)
    .update(JSON.stringify(presets)).update(JSON.stringify(defaultScene))
    .digest('hex').slice(0, 16);

  assert.equal(declared[1], expected,
    'docs/scene-lab.html is stale — run `node scripts/build-scene-lab.mjs`');
});

test('the bench inlines the current shape and mode vocabulary', async () => {
  const lab = await read('docs/scene-lab.html');
  // A vocabulary check catches a rebuild that silently dropped a block.
  for (const token of ['rounded-star', 'truchet', 'riso-sun', 'normalizeScene', 'renderLayer']) {
    assert.ok(lab.includes(token), `bench should mention ${token}`);
  }
  assert.ok(!/import\.meta/.test(lab), 'bench must run as a classic script, so no import.meta');
  assert.ok(lab.includes('mount(normalizeScene('), 'frames must normalise before mounting');
});
