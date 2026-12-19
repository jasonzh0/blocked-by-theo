import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arcLayout } from '../public/badge.js';
import { bannerURL, portraitURL } from '../public/wall.js';

test('badge text is centred on the bottom of the circle and reads left to right', () => {
  const r = 344;
  const widths = [40, 30, 50, 30];
  const angles = arcLayout(widths, r, 10);
  for (let i = 1; i < angles.length; i++) assert.ok(angles[i] < angles[i - 1]);
  const left = angles[0] + widths[0] / 2 / r,
    right = angles.at(-1) - widths.at(-1) / 2 / r;
  assert.ok(Math.abs(left + right - Math.PI) < 1e-9);
  assert.ok(Math.abs((left - right) * r - (150 + 3 * 10)) < 1e-9);
});

test('badge gaps can differ between neighbours', () => {
  const [a, b, c] = arcLayout([20, 20, 20], 100, [40, 0]);
  assert.ok(Math.abs((a - b) * 100 - 60) < 1e-9);
  assert.ok(Math.abs((b - c) * 100 - 20) < 1e-9);
  assert.deepEqual(arcLayout([10], 100), [Math.PI / 2]);
});

test('the badge uses the 400px photo and only from X’s image host', () => {
  const base = 'https://pbs.twimg.com/profile_images/123/photo';
  assert.equal(portraitURL(base + '_normal.jpg'), base + '_400x400.jpg');
  assert.equal(portraitURL(base + '_bigger.png'), base + '_400x400.png');
  assert.equal(portraitURL(base + '.jpg'), base + '.jpg');
  assert.equal(portraitURL('https://example.org/profile_images/123/photo_normal.jpg'), null);
  assert.equal(portraitURL(null), null);
});

test('the banner uses the 1500 × 500 header photo and only from X’s image host', () => {
  const base = 'https://pbs.twimg.com/profile_banners/123/1690213128';
  assert.equal(bannerURL(base), base + '/1500x500');
  assert.equal(bannerURL(base + '/600x200'), base + '/1500x500');
  assert.equal(bannerURL(base + '/1500x500'), base + '/1500x500');
  assert.equal(bannerURL('https://pbs.twimg.com/profile_images/123/photo.jpg'), null);
  assert.equal(bannerURL(base + '/../x'), null);
  assert.equal(bannerURL(undefined), null);
});
