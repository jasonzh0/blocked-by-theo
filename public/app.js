import { sharingLinks, launch } from './share.js';
import { drawBadge, drawBanner } from './badge.js?v=bricks1';
import { ago, wallRow, wallQuery, wallSummary } from './wall.js?v=bricks1';
const $ = id => document.getElementById(id);
const notice = msg => {
  $('notice').textContent = msg;
};

async function api(path, body) {
  const res = await fetch(
    '/api/' + path,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : { cache: 'no-store', signal: AbortSignal.timeout?.(10000) },
  );
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}

// ---- live feed -----------------------------------------------------------
const list = $('feed');
function hideFailedPhoto(img) {
  if (img.matches?.('.avatar img')) img.hidden = true;
}
document.addEventListener('error', event => hideFailedPhoto(event.target), true);
for (const img of document.querySelectorAll('.avatar img')) {
  if (img.complete && !img.naturalWidth) hideFailedPhoto(img);
}

const search = $('wall-search');
const jump = $('new-members');
const tools = $('wall-tools');
const hole = list.querySelector('.hole');
const unread = new Set();
let signedIn = false;
// The page scrolls as a whole. The wall counts as scrolled once bricks pass under its sticky tools.
function scrolled() {
  return tools && list.getBoundingClientRect().top < tools.offsetHeight - 1;
}
function updateJump() {
  if (!jump) return;
  jump.hidden = !unread.size;
  jump.textContent = '↑ ' + unread.size + ' new';
}
function markRead() {
  if (!unread.size) return;
  unread.clear();
  updateJump();
}
function goToTop() {
  markRead();
  if (scrolled()) tools.parentElement.scrollIntoView();
}
function filterWall() {
  const query = wallQuery(search?.value);
  // The empty slot invites a sign-in, so it leaves once that happens or a search starts.
  if (hole) hole.hidden = signedIn || !!query;
  let matches = 0,
    total = 0;
  for (const li of list.children) {
    if (!li.dataset.handle) continue;
    total++;
    const hidden = !li.dataset.handle.toLowerCase().includes(query);
    if (li.hidden !== hidden) li.hidden = hidden;
    if (!hidden) matches++;
  }
  const count = query ? matches + ' / ' + total : String(total);
  if ($('count').textContent !== count) $('count').textContent = count;
  const message = query && total && !matches ? 'No matching handles' : '';
  if (search && $('search-status').textContent !== message) $('search-status').textContent = message;
}
if (search) {
  search.closest('label').hidden = false;
  search.addEventListener('input', () => {
    goToTop();
    filterWall();
  });
  jump.addEventListener('click', goToTop);
  const onScroll = () => {
    if (unread.size && !scrolled()) markRead();
  };
  list.addEventListener('scroll', onScroll);
  window.addEventListener('scroll', onScroll);
  if (search.value) filterWall();
}

// A long wall starts folded so the sections below it stay within reach.
const bricks = $('bricks');
if (bricks && $('more')) {
  bricks.classList.add('clamp');
  $('more').onclick = () => bricks.classList.remove('clamp');
}
let summary;
function tally(entries) {
  const laid = $('laid');
  if (laid) {
    laid.textContent = entries.length;
    laid.setAttribute('class', 'd' + String(entries.length).length);
  }
  const html = wallSummary(entries);
  if ($('pile') && html !== summary) $('pile').innerHTML = summary = html;
}

