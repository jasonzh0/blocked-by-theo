import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/worker.mjs';

const origin = 'https://blockedbytheo.com';
function fixture(t) {
  const db = new DatabaseSync(':memory:');
  const migrations = new URL('../migrations/', import.meta.url);
  for (const file of readdirSync(migrations)
    .filter(name => name.endsWith('.sql'))
    .sort()) {
    db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  t.after(() => db.close());
  const allow = { limit: async () => ({ success: true }) };
  const env = {
    WORKER_ALIAS: 'example.workers.dev',
    START_LIMIT: allow,
    SIGNIN_LIMIT: allow,
    API_LIMIT: allow,
    WALL_LIMIT: allow,
    LOGIN_PER_MINUTE: '20',
    LOGIN_PER_DAY: '250',
    X_CLIENT_ID: 'client',
    X_CLIENT_SECRET: 'secret',
    DB: {
      prepare(query) {
        const stmt = db.prepare(query);
        return {
          first: () => stmt.get() || null,
          bind: (...args) => ({
            first: () => stmt.get(...args) || null,
            all: () => ({ results: stmt.all(...args) }),
            run: () => ({ meta: stmt.run(...args) }),
          }),
        };
      },
      batch: statements => statements.map(s => s.run()),
    },
  };
  function request(path, cookie = '', data) {
    return worker.fetch(
      new Request(origin + path, {
        method: data ? 'POST' : 'GET',
        headers: { cookie, origin, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      }),
      env,
    );
  }
  const list = async () => (await (await request('/api/list')).json()).entries;
  const getCookie = r => r.headers.get('set-cookie').split(';')[0];
  // theoPosts: how many of Theo's posts X returns to this user (0 = blocked), or null for an X error.
  async function connect(
    username = 'Alice',
    id = '123',
    theoPosts = 0,
    expectedError = null,
    profileReply = null,
    avatar = null,
    banner = null,
  ) {
    const start = await request('/auth/start', '', {});
    assert.equal(start.status, 303);
    const url = new URL(start.headers.get('Location'));
    assert.equal(url.origin, 'https://x.com');
    assert.equal(url.searchParams.get('scope'), 'tweet.read users.read');
    assert.equal(url.searchParams.get('redirect_uri'), origin + '/auth/callback');
    const sid = getCookie(start);
    const path = '/auth/callback?code=example&state=' + url.searchParams.get('state');
    const mock = t.mock.method(globalThis, 'fetch', async (addr, options) => {
      if (addr === 'https://api.x.com/2/oauth2/token') {
        const proof = createHash('sha256').update(options.body.get('code_verifier')).digest('base64url');
        assert.equal(proof, url.searchParams.get('code_challenge'));
        return Response.json({ access_token: 'mock' });
      }
      assert.equal(options.headers.Authorization, 'Bearer mock');
      if (addr === 'https://api.x.com/2/users/me?user.fields=profile_image_url,profile_banner_url')
        return Response.json({
          data: { id, username, profile_image_url: avatar, profile_banner_url: banner },
        });
      if (profileReply && addr.startsWith('https://api.x.com/2/users/by/username/theo'))
        return profileReply(new URL(addr));
      if (addr.startsWith('https://api.x.com/2/users/by/username/theo'))
        return Response.json({
          data: { id: '999', username: 'theo', most_recent_tweet_id: '42', protected: false },
        });
      assert.equal(addr, 'https://api.x.com/2/users/999/tweets?max_results=5');
      if (theoPosts === null) return new Response('{}', { status: 503 });
      if (typeof theoPosts === 'object') return Response.json(theoPosts);
      return Response.json({
        meta: { result_count: theoPosts },
        data: Array.from({ length: theoPosts }, () => ({ id: '42' })),
      });
    });
    const result = await request(path, sid);
    mock.mock.restore();
    if (expectedError) {
      assert.equal(result.headers.get('Location'), '/?error=login&why=' + expectedError);
      assert.equal(mock.mock.callCount(), 1, 'stopped before paid reads');
      return;
    }
    assert.equal(result.headers.get('Location'), '/?checked');
    assert.match(result.headers.get('set-cookie'), /Max-Age=86400(?:;|$)/);
    const cookie = getCookie(result);
    assert.notEqual(cookie, sid);
    return cookie;
  }
  const clearChecks = () => db.exec('DELETE FROM checks');
  return { request, connect, list, env, db, clearChecks };
}
const add = () => ({ action: 'add' });
const remove = () => ({ action: 'remove' });
const me = async (request, sid) => (await request('/api/me', sid)).json();

test('disabled deployment offers no sign-in', async t => {
  const { request, env } = fixture(t);
  delete env.X_CLIENT_SECRET;
  const html = await (await request('/')).text();
  assert.match(html, /button disabled/);
  assert.equal((await request('/auth/start', '', {})).status, 503);
});
test('a blocked sign-in joins the wall; removal sticks across sign-ins; adding back works', async t => {
  const { request, connect, list } = fixture(t);
  const sid = await connect('Alice', '1', 0);
  const entries = await list();
  assert.deepEqual(
    entries.map(e => e.handle),
    ['Alice'],
  );
  assert.deepEqual(Object.keys(entries[0]).sort(), ['added', 'handle']);
  assert.equal((await me(request, sid)).onWall.handle, 'Alice');
  assert.equal((await request('/api/wall', sid, remove())).status, 200);
  assert.deepEqual(await list(), []);
  const again = await connect('Alice', '1', 0);
  assert.deepEqual(await list(), [], 'signing in again does not undo a removal');
  assert.equal((await request('/api/wall', again, add())).status, 200);
  assert.deepEqual(
    (await list()).map(e => e.handle),
    ['Alice'],
  );
  await connect('Alice', '1', 0);
  assert.equal((await list()).length, 1, 'staying on the wall after adding back');
});
test('a renamed member keeps their spot under the new handle', async t => {
  const { connect, list } = fixture(t);
  await connect('Alice', '1', 0);
  const before = (await list())[0];
  await connect('NewName', '1', 0);
  assert.deepEqual(await list(), [{ handle: 'NewName', added: before.added }]);
});
test('only accounts X shows as blocked are on the wall or can add themselves', async t => {
  const { request, connect, list } = fixture(t);
  const notBlocked = await connect('Bob', '2', 5);
  assert.equal((await me(request, notBlocked)).blocked, false);
  assert.equal((await request('/api/wall', notBlocked, add())).status, 403);
  const unknown = await connect('Carol', '3', null);
  assert.equal((await me(request, unknown)).blocked, null);
  assert.equal((await request('/api/wall', unknown, add())).status, 403);
  assert.deepEqual(await list(), []);
  const sid = await connect('Dana', '4', 0);
  assert.equal((await request('/api/wall', sid, { action: 'other' })).status, 400);
});
test('a later sign-in that shows no block takes the member off; an unclear one does not', async t => {
  const { connect, list, clearChecks } = fixture(t);
  await connect('Alice', '1', 0);
  clearChecks();
  await connect('Alice', '1', null);
  assert.equal((await list()).length, 1);
  clearChecks();
  await connect('Alice', '1', 5);
  assert.deepEqual(await list(), []);
});
test('same-origin form posts work even when the browser sends Origin: null', async t => {
  const { env } = fixture(t);
  const post = headers => worker.fetch(new Request(origin + '/auth/start', { method: 'POST', headers }), env);
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'same-origin' })).status, 303);
  assert.equal((await post({ origin: 'null', 'sec-fetch-site': 'cross-site' })).status, 403);
  assert.equal((await post({ origin: 'https://evil.example' })).status, 403);
});
test('wall listings never expire on their own', async t => {
  const { connect, list, db, env } = fixture(t);
  await connect('Alice', '1', 0);
  await worker.scheduled(null, env);
  assert.equal((await list()).length, 1);
  assert.equal(db.prepare('SELECT expires FROM wall').get().expires, 8640000000000000);
});
test('sessions expire after 24 hours and are cleaned up hourly', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { request, connect, db, env } = fixture(t);
  const sid = await connect('Alice', '1', 0);
  now += 86_400_000 - 1;
  assert.equal((await me(request, sid)).handle, 'Alice');
  now += 1;
  assert.equal((await me(request, sid)).handle, null);
  await worker.scheduled(null, env);
  assert.equal(db.prepare('SELECT count(*) AS n FROM sessions').get().n, 0);
});

