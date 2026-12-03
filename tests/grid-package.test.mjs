import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// The dashboard image copies this repository's files one path at a time. A new
// top-level directory that the page fetches at runtime would silently 404 in
// production, which is exactly what happened when presets/ was added.
// The dashboard lives in its own repository, so this file is optional. Point
// GRID_HERO_DOCKERFILE at it when checking both together.
async function findDockerfile() {
  const candidates = [
    process.env.GRID_HERO_DOCKERFILE,
    new URL('../../glance/Dockerfile', import.meta.url).pathname,
    new URL('../../glance-repo/Dockerfile', import.meta.url).pathname,
  ].filter(Boolean);
  for (const c of candidates) {
    try { return await readFile(c, 'utf8'); } catch {}
  }
  return null;
}
const dockerfile = await findDockerfile();

const entry = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const hero = await readFile(new URL('../src/hero.mjs', import.meta.url), 'utf8');

test('every runtime path the page fetches is named in the image build', async t => {
  if (dockerfile === null) {
    t.skip('dashboard checkout not present; checked in the dashboard repository instead');
    return;
  }
  // Paths resolved relative to src/hero.mjs and index.html.
  const fetched = [...hero.matchAll(/`\.\.\/([a-z0-9_.-]+)\//g)].map(m => m[1]);
  const assets = [...entry.matchAll(/\.\/([a-z0-9_.-]+)\//g)].map(m => m[1]);
  const needed = new Set([...fetched, ...assets]);

  for (const dir of needed) {
    assert.ok(
      dockerfile.includes(`/src/${dir} /app/config/assets/grid/${dir}`),
      `src/${dir} is fetched at runtime but not copied into the image`,
    );
  }
});

test('the image does not carry build tooling or docs', async t => {
  if (dockerfile === null) {
    t.skip('dashboard checkout not present; checked in the dashboard repository instead');
    return;
  }
  // Runtime directories are the ones the page actually fetches, checked above.
  // Everything else here is tooling, and shipping it would only bloat the image.
  for (const dir of ['scripts', 'tests', 'docs']) {
    assert.ok(!dockerfile.includes(`/src/${dir} /app/config/assets/grid/${dir}`),
      `${dir}/ is build tooling and must not be copied into the image`);
  }
});