function feed(entries) {
  // Keep the first visible member at the same screen position when bricks change above the reader.
  const reading = scrolled();
  const top = reading && tools.offsetHeight;
  const remaining = reading && new Set(entries.map(entry => entry.handle));
  const anchor =
    reading &&
    [...list.children].find(
      li => !li.hidden && remaining.has(li.dataset.handle) && li.getBoundingClientRect().bottom > top,
    );
  const before = anchor && anchor.getBoundingClientRect().top;
  list.querySelector('.empty')?.remove();
  const members = [...list.querySelectorAll('li[data-handle]')];
  const rows = new Map(members.map(li => [li.dataset.handle, li]));
  const template = document.createElement('template');
  let next = members[0] || null;
  for (const entry of entries) {
    let li = rows.get(entry.handle);
    const fresh = !li;
    if (
      !li ||
      li.querySelector('time')?.dataset.t !== String(entry.added) ||
      (li.querySelector('img')?.getAttribute('src') || null) !== (entry.avatar || null)
    ) {
      template.innerHTML = wallRow(entry);
      li = template.content.firstElementChild;
      if (!li) continue;
      if (fresh) {
        if (reading) unread.add(entry.handle);
        else if (!search?.value && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          li.className = 'new';
          li.addEventListener('animationend', () => li.classList.remove('new'), { once: true });
        }
      }
    } else {
      rows.delete(entry.handle);
    }
    if (li !== next) list.insertBefore(li, next);
    next = li.nextElementSibling;
  }
  for (const li of rows.values()) li.remove();
  if (!entries.length) list.insertAdjacentHTML('beforeend', '<li class="empty">no one yet</li>');
  tally(entries);
  filterWall();
  if (anchor?.isConnected) {
    const delta = anchor.getBoundingClientRect().top - before;
    if (delta) window.scrollBy(0, delta);
  }
  if (unread.size) {
    const query = wallQuery(search?.value);
    if (!reading || !scrolled()) unread.clear();
    else
      for (const name of unread) {
        if (!remaining.has(name) || !name.toLowerCase().includes(query)) unread.delete(name);
      }
    updateJump();
  }
}
// An older open page may load this script during a rollout.
const wallStatus = $('wall-status') || document.createElement('p');
if (!wallStatus.isConnected) {
  wallStatus.id = 'wall-status';
  wallStatus.setAttribute('role', 'status');
  list.before(wallStatus);
}
let latestPoll = 0;
async function poll() {
  const id = ++latestPoll;
  try {
    const { entries } = await api('list');
    if (id !== latestPoll) return;
    if (!Array.isArray(entries)) throw Error('Invalid wall');
    feed(entries);
    wallStatus.textContent = '';
  } catch {
    if (id !== latestPoll) return;
    list.querySelector('.empty')?.remove();
    wallStatus.textContent = list.querySelector('time')
      ? 'Updates paused. Retrying…'
      : 'Wall unavailable. Retrying…';
  }
}
setInterval(() => {
  if (!document.hidden) poll();
}, 15000);
function updateTimes() {
  if (document.hidden) return;
  for (const time of list.querySelectorAll('time')) {
    const label = 'joined ' + ago(Number(time.dataset.t));
    if (time.textContent !== label) time.textContent = label;
  }
}
setInterval(updateTimes, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  updateTimes();
  poll();
});

// Hide Theo's face if the avatar can't be loaded.
for (const img of document.querySelectorAll('img[src="/theo.jpg"]')) {
  const drop = () => (img.closest('.face') || img).remove();
  if (img.complete && !img.naturalWidth) drop();
  else img.addEventListener('error', drop);
}

// ---- results page -----------------------------------------------------------
const colors = ['#ff2d20', '#0a0a0a', '#ffb800', '#2f6bff', '#19c37d', '#ff5fa2'];
function confetti() {
  const canvas = $('confetti'),
    ctx = canvas.getContext?.('2d');
  if (!ctx || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const dpr = devicePixelRatio || 1,
    W = innerWidth,
    H = innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);
  const rand = (a, b) => a + Math.random() * (b - a);
  const piece = (x, y, vx, vy) => ({
    x,
    y,
    vx,
    vy,
    r: rand(0, 6.3),
    vr: rand(-0.25, 0.25),
    w: rand(6, 11),
    h: rand(10, 16),
    c: colors[Math.floor(Math.random() * colors.length)],
    t: rand(0, 6.3),
  });
  // Two cannons fire from the bottom corners, then a light rain follows.
  const bits = [];
  for (let i = 0; i < 110; i++) {
    bits.push(piece(0, H, rand(4, 13), rand(-24, -12)));
    bits.push(piece(W, H, -rand(4, 13), rand(-24, -12)));
  }
  let frame = 0;
  (function tick() {
    if (frame < 90 && frame % 3 === 0)
      for (let i = 0; i < 4; i++) bits.push(piece(rand(0, W), -20, rand(-1, 1), rand(1, 3)));
    ctx.clearRect(0, 0, W, H);
    let alive = 0;
    for (const b of bits) {
      b.vy = Math.min(b.vy + 0.38, 7);
      b.vx *= 0.985;
      b.t += 0.1;
      b.x += b.vx + Math.sin(b.t) * 0.8;
      b.y += b.vy;
      b.r += b.vr;
      if (b.y > H + 30) continue;
      alive++;
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.r);
      ctx.scale(1, Math.cos(b.t * 1.3));
      ctx.fillStyle = b.c;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      ctx.restore();
    }
    frame++;
    if (alive || frame < 90) requestAnimationFrame(tick);
  })();
}
const verdicts = {
  blocked: ['blocked.', 'theo noticed you'],
  free: ['not blocked.<br><span>yet.</span>', 'theo hasn’t noticed you'],
  unknown: ['couldn’t tell.', 'X didn’t give a clear answer · sign out and back in to retry'],
};
// ---- profile picture with the badge ------------------------------------------
function photo(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
const settle = promise => Promise.resolve(promise).catch(() => undefined);
let kitFor;
const downloads = [];
async function offer(link, canvas, name) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('Export failed');
  const url = URL.createObjectURL(blob);
  downloads.push(url);
  link.href = url;
  link.download = name;
}
// Draws both pictures. Without a photo the profile picture uses a silhouette and the banner a wall.
async function profileKit(who, avatar, banner) {
  const key = [who, avatar, banner].join(' ');
  if (kitFor === key) return;
  kitFor = key;
  $('kit').hidden = true;
  downloads.splice(0).forEach(url => URL.revokeObjectURL(url));
  const [face, header] = await Promise.all([
    avatar ? settle(photo(avatar)) : null,
    banner ? settle(photo(banner)) : null,
    settle(document.fonts?.load('800 64px Archivo')),
  ]);
  if (kitFor !== key) return;
  const name = who.slice(1) + '-blocked-by-theo';
  try {
    await offer($('banner-save'), drawBanner($('banner-art'), header || null), name + '-banner.png');
    // A profile photo that fails to load leaves its download out rather than offering a stranger's silhouette.
    const pictured = face !== undefined;
    if (pictured) await offer($('pfp-save'), drawBadge($('pfp-art'), face), name + '.png');
    $('pfp-art').hidden = $('pfp-save').hidden = !pictured;
    if (kitFor === key) $('kit').hidden = false;
  } catch {
    // The kit stays hidden if the browser can't export the canvas.
  }
}

