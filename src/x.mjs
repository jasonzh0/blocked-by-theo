import { avatarURL, bannerURL, isHandle } from '../public/wall.js';

// Reserve one sign-in after X accepts the code and before making any paid
// resource requests. A single conditional write serializes all edge locations.
// The database clock makes the window consistent across Workers.
async function reserveLogin(env) {
  const perMinute = Number(env.LOGIN_PER_MINUTE);
  const perDay = Number(env.LOGIN_PER_DAY);
  if (![perMinute, perDay].every(n => Number.isSafeInteger(n) && n > 0)) return 'paused';
  const slot = await env.DB.prepare(
    `
    INSERT INTO login_budget(day, minute, in_minute, in_day)
    VALUES (unixepoch()/86400, unixepoch()/60, 1, 1)
    ON CONFLICT(day) DO UPDATE SET
      minute = excluded.minute,
      in_minute = CASE WHEN minute = excluded.minute THEN in_minute+1 ELSE 1 END,
      in_day = in_day+1
    WHERE in_day < ? AND (minute <> excluded.minute OR in_minute < ?)
    RETURNING in_day
  `,
  )
    .bind(perDay, perMinute)
    .first();
  if (slot) return null;
  const today = await env.DB.prepare('SELECT in_day FROM login_budget WHERE day=unixepoch()/86400').first();
  return today?.in_day >= perDay ? 'daily' : 'rate';
}

// Returns {account, handle, avatar, banner, token} or {why}. `why` is a short, non-secret reason code shown to the user on failure.
export async function identity(env, code, verifier, callback) {
  const basic = btoa(env.X_CLIENT_ID + ':' + env.X_CLIENT_SECRET);
  const res = await fetch('https://api.x.com/2/oauth2/token', {
    method: 'POST',
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Basic ' + basic },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: callback,
    }),
  });
  if (!res.ok) {
    return { why: 'token_' + res.status };
  }
  const { access_token } = await res.json();
  if (!access_token) return { why: 'token_empty' };
  const limit = await reserveLogin(env);
  if (limit) return { why: limit };
  const me = await fetch('https://api.x.com/2/users/me?user.fields=profile_image_url,profile_banner_url', {
    headers: { Authorization: 'Bearer ' + access_token },
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  if (!me.ok) {
    return { why: 'me_' + me.status };
  }
  const { data } = await me.json();
  if (typeof data?.id !== 'string' || !/^\d{1,24}$/.test(data.id) || !isHandle(data.username))
    return { why: 'me_shape' };
  return {
    account: data.id,
    handle: data.username,
    avatar: avatarURL(data.profile_image_url),
    banner: bannerURL(data.profile_banner_url),
    token: access_token,
  };
}

// The empty timeline is an inference, not a documented block API. Never
// publish from a protected profile, partial response or inconsistent counts.
export async function checkTimeline(token, target) {
  const call = path =>
    fetch('https://api.x.com/2/' + path, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
  const lookup = 'users/by/username/' + target + '?';
  // Preserve the format seen in the live app. X's newer schema exposes
  // most_recent_post_id through expansions instead of user.fields.
  let response = await call(lookup + 'user.fields=most_recent_tweet_id,protected');
  if (response.status === 400) {
    response = await call(lookup + 'user.fields=protected&expansions=most_recent_post_id');
  }
  if (!response.ok) return { reason: 'X profile lookup failed (HTTP ' + response.status + ').' };
  const profile = await response.json();
  const user = profile?.data;
  const recent = user?.most_recent_post_id ?? user?.most_recent_tweet_id;
  if (profile?.errors?.length || !/^\d+$/.test(user?.id) || user.username?.toLowerCase() !== target)
    return { reason: 'X returned an incomplete profile.' };
  if (user.protected !== false || !/^\d+$/.test(recent))
    return { reason: 'X did not confirm a public profile with a recent post.' };
  const postsResponse = await call('users/' + user.id + '/tweets?max_results=5');
  if (!postsResponse.ok) return { reason: 'X timeline lookup failed (HTTP ' + postsResponse.status + ').' };
  const timeline = await postsResponse.json();
  const count = timeline?.meta?.result_count;
  const posts = timeline?.data === undefined ? [] : timeline.data;
  if (
    timeline?.errors?.length ||
    !Number.isInteger(count) ||
    count < 0 ||
    count > 5 ||
    !Array.isArray(posts) ||
    posts.length !== count ||
    (!count && timeline.meta.next_token)
  )
    return { reason: 'X returned an incomplete timeline.' };
  return { count, blocked: count === 0 };
}
