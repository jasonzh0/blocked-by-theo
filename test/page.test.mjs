import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { wallSummary } from '../public/wall.js';
import { page } from '../src/page.mjs';

const origin = 'https://wall.example';
const now = Date.now();
const entries = ['Newest', 'Middle', 'Oldest'].map((handle, i) => ({ handle, added: now - i * 1000 }));

test('the headline marks the visitor and leaves Theo’s portrait clear', () => {
  const headline = page(origin, true, []).match(/<h1>[\s\S]+?<\/h1>/)[0];
  assert.match(headline, /class="you">[\s\S]+class="ban"[\s\S]+<\/span><br>/);
  assert.match(headline, /<span class="face"><img src="\/theo\.jpg" alt=""><\/span>/);
  assert.equal(headline.replace(/<svg[\s\S]+?<\/svg>|<[^>]+>/g, ''), 'blocked by @theo?');
});

test('the homepage counts the bricks and names the newest member', () => {
  const home = page(origin, true, entries);
  assert.match(home, /id="laid" class="d1"[^>]*>3</);
  assert.match(home, /id="pile">.*<b>3 blocked so far<\/b> latest: @Newest</);
  const unavailable = page(origin, true, null);
  assert.match(unavailable, /id="laid" class="d0"[^>]*><\/text>/);
  assert.match(unavailable, /id="pile"><\/p>/);
});

test('the empty slot offers sign-in and stays out of the member list', () => {
  const home = page(origin, true, entries);
  assert.match(home, /<ol id="feed"><li class="hole"><form action="\/auth\/start" method="post"><button >/);
  assert.equal(home.match(/<li data-handle=/g).length, 3);
  assert.equal(page(origin, false, entries).match(/<button disabled>/g).length, 2);
});

test('the profile picture and banner downloads wait for a blocked result', () => {
  const home = page(origin, true, entries);
  const kit = home.match(/<div id="kit" hidden>[\s\S]+?<\/small>/)?.[0];
  assert.ok(kit);
  assert.match(kit, /<canvas id="banner-art" width="1500" height="500"/);
  assert.match(kit, /<canvas id="pfp-art" width="800" height="800"/);
  assert.match(kit, /<a id="pfp-save" download>[\s\S]+<a id="banner-save" download>/);
});

test('the wall summary shows at most five valid members, newest first', () => {
  assert.equal(wallSummary([]), '');
  const many = Array.from({ length: 7 }, (_, i) => ({ handle: 'member' + i, added: now - i }));
  const summary = wallSummary([
    { handle: '"><script>', added: now },
    { handle: 'Photo', added: now, avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' },
    { handle: 'Elsewhere', added: now, avatar: 'https://example.org/a.jpg' },
    ...many,
  ]);
  assert.equal(summary.match(/class="avatar"/g).length, 5);
  assert.match(summary, /<b>9 blocked so far<\/b> latest: @Photo</);
  assert.ok(summary.includes('src="https://pbs.twimg.com/profile_images/1/a_bigger.jpg"'));
  assert.doesNotMatch(summary, /script|example\.org/);
});

test('the stylesheet keeps within the content security policy', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const [, target] of css.matchAll(/url\(\s*['"]?([^'")]+)/g)) {
    assert.match(target, /^\/[\w./-]+$/);
    readFileSync(new URL('../public' + target, import.meta.url));
  }
  assert.doesNotMatch(page(origin, true, entries), / style=|<style/);
});