test('repeat sign-ins within 10 minutes reuse the last X check', async t => {
  const { connect, db } = fixture(t);
  await connect('Alice', '1', 0);
  assert.equal(db.prepare('SELECT blocked FROM checks').get().blocked, 1);
  // X now says "not blocked", but the stored answer is still fresh, so it is reused.
  await connect('Alice', '1', 5);
  assert.equal(db.prepare('SELECT blocked FROM checks').get().blocked, 1);
});
test('rate limits: sign-in, API and wall changes', async t => {
  const { request, connect, env } = fixture(t);
  const sid = await connect('Alice', '1', 0);
  const deny = { limit: async () => ({ success: false }) };
  env.SIGNIN_LIMIT = deny;
  const start = await request('/auth/start', '', {});
  assert.equal(start.status, 303);
  assert.equal(start.headers.get('Location'), '/?error=login&why=rate');
  env.WALL_LIMIT = deny;
  assert.equal((await request('/api/wall', sid, { action: 'remove' })).status, 429);
  env.API_LIMIT = deny;
  assert.equal((await request('/api/list')).status, 429);
});

test('bookmarks and insecure visits land on the registered HTTPS origin before login', async t => {
  const { env } = fixture(t);
  for (const alias of [
    'http://blockedbytheo.com',
    'https://www.blockedbytheo.com',
    'https://example.workers.dev',
  ]) {
    const home = await worker.fetch(new Request(alias + '/'), env);
    assert.equal(home.status, 308);
    assert.equal(home.headers.get('location'), origin + '/');
    const stale = await worker.fetch(new Request(alias + '/auth/start', { method: 'POST' }), env);
    assert.equal(stale.headers.get('location'), origin + '/');
    assert.equal(stale.headers.get('set-cookie'), null);
  }
  const home = await worker.fetch(new Request(origin + '/'), env);
  assert.equal(home.headers.get('referrer-policy'), 'same-origin');
  assert.ok(home.headers.has('strict-transport-security'));
});

