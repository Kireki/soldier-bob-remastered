import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import data from './game-data.json' with { type: 'json' };

test('all game media exist at project-relative paths with matching case', () => {
  const files = new Set(readdirSync(new URL('../public/', import.meta.url), { recursive: true })
    .map(file => './' + file.replaceAll('\\', '/')));
  for (const url of Object.values(data.media)) {
    assert.ok(files.has(url), `Missing game asset: ${url}`);
  }
  for (const [name, texture] of Object.entries(data.textures)) {
    assert.equal(texture.url, data.media[name], name);
  }
});
