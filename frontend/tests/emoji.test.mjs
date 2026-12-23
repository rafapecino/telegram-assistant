import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {DRAWN_HATS, FESTIVE_THEMES} from '../src/festive.ts';

test('cada emoji que dibuja el panel tiene su imagen, y no sobra ninguna', () => {
  const root = new URL('../', import.meta.url);
  const app = readdirSync(new URL('src/', root)).filter((name) => name.endsWith('.tsx'))
    .map((name) => readFileSync(new URL(`src/${name}`, root), 'utf8')).join('\n');
  const weather = app.slice(app.indexOf('function weatherEmoji'), app.indexOf('const weekday'));
  const festive = FESTIVE_THEMES.flatMap(({hat, ornaments, passers = []}) => [hat, ...ornaments, ...passers.flatMap(({emoji, rider}) => [emoji, rider])])
    .filter((emoji) => emoji && !DRAWN_HATS.includes(emoji));
  const used = new Set([
    ...festive,
    ...[...app.matchAll(/<Emoji>([^<{]+)<\/Emoji>/g), ...app.matchAll(/emoji:'([^']+)'/g), ...weather.matchAll(/return '([^']+)'/g)].map((match) => match[1]),
  ].map((emoji) => `${[...emoji].map((character) => character.codePointAt(0).toString(16)).join('-')}.webp`));
  assert.ok(used.size > 25);
  for (const file of used) assert.ok(existsSync(new URL(`public/emoji/${file}`, root)), `falta ${file}`);
  assert.deepEqual(readdirSync(new URL('public/emoji/', root)).filter((name) => name.endsWith('.webp') && !used.has(name)), []);
});