test('browser form starts X OAuth with the registered callback and a secure session', async t => {
  const { env } = fixture(t);
  const start = await worker.fetch(
    new Request(origin + '/auth/start', {
      method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin' },
    }),
    env,
  );
  assert.equal(
    new URL(start.headers.get('location')).searchParams.get('redirect_uri'),
    origin + '/auth/callback',
  );
  assert.match(
    start.headers.get('set-cookie'),
    /^__Host-bbt=.*HttpOnly; SameSite=Lax; Path=\/; Max-Age=600; Secure$/,
  );
});

test('global budget is enforced before paid reads and resets on fixed UTC boundaries', async t => {
  const { connect, env, db } = fixture(t);
  env.LOGIN_PER_MINUTE = '1';
  env.LOGIN_PER_DAY = '2';
  await connect('One', '1', 5);
  await connect('Two', '2', 5, 'rate');
  db.exec('UPDATE login_budget SET minute=minute-1');
  await connect('Two', '2', 5);
  await connect('Three', '3', 5, 'daily');
  assert.equal(db.prepare('SELECT in_day FROM login_budget').get().in_day, 2);
  db.exec('UPDATE login_budget SET day=day-1');
  await connect('Three', '3', 5);
  env.LOGIN_PER_DAY = '0';
  await connect('Four', '4', 5, 'paused');
});

test('partial or inconsistent X responses never create listings', async t => {
  const { connect, request, list } = fixture(t);
  for (const extra of [
    { errors: [{ title: 'unavailable' }] },
    { data: [{ id: '1' }] },
    { meta: { next_token: 'more', result_count: 0 } },
  ]) {
    const sid = await connect('Member', '456', { meta: { result_count: 0 }, ...extra });
    assert.equal((await me(request, sid)).blocked, null);
    assert.deepEqual(await list(), []);
  }
});

