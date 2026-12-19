import { cardPath, cardResponse } from './cards.mjs';
import { bannerURL, isHandle, portraitURL } from '../public/wall.js';
import { identity, checkTimeline } from './x.mjs';
import { page } from './page.mjs';
import { diagnosticPage } from './diagnostic.mjs';

const minute = 60000;
const sessionSeconds = 24 * 60 * 60;
const forever = 8640000000000000; // max JS date: wall listings stay until the member removes them
const encode = bytes =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));
const hash = async value =>
  encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' https://pbs.twimg.com; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self' https://x.com",
};
const json = (data, status = 200) => Response.json(data, { status, headers });
const fail = (message, status = 400) => json({ error: message }, status);
function limited(message) {
  return Response.json({ error: message }, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
}
function redirect(location, cookie) {
  const h = new Headers({ ...headers, Location: location });
  if (cookie) h.set('Set-Cookie', cookie);
  return new Response(null, { status: 303, headers: h });
}

// Also bound chunked requests that have no Content-Length.
async function wallBody(request) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const data = new Uint8Array(1024);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > data.length) {
      reader.cancel().catch(() => {});
      return undefined;
    }
    data.set(value, offset);
    offset += value.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(data.subarray(0, offset)));
  } catch {
    return null;
  }
}

async function route(request, env, ctx) {
  const { origin, hostname, pathname, searchParams, protocol } = new URL(request.url);
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  // Never start OAuth from HTTP or an alias. Only the canonical host owns the session.
  const siteURL = new URL(env.SITE_ORIGIN ?? 'https://blockedbytheo.com');
  if (siteURL.protocol !== 'https:' || siteURL.href !== siteURL.origin + '/') {
    throw new Error('SITE_ORIGIN must be an HTTPS origin');
  }
  const canonical = siteURL.origin;
  if (!local && origin !== canonical) {
    if (![siteURL.hostname, 'www.' + siteURL.hostname, env.WORKER_ALIAS].includes(hostname))
      return fail('Unknown host.', 421);
    if (!['GET', 'HEAD'].includes(request.method) || pathname.startsWith('/auth/'))
      return redirect(canonical + '/');
    return Response.redirect(canonical + pathname, 308);
  }
  const ready = Boolean(env.X_CLIENT_ID && env.X_CLIENT_SECRET);
  if (pathname.startsWith('/c/') && ['GET', 'HEAD'].includes(request.method)) {
    return (await cardResponse(request, env, headers)) || fail('Card not found', 404);
  }
  const now = Date.now();
  const sql = (statement, ...args) => env.DB.prepare(statement).bind(...args);
  // Check for an earlier removal in the same statement as the automatic join. A
  // concurrent login must never undo an explicit removal.
  const join = ({ account, handle, avatar }, explicit = false) =>
    sql(
      `
    INSERT INTO wall(account,handle,added,expires,avatar)
    SELECT ?,?,?,?,? WHERE (? OR NOT EXISTS (SELECT 1 FROM optouts WHERE account=?))
      AND NOT EXISTS (SELECT 1 FROM wall WHERE handle=? AND account<>?)
    ON CONFLICT(account) DO UPDATE SET handle=excluded.handle, avatar=COALESCE(excluded.avatar,wall.avatar)`,
      account,
      handle,
      now,
      forever,
      avatar,
      Number(explicit),
      account,
      handle,
      account,
    );

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const tooMany = async (limiter, key) => {
    if (!limiter && local) return false;
    return !(await limiter.limit({ key })).success;
  };
  const listKey = new Request(origin + '/api/list?version=avatars');
  const cache = globalThis.caches?.default;
  const freshList = () => cache?.delete(listKey).catch(() => {});
  // Share a single public snapshot between the initial HTML and live updates.
  // Keep the ten-second cache at the edge only, so a browser can see its edits.
  async function wallSnapshot() {
    const hit = await cache?.match(listKey).catch(() => null);
    if (hit) return hit.json();
    const { results } = await sql(
      'SELECT handle, added, avatar FROM wall WHERE expires > ? ORDER BY added DESC',
      now,
    ).all();
    const snapshot = {
      target: 'theo',
      source: 'x-api-check',
      entries: results.map(({ handle, added, avatar }) => ({ handle, added, ...(avatar && { avatar }) })),
    };
    if (cache)
      ctx?.waitUntil(
        cache
          .put(
            listKey,
            Response.json(snapshot, {
              headers: { 'Cache-Control': 'public, max-age=10' },
            }),
          )
          .catch(() => {}),
      );
    return snapshot;
  }
  const get = request.method === 'GET';
  const post = request.method === 'POST';
  const callback = origin + '/auth/callback';
  const secure = protocol === 'https:';
  // Bind the test to a separate cookie and an exact, single-use state in D1.
  // An interrupted test must never log out a member or become a normal check.
  const state = searchParams.get('state');
  const isCallback = get && pathname === '/auth/callback';
  const testing = pathname.startsWith('/check/') || (isCallback && state?.startsWith('test.'));
  const name = (secure ? '__Host-bbt' : 'bbt') + (testing ? '-test' : '');
  const cookie = (value, ttl) =>
    name + '=' + value + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + ttl + (secure ? '; Secure' : '');
  const end = cookie('', 0);

  const cookieValue = (request.headers.get('Cookie') || '')
    .split(/;\s*/)
    .find(s => s.startsWith(name + '='))
    ?.slice(name.length + 1);
  const sid = testing ? cookieValue?.split('.')[0] : cookieValue;
  const testPath = isCallback ? '/check/' + cookieValue?.split('.')[1] : pathname;
  const tester = env.TESTER,
    control = env.CONTROL;
  const displayTest = (result, status = 200) =>
    new Response(diagnosticPage(testPath, result, env.TEST_UNTIL, tester, control), {
      status,
      headers: {
        ...headers,
        'X-Robots-Tag': 'noindex, nofollow',
        'Content-Type': 'text/html; charset=utf-8',
        ...(isCallback ? { 'Set-Cookie': end } : { 'Referrer-Policy': 'same-origin' }),
      },
    });
  if (testing) {
    if (!tester || !control || !isHandle(tester) || !isHandle(control)) return fail('Not found', 404);
    if (!(now < Date.parse(env.TEST_UNTIL))) return fail('This test has closed.', 410);
    if (!/^\/check\/[\w-]{32}$/.test(testPath) || (await hash(testPath)) !== env.TEST_PATH_HASH)
      return fail(
        isCallback ? 'Reopen your private link and allow cookies to try again.' : 'Not found',
        isCallback ? 400 : 404,
      );
    if (!isCallback && get) return displayTest();
  }

  if ((get || request.method === 'HEAD') && pathname === '/') {
    let entries = null;
    if (get) {
      try {
        if (!(await tooMany(env.API_LIMIT, ip))) entries = (await wallSnapshot()).entries;
      } catch {
        /* Keep sign-in available. The client will retry the wall. */
      }
    }
    return new Response(get ? page(origin, ready, entries) : null, {
      headers: { ...headers, 'Referrer-Policy': 'same-origin', 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
  if ((pathname.startsWith('/api/') || pathname === '/auth/logout') && (await tooMany(env.API_LIMIT, ip)))
    return limited('Too many requests. Wait a minute.');
  if (get && pathname === '/api/list') return json(await wallSnapshot());
  // Older pages used no-referrer, which can suppress Origin on a same-origin form.
  const from = request.headers.get('Origin');
  const site = request.headers.get('Sec-Fetch-Site');
  const sameOrigin =
    (!site || site === 'same-origin') &&
    (from === origin || ((!from || from === 'null') && site === 'same-origin'));
  if (post && !sameOrigin) return fail('Open this site to continue.', 403);
  const sessionHash = id => hash(testing ? 'test.' + id : id);
  const key = sid && /^[\w-]{43}$/.test(sid) ? await sessionHash(sid) : null;
  if (post && (pathname === '/auth/start' || testing)) {
    if (!ready) return fail('X sign-in is not configured.', 503);
    if ((await tooMany(env.SIGNIN_LIMIT, 'start:' + ip)) || (await tooMany(env.START_LIMIT, 'all')))
      return testing
        ? displayTest({ reason: 'Too many sign-ins. Wait a minute and try again.' }, 429)
        : redirect('/?error=login&why=rate');
    const id = random(),
      loginState = (testing ? 'test.' : '') + random(),
      verifier = random();
    if (key) await sql('DELETE FROM sessions WHERE key_hash = ?', key).run();
    await sql(
      'INSERT INTO sessions(key_hash,expires,state,verifier) VALUES (?,?,?,?)',
      await sessionHash(id),
      now + 10 * minute,
      loginState,
      verifier,
    ).run();
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: env.X_CLIENT_ID,
      scope: 'tweet.read users.read',
      redirect_uri: callback,
      state: loginState,
      code_challenge: await hash(verifier),
      code_challenge_method: 'S256',
    });
    return redirect(
      'https://x.com/i/oauth2/authorize?' + params,
      cookie(testing ? id + '.' + testPath.slice('/check/'.length) : id, 600),
    );
  }
  if (isCallback) {
    const code = searchParams.get('code');
    const failed = why =>
      testing
        ? displayTest({ reason: 'Sign-in did not finish (' + why + '). Please try again.' })
        : redirect('/?error=login&why=' + encodeURIComponent(why));
    if (!ready) return failed('not_configured');
    if (await tooMany(env.SIGNIN_LIMIT, 'callback:' + ip)) return failed('rate');
    if (!key) return failed('no_cookie');
    if (!state || !/^(?:test\.)?[\w-]{43}$/.test(state)) return failed('no_state');
    const flow = await sql(
      'DELETE FROM sessions WHERE key_hash=? AND state=? AND expires>? RETURNING verifier',
      key,
      state,
      now,
    ).first();
    if (!flow) return failed('stale_session');
    if (searchParams.has('error')) return failed('cancelled');
    if (!code || code.length > 2048) return failed('no_code');
    const user = await identity(env, code, flow.verifier, callback).catch(() => ({ why: 'exception' }));
    if (!user.account) return failed(user.why);
    if (testing) {
      if (user.handle.toLowerCase() !== tester)
        return displayTest(
          { reason: 'Only @' + tester + ' can run this test. Switch X accounts and try again.' },
          403,
        );
      const result = await checkTimeline(user.token, control).catch(() => ({
        reason: 'Could not read X’s response.',
      }));
      return displayTest(result);
    }
    // Reuse a definite answer from the last 10 minutes; otherwise ask X (2 API reads).
    const recent = await sql(
      'SELECT blocked FROM checks WHERE account=? AND checked>?',
      user.account,
      now - 10 * minute,
    ).first();
    let blocked = recent ? recent.blocked : null;
    if (!recent) {
      const result = await checkTimeline(user.token, 'theo')
        .then(r => r.blocked)
        .catch(() => null);
      blocked = result === true ? 1 : result === false ? 0 : null;
      if (blocked !== null)
        await sql(
          'INSERT OR REPLACE INTO checks(account,blocked,checked) VALUES (?,?,?)',
          user.account,
          blocked,
          now,
        ).run();
    }
    const id = random();
    await sql(
      'INSERT INTO sessions(key_hash,expires,account,handle,connected,blocked,avatar,banner) VALUES (?,?,?,?,?,?,?,?)',
      await hash(id),
      now + sessionSeconds * 1000,
      user.account,
      user.handle,
      now,
      blocked,
      blocked === 1 ? user.avatar : null,
      blocked === 1 ? user.banner : null,
    ).run();
    // Apply the inferred result unless the account removed itself. An unclear result leaves the wall unchanged.
    if (blocked === 1 && user.handle.toLowerCase() !== 'theo') {
      await join(user).run();
    } else if (blocked === 0) {
      await sql('DELETE FROM wall WHERE account=?', user.account).run();
    }
    await freshList();
    return redirect('/?checked', cookie(id, sessionSeconds));
  }
  if (post && pathname === '/auth/logout') {
    if (key) await sql('DELETE FROM sessions WHERE key_hash=?', key).run();
    return redirect('/', end);
  }
  if (!(get && pathname === '/api/me') && !(post && pathname === '/api/wall')) return fail('Not found', 404);
  const user =
    key &&
    (await sql(
      'SELECT account,handle,connected,blocked,avatar,banner FROM sessions WHERE key_hash=? AND account IS NOT NULL AND expires>?',
      key,
      now,
    ).first());
  if (get && pathname === '/api/me') {
    if (!user) return json({ handle: null });
    const entry = await sql(
      'SELECT handle,added FROM wall WHERE account=? AND expires>?',
      user.account,
      now,
    ).first();
    const blocked = user.blocked === 1 ? true : user.blocked === 0 ? false : null;
    const card = await cardPath(env.CARD_KEY, user.handle, blocked);
    return json({
      handle: user.handle,
      blocked,
      onWall: entry,
      card,
      avatar: portraitURL(user.avatar),
      banner: bannerURL(user.banner),
    });
  }
  if (post && pathname === '/api/wall') {
    if (!user) return fail('Sign in again to change your listing.', 401);
    if (await tooMany(env.WALL_LIMIT, user.account)) return limited('Too many changes. Wait a minute.');
    if (Number(request.headers.get('Content-Length')) > 1024) return fail('Request too large.', 413);
    if (request.headers.get('Content-Type') !== 'application/json') return fail('Expected JSON.', 415);
    const body = await wallBody(request);
    if (body === undefined) return fail('Request too large.', 413);
    if (body?.action === 'remove') {
      await env.DB.batch([
        sql('DELETE FROM wall WHERE account=?', user.account),
        sql('INSERT OR IGNORE INTO optouts(account) VALUES (?)', user.account),
      ]);
      await freshList();
      return json({ removed: true });
    }
    if (body?.action !== 'add') return fail('Expected add or remove.');
    // Only the X check made at sign-in decides; the browser can't vouch for itself.
    if (user.blocked !== 1 || user.handle.toLowerCase() === 'theo')
      return fail('No eligible block check.', 403);
    const latest = await sql(
      'SELECT blocked FROM checks WHERE account=? AND checked>=?',
      user.account,
      user.connected,
    ).first();
    if (latest?.blocked === 0) return fail('Sign in again to refresh your result.', 403);
    const [write] = await env.DB.batch([
      join(user, true),
      sql(
        'DELETE FROM optouts WHERE account=? AND EXISTS (SELECT 1 FROM wall WHERE account=? AND handle=?)',
        user.account,
        user.account,
        user.handle,
      ),
    ]);
    if (!write.meta.changes) return fail('This handle already has a listing.', 409);
    await freshList();
    return json({ added: true });
  }
  return fail('Not found', 404);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch {
      return fail('Service unavailable. Please try again.', 503);
    }
  },
  async scheduled(_event, env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM login_budget WHERE day < ?').bind(Math.floor(now / 86400000) - 1),
      env.DB.prepare('DELETE FROM sessions WHERE expires<=?').bind(now),
      env.DB.prepare('DELETE FROM checks WHERE checked<=?').bind(now - 10 * minute),
    ]);
  },
};