let shown;
// Replaces the intro with the result for `who`. kind: blocked | free | unknown.
// `avatar` and `banner` are the signed-in account's photos, used for the downloads.
function showResult(kind, who, path, avatar, banner) {
  $('intro').hidden = true;
  $('result').hidden = false;
  $('result').className = kind;
  $('verdict').innerHTML = verdicts[kind][0];
  $('who').textContent = who;
  $('line').textContent = verdicts[kind][1];
  $('sharing').hidden = !path || kind === 'unknown';
  if (!$('sharing').hidden) {
    const blocked = kind === 'blocked';
    $('card').alt = who + (blocked ? ' got blocked by Theo.' : ' hasn’t been blocked by Theo. Yet.');
    $('card').onerror = () => {
      $('sharing').hidden = true;
    };
    $('card').src = path + '.png';
    $('save').href = path + '.png';
    $('save').download = who.slice(1) + (blocked ? '-blocked' : '-not-blocked') + '.png';
    const links = sharingLinks(kind, new URL(path, location.origin).href);
    $('share').href = links.share;
    $('quote').href = links.quote;
    $('original').href = launch;
    $('quote-text').value = links.result;
    $('quote').onclick = () => {
      $('quote-help').hidden = false;
    };
    $('quote-help').hidden = true;
  }
  if (kind === 'blocked') profileKit(who, avatar, banner);
  else {
    kitFor = null;
    $('kit').hidden = true;
  }
  if (kind === 'blocked' && shown !== kind) confetti();
  shown = kind;
}
if (location.hash === '#party') showResult('blocked', '@you', '/c/blocked/you/sample');
if (location.hash === '#notblocked') showResult('free', '@you', '/c/free/you/sample');

// ---- account -------------------------------------------------------------
async function update(action) {
  try {
    if (action) {
      await api('wall', { action });
      if (action === 'add') confetti();
      notice('');
      poll();
    }
    const me = await api('me');
    const { handle } = me;
    $('signout').hidden = !handle;
    signedIn = !!handle;
    filterWall();
    if (handle) {
      const kind = me.blocked === true ? 'blocked' : me.blocked === false ? 'free' : 'unknown';
      showResult(kind, '@' + handle, me.card, me.avatar, me.banner);
      const blocked = kind === 'blocked';
      $('remove').hidden = !me.onWall;
      $('add').hidden = !blocked || !!me.onWall;
    }
    return me;
  } catch (err) {
    notice(err.message);
  }
}
$('add').onclick = () => update('add');
$('remove').onclick = () => update('remove');
const params = new URLSearchParams(location.search);
if (params.has('error')) {
  const messages = new Map([
    ['rate', 'Too many sign-ins. Try again in a minute.'],
    ['daily', 'Today’s sign-in limit was reached. Try again after midnight UTC.'],
    ['paused', 'Sign-in is temporarily paused.'],
    ['cancelled', 'Sign-in cancelled.'],
    ['no_cookie', 'Please allow cookies and sign in again in this browser.'],
    ['stale_session', 'This sign-in has expired. Please try again.'],
  ]);
  notice(messages.get(params.get('why')) || 'X sign-in failed. Please try again.');
}
if (location.search) history.replaceState(null, '', '/' + location.hash);
poll();
update();