test('login and wall writes pause if the production limiter is unavailable', async t => {
  const { env, request, connect, list } = fixture(t);
  const sid = await connect('Member', '456');
  delete env.SIGNIN_LIMIT;
  env.WALL_LIMIT = {
    limit: async () => {
      throw Error('unavailable');
    },
  };
  assert.equal((await request('/auth/start', '', {})).status, 503);
  assert.equal((await request('/api/wall', sid, remove())).status, 503);
  assert.equal((await list()).length, 1);
});

test('oversized wall payloads are rejected without a declared length', async t => {
  const { connect, request, list } = fixture(t);
  const sid = await connect();
  assert.equal((await request('/api/wall', sid, { action: 'remove', note: 'a'.repeat(1024) })).status, 413);
  assert.equal((await list()).length, 1);
});

test('share metadata and large card are available without JavaScript', async t => {
  const { request } = fixture(t);
  const html = await (await request('/')).text();
  for (const key of ['og:image', 'twitter:image'])
    assert.ok(html.includes('"' + key + '" content="' + origin + '/og.png"'));
  assert.match(html, /summary_large_image/);
  const image = readFileSync(new URL('../public/og.png', import.meta.url));
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [1200, 630]);
});

test('a handle conflict does not revoke a prior removal', async t => {
  const { request, connect, db, list } = fixture(t);
  const first = await connect('Alice', '1');
  await request('/api/wall', first, remove());
  await connect('Alice', '2');
  assert.equal((await request('/api/wall', first, add())).status, 409);
  assert.equal(db.prepare("SELECT count(*) n FROM optouts WHERE account='1'").get().n, 1);
  assert.equal((await list()).length, 1);
});

test('a later negative check overrides the earlier result for wall changes', async t => {
  const { request, connect, clearChecks, list } = fixture(t);
  const first = await connect('Member', '1');
  clearChecks();
  await connect('Member', '1', 5);
  assert.equal((await request('/api/wall', first, add())).status, 403);
  assert.deepEqual(await list(), []);
});

test('the regional start limit applies before creating a pending login', async t => {
  const { request, env, db } = fixture(t);
  env.START_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await request('/auth/start', '', {})).headers.get('location'), '/?error=login&why=rate');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
});

test('X profile compatibility handles the recent post expansion after a rejected field', async t => {
  const { request, connect } = fixture(t);
  const calls = [];
  const sid = await connect('Alice', '1', 5, null, url => {
    calls.push(url.search);
    if (calls.length === 1) return new Response(null, { status: 400 });
    return Response.json({
      data: { id: '999', username: 'theo', protected: false, most_recent_post_id: '12' },
    });
  });
  assert.equal((await me(request, sid)).blocked, false);
  assert.deepEqual(calls, [
    '?user.fields=most_recent_tweet_id,protected',
    '?user.fields=protected&expansions=most_recent_post_id',
  ]);
});

test('private, missing, partial and rate-limited profiles leave an empty timeline inconclusive', async t => {
  const { request, connect, list } = fixture(t);
  const data = { id: '999', username: 'theo', protected: false, most_recent_post_id: '42' };
  for (const value of [
    { data: { ...data, protected: true } },
    { data: { ...data, most_recent_post_id: null } },
    { data, errors: [{ title: 'partial' }] },
    null,
  ]) {
    let calls = 0;
    const sid = await connect('Alice', '1', 0, null, () => {
      calls++;
      return value ? Response.json(value) : new Response(null, { status: 429 });
    });
    assert.equal(calls, 1);
    assert.equal((await me(request, sid)).blocked, null);
    assert.deepEqual(await list(), []);
  }
});

