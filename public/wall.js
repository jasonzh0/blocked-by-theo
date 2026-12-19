export function isHandle(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_]{1,15}$/.test(value);
}

export function wallQuery(value = '') {
  return value.trim().replace(/^@/, '').toLowerCase();
}

// Shared by the Worker and the live feed. Only embed X profile image paths.
export function avatarURL(value) {
  if (
    typeof value !== 'string' ||
    value.length > 512 ||
    !/^https:\/\/pbs\.twimg\.com\/profile_images\/\d+\/[\w-]+\.(?:jpe?g|png|webp|gif)$/i.test(value)
  )
    return null;
  return value.replace(/_normal\./, '_bigger.');
}

// X serves header photos at /profile_banners/<account>/<version>, with an optional size. The banner
// download uses the full 1500 × 500 size.
export function bannerURL(value) {
  if (typeof value !== 'string' || value.length > 512) return null;
  const match = /^(https:\/\/pbs\.twimg\.com\/profile_banners\/\d+\/\d+)(?:\/\w+)?$/.exec(value);
  return match ? match[1] + '/1500x500' : null;
}

// The badge download uses the largest square X serves for a profile picture.
export function portraitURL(value) {
  return avatarURL(value)?.replace(/_bigger\./, '_400x400.') ?? null;
}

export function ago(t) {
  const s = Math.max(1, (Date.now() - t) / 1000);
  for (const [n, u] of [
    [86400, 'd'],
    [3600, 'h'],
    [60, 'm'],
  ])
    if (s >= n) return Math.floor(s / n) + u + ' ago';
  return 'just now';
}

function portrait(handle, photo) {
  return `<span class="avatar" aria-hidden="true">${handle[0].toUpperCase()}${photo ? `<img alt="" width="40" height="40" loading="lazy" referrerpolicy="no-referrer" src="${photo}">` : ''}</span>`;
}

export function wallRow({ handle, added, avatar }) {
  if (!isHandle(handle) || !Number.isSafeInteger(added) || added < 0 || added > 8640000000000000) return '';
  const time = new Date(added).toISOString();
  return `<li data-handle="${handle}"><a href="https://x.com/${handle}" target="_blank" rel="noopener noreferrer">
    ${portrait(handle, avatarURL(avatar))}
    <span class="member"><strong>@${handle}</strong><time data-t="${added}" datetime="${time}" title="${time.slice(0, 10)}">joined ${ago(added)}</time></span>
    <svg aria-hidden="true" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12l8-8M4 4h8v8"/></svg>
  </a></li>`;
}

// The newest members sit beside the sign-in button. Entries arrive newest first.
export function wallSummary(entries) {
  const members = entries.filter(entry => isHandle(entry.handle));
  if (!members.length) return '';
  const faces = members.slice(0, 5).map(({ handle, avatar }) => portrait(handle, avatarURL(avatar)));
  return `<span class="faces">${faces.join('')}</span><span><b>${members.length} blocked so far</b> latest: @${members[0].handle}</span>`;
}