const privatePath = '/check/' + 't'.repeat(32);
function privateFixture(t) {
  const f = fixture(t);
  f.env.TESTER = 'testuser';
  f.env.CONTROL = 'controluser';
  f.env.TEST_PATH_HASH = createHash('sha256').update(privatePath).digest('base64url');
  f.env.TEST_UNTIL = new Date(Date.now() + 3600000).toISOString();
  async function begin(existing = '') {
    const start = await f.request(privatePath, existing, {});
    assert.equal(start.status, 303);
    const auth = new URL(start.headers.get('location'));
    assert.equal(auth.origin, 'https://x.com');
    assert.equal(auth.searchParams.get('redirect_uri'), origin + '/auth/callback');
    assert.ok(!auth.href.includes('t'.repeat(32)));
    const state = auth.searchParams.get('state');
    assert.match(state, /^test\.[\w-]{43}$/);
    const cookie = start.headers.get('set-cookie').split(';')[0];
    assert.match(cookie, /^__Host-bbt-test=/);
    return { cookie, path: '/auth/callback?state=' + state + '&code=example' };
  }
  function mockX(username, counts) {
    const calls = [];
    t.mock.method(globalThis, 'fetch', async addr => {
      const path = new URL(addr).pathname;
      calls.push(path);
      if (path === '/2/oauth2/token') return Response.json({ access_token: 'mock' });
      if (path === '/2/users/me') return Response.json({ data: { id: '123', username } });
      if (path === '/2/users/by/username/controluser')
        return Response.json({
          data: { id: '321', username: 'controluser', protected: false, most_recent_tweet_id: '77' },
        });
      assert.equal(path, '/2/users/321/tweets');
      const count = counts.shift();
      if (count === null) return new Response(null, { status: 429 });
      return Response.json({
        meta: { result_count: count },
        data: Array.from({ length: count }, () => ({ id: '77', text: 'private content' })),
      });
    });
    return calls;
  }
  return { ...f, begin, mockX };
}

test('private link runs fresh controls without changing normal sessions, cached answers or listings', async t => {
  const { request, connect, db, begin, mockX } = privateFixture(t);
  const member = await connect('testuser', '123', 0);
  const initial = await me(request, member);
  const snapshot = () =>
    ['sessions', 'checks', 'wall', 'optouts'].map(table => db.prepare('SELECT * FROM ' + table).all());
  const before = snapshot();
  const form = await request(privatePath);
  assert.equal(form.status, 200);
  assert.match(await form.text(), /Connect X/);
  assert.equal(form.headers.get('x-robots-tag'), 'noindex, nofollow');
  const calls = mockX('TestUser', [0, 5, 0, null]);
  for (const expected of ['0 posts', '5 posts', '0 posts', 'inconclusive']) {
    const { path, cookie } = await begin(member);
    const res = await request(path, member + '; ' + cookie);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie'), /^__Host-bbt-test=;.*Max-Age=0/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const html = await res.text();
    assert.ok(html.includes('<h1>' + expected + '</h1>'));
    assert.ok(html.includes('action="' + privatePath + '"'));
    assert.doesNotMatch(html, /private content|code=example|Bearer mock/);
    assert.deepEqual(await me(request, member), initial);
    assert.deepEqual(snapshot(), before);
  }
  assert.equal(calls.filter(x => x === '/2/users/321/tweets').length, 4);
  assert.equal(db.prepare('SELECT in_day FROM login_budget').get().in_day, 5);
});

test('private link rejects another X account before querying the control', async t => {
  const { begin, request, mockX, db } = privateFixture(t);
  const { path, cookie } = await begin();
  const calls = mockX('AnotherAccount', []);
  assert.equal((await request(path, cookie)).status, 403);
  assert.deepEqual(calls, ['/2/oauth2/token', '/2/users/me']);
  for (const table of ['sessions', 'checks', 'wall', 'optouts'])
    assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
});

test('private link requires a valid path and expires even for in-flight requests', async t => {
  const { begin, request, env, mockX } = privateFixture(t);
  const calls = mockX('testuser', []);
  const wrong = '/check/' + 'x'.repeat(32);
  assert.equal((await request(wrong)).status, 404);
  assert.equal((await request(wrong, '', {})).status, 404);
  const { path, cookie } = await begin();
  env.TEST_UNTIL = '2020-01-01T00:00:00Z';
  assert.equal((await request(privatePath)).status, 410);
  assert.equal((await request(privatePath, '', {})).status, 410);
  assert.equal((await request(path, cookie)).status, 410);
  assert.deepEqual(calls, []);
});

test('private sign-in respects cancellation, rate limits and the global paid read budget', async t => {
  const { begin, request, env, mockX } = privateFixture(t);
  const calls = mockX('testuser', []);
  const cancelled = await begin();
  const res = await request(cancelled.path.replace('code=example', 'error=access_denied'), cancelled.cookie);
  assert.match(await res.text(), /cancelled/);
  assert.deepEqual(calls, []);
  env.LOGIN_PER_DAY = '0';
  const paused = await begin();
  assert.match(await (await request(paused.path, paused.cookie)).text(), /paused/);
  assert.deepEqual(calls, ['/2/oauth2/token']);
  env.SIGNIN_LIMIT = { limit: async () => ({ success: false }) };
  assert.equal((await request(privatePath, '', {})).status, 429);
});

test('wall search accepts partial handles, optional @ and mixed case', async () => {
  const { wallQuery } = await import('../public/wall.js');
  assert.equal(wallQuery('  @Wall_Me  '), 'wall_me');
  assert.equal(wallQuery('mEMb'), 'memb');
  assert.equal(wallQuery('@'), '');
  assert.equal(wallQuery('  '), '');
  assert.equal(wallQuery('.*'), '.*');
});

test('homepage delivers the public wall before JavaScript, including changes and removals', async t => {
  const { request, connect, list } = fixture(t);
  const html = async () => (await request('/')).text();
  assert.match(await html(), /no one yet/);
  const first = await connect('WallMember', '1');
  await connect('OtherMember', '2');
  const home = await html();
  assert.match(home, /id="count">2</);
  assert.match(home, /id="wall-search" type="search".*aria-controls="feed"/);
  assert.doesNotMatch(home, /no one yet|Wall unavailable/);
  assert.deepEqual(
    [...home.matchAll(/<li data-handle="(\w+)">/g)].map(m => m[1]),
    (await list()).map(e => e.handle),
  );
  assert.equal((await request('/api/list')).headers.get('cache-control'), 'no-store');
  await request('/api/wall', first, remove());
  assert.doesNotMatch(await html(), /@WallMember/);
  await request('/api/wall', first, add());
  assert.match(await html(), /@WallMember/);
});

test('a failed or limited wall read never implies that the wall is empty', async t => {
  const { request, env } = fixture(t);
  env.DB.prepare = () => {
    throw Error('temporarily unavailable');
  };
  for (const success of [true, false]) {
    env.API_LIMIT = { limit: async () => ({ success }) };
    const html = await (await request('/')).text();
    assert.match(html, /Wall unavailable/);
    assert.doesNotMatch(html, /no one yet/);
    assert.match(html, /Connect X/);
  }
});

test('wall avatars use the sign-in lookup and survive removal and rejoining', async t => {
  const { connect, request, list } = fixture(t);
  const photo = 'https://pbs.twimg.com/profile_images/123/photo_normal.jpg';
  const expected = photo.replace('_normal', '_bigger');
  const sid = await connect('Alice', '123', 0, null, null, photo);
  const [member] = await list();
  assert.equal(member.avatar, expected);
  assert.equal((await me(request, sid)).avatar, photo.replace('_normal', '_400x400'));
  const unblocked = await connect('Bea', '456', 3, null, null, photo);
  assert.equal((await me(request, unblocked)).avatar, null);
  assert.deepEqual(Object.keys(member).sort(), ['added', 'avatar', 'handle']);
  const home = await request('/');
  assert.match(home.headers.get('content-security-policy'), /img-src 'self' https:\/\/pbs.twimg.com;/);
  const html = await home.text();
  assert.ok(html.includes('src="' + expected + '"'));
  assert.match(html, /<strong>@Alice<\/strong>/);
  assert.match(html, /joined just now/);
  await request('/api/wall', sid, remove());
  assert.doesNotMatch(await (await request('/')).text(), /photo_bigger/);
  await request('/api/wall', sid, add());
  assert.equal((await list())[0].avatar, expected);
  const changed = 'https://pbs.twimg.com/profile_images/234/next.png';
  await connect('Alice', '123', 0, null, null, changed);
  assert.equal((await list())[0].avatar, changed);
});

test('blocked accounts get their full-size banner for the download, other results none', async t => {
  const { connect, request, list } = fixture(t);
  const banner = 'https://pbs.twimg.com/profile_banners/123/1690213128';
  const sid = await connect('Alice', '123', 0, null, null, null, banner);
  assert.equal((await me(request, sid)).banner, banner + '/1500x500');
  assert.deepEqual(Object.keys((await list())[0]).sort(), ['added', 'handle']);
  const unblocked = await connect('Bea', '456', 3, null, null, null, banner);
  assert.equal((await me(request, unblocked)).banner, null);
  const elsewhere = await connect(
    'Cy',
    '789',
    0,
    null,
    null,
    null,
    'https://example.org/profile_banners/1/2',
  );
  assert.equal((await me(request, elsewhere)).banner, null);
});

test('unsupported or missing photos show an initial and do not affect eligibility', async t => {
  const { connect, request, list } = fixture(t);
  await connect('Anna', '1', 0, null, null, 'https://example.org/avatar.jpg');
  await connect('Bob', '2', 0, null, null, null);
  const html = await (await request('/')).text();
  assert.match(html, /class="avatar" aria-hidden="true">A<\/span>/);
  assert.match(html, /class="avatar" aria-hidden="true">B<\/span>/);
  assert.equal((await list()).length, 2);
  assert.doesNotMatch(html, /example.org/);
});

test('result cards are bound to the checked handle and verdict', async t => {
  const { env, request, connect } = fixture(t);
  env.CARD_KEY = 'fixture key';
  env.ASSETS = {
    fetch: url => new Response(readFileSync(new URL('../public' + new URL(url).pathname, import.meta.url))),
  };
  for (const [name, id, posts, kind] of [
    ['Alice', '101', 0, 'blocked'],
    ['Bob', '102', 1, 'free'],
    ['Cal', '103', null, null],
  ]) {
    const session = await connect(name, id, posts);
    const { card } = await me(request, session);
    if (!kind) {
      assert.equal(card, null);
      continue;
    }
    assert.ok(card.startsWith('/c/' + kind + '/' + name + '/'));
    const html = await (await request(card)).text();
    assert.ok(html.includes('name="twitter:image" content="' + origin + card + '.png"'));
    assert.ok(html.includes('@' + name));
    assert.equal((await request(card.replace(name, 'SomeoneElse'))).status, 404);
    assert.equal((await request(card.replace(kind, kind === 'free' ? 'blocked' : 'free'))).status, 404);
    const png = await request(card + '.png');
    assert.equal(png.headers.get('Content-Type'), 'image/png');
    const data = new DataView(await png.arrayBuffer());
    assert.deepEqual([data.getUint32(16), data.getUint32(20)], [1200, 630]);
  }
  assert.equal((await request('/c/free/Bob/sample')).status, 404);
  assert.equal((await me(request, '')).card, undefined);
});

test('a fork uses its own origin for login, redirects and social previews', async t => {
  const { env } = fixture(t);
  const base = 'https://wall.example';
  env.SITE_ORIGIN = base + '/';
  const visit = (url, init) => worker.fetch(new Request(url, init), env);
  const home = await (await visit(base)).text();
  assert.ok(home.includes('rel="canonical" href="' + base + '/"'));
  assert.ok(home.includes('property="og:image" content="' + base + '/og.png"'));
  const path = '/c/blocked/you/sample';
  const card = await (await visit(base + path)).text();
  assert.ok(card.includes('property="og:image" content="' + base + path + '.png"'));
  const alias = await visit('https://www.wall.example' + path);
  assert.equal(alias.headers.get('location'), base + path);
  const login = await visit(base + '/auth/start', { method: 'POST', headers: { origin: base } });
  assert.equal(
    new URL(login.headers.get('location')).searchParams.get('redirect_uri'),
    base + '/auth/callback',
  );
  assert.equal((await visit(origin)).status, 421);
});

test('local previews stay on the local server', async t => {
  const { env } = fixture(t);
  const local = 'http://127.0.0.1:8787';
  const home = await worker.fetch(new Request(local), env);
  assert.ok((await home.text()).includes('property="og:image" content="' + local + '/og.png"'));
});

test('invalid site origins fail closed', async t => {
  const { request, env } = fixture(t);
  for (const value of ['http://wall.example', 'https://wall.example/path', 'invalid']) {
    env.SITE_ORIGIN = value;
    assert.equal((await request('/')).status, 503);
  }
});
