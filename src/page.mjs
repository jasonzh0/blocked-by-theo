import { pageAssets, socialTags } from './head.mjs';
import { wallRow, wallSummary } from '../public/wall.js';

const title = 'Blocked by Theo?';
const description = 'Has @theo blocked you on X? Connect your account to check and see who’s on the wall.';
const source = 'https://github.com/jasonzh0/blocked-by-theo';
const outside = 'target="_blank" rel="noopener noreferrer"';

function wallRows(entries) {
  if (!entries) return '';
  if (!entries.length) return '<li class="empty">no one yet</li>';
  return entries.map(wallRow).join('');
}

export const page = (origin, ready, entries) => `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<link rel="canonical" href="${origin}/">
<meta name="description" content="${description}">
${socialTags({
  url: origin + '/',
  title,
  description,
  image: origin + '/og.png',
  alt: 'Blocked by @theo? A red prohibition sign over a silhouette, beside Theo’s portrait.',
})}
${pageAssets}
<script type="module" src="/app.js?v=bricks1"></script>
</head><body>

<header id="top">
<a class="brand" href="/"><svg class="ban" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="41"/><path d="M21 21l58 58"/></svg><span>blocked by <b>@theo</b>?</span></a>
<nav><a href="#wall">The wall</a><a href="#how">How it works</a><a href="#faq">FAQ</a><a href="${source}" ${outside}>Source ↗</a></nav>
<form id="signout" action="/auth/logout" method="post" hidden><button class="link">sign out</button></form>
</header>

<main>
<section id="intro">
<h1>blocked <span class="you"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="41" r="18"/><path d="M14 104c0-28 17-40 36-40s36 12 36 40z"/></svg><svg class="ban" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44.5"/><path d="M18.5 18.5l63 63"/></svg></span><br>by <span class="face"><img src="/theo.jpg" alt=""></span><span class="theo">@theo</span>?</h1>
<div class="pitch">
<div class="act">
<p class="lede">One click to find out. If he’s blocked you, you get a brick on the wall.</p>
<div class="cta">
<form action="/auth/start" method="post"><button ${ready ? '' : 'disabled'}>Connect X →</button></form>
<p class="pile" id="pile">${entries ? wallSummary(entries) : ''}</p>
</div>
<small class="privacy">Read-only. We don’t store your X access token or posts. <a href="${source}" ${outside}>Open source ↗</a><br>
Blocked accounts appear on the wall. You can remove yourself anytime.</small>
${ready ? '' : '<small>sign-in is awaiting setup</small>'}
</div>
<svg class="seal" viewBox="0 0 200 200" aria-hidden="true">
<circle cx="100" cy="100" r="100"/>
<g><path id="seal-ring" d="M21 100a79 79 0 1 1 158 0a79 79 0 1 1-158 0" fill="none"/>
<text><textPath href="#seal-ring" textLength="492">ANOTHER BLOCK IN THE WALL ✕ ANOTHER BLOCK IN THE WALL ✕</textPath></text></g>
<text id="laid" class="d${String(entries?.length ?? '').length}" x="100" y="124">${entries?.length ?? ''}</text>
<text class="caption" x="100" y="146">BRICKS LAID</text>
</svg>
</div>
</section>

<section id="result" hidden aria-live="polite">
<p class="nb" id="verdict"></p>
<p class="sub"><b id="who"></b><span id="line"></span></p>
<div id="sharing" hidden>
<img id="card" class="ticket" width="1200" height="630" alt="">
<div class="actions">
<a id="share" class="primary" target="_blank" rel="noopener noreferrer">Share on X ↗</a>
<a id="quote" target="_blank" rel="noopener noreferrer">Quote launch on X ↗</a>
<a id="save" download>Download PNG ↓</a>
</div>
<small>Anyone with the link can see your handle and result.</small>
<div id="quote-help" hidden>
<p>If X shows two links, copy your result below, open the <a id="original" target="_blank" rel="noopener noreferrer">original post</a> and choose Repost → Quote. Paste your result there.</p>
<textarea id="quote-text" aria-label="Result to copy" rows="3" readonly></textarea>
</div>
</div>
<div id="kit" hidden>
<div class="profile">
<canvas id="banner-art" width="1500" height="500" role="img" aria-label="Your banner crossed by red tape reading Blocked by @theo"></canvas>
<canvas id="pfp-art" width="800" height="800" role="img" aria-label="Your profile picture with a red band reading Blocked by @theo"></canvas>
</div>
<div class="actions"><a id="pfp-save" download>Profile picture ↓</a><a id="banner-save" download>Banner ↓</a></div>
<small>Made in your browser. Your photos aren’t uploaded.</small>
</div>
<div class="ctl">
<button id="add" hidden>Add me back to the wall →</button>
<button id="remove" class="ghost" hidden>Remove me from the wall</button>
</div>
</section>

<p id="notice" role="status"></p>
</main>

<section id="wall">
<div id="wall-tools">
<header><h2>the wall</h2><span id="count">${entries?.length ?? ''}</span>
<span class="live"><span class="dot"></span>live</span>
<button id="new-members" hidden aria-controls="feed"></button></header>
<label class="search" hidden>
<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5"/></svg>
<input id="wall-search" type="search" placeholder="Search by handle" aria-label="Search the wall by X handle" aria-controls="feed" autocomplete="off" autocapitalize="off" spellcheck="false">
</label>
<p id="search-status" role="status"></p>
<p id="wall-status" role="status">${entries ? '' : 'Wall unavailable. Retrying…'}</p>
</div>
<div id="bricks">
<ol id="feed"><li class="hole"><form action="/auth/start" method="post"><button ${ready ? '' : 'disabled'}><span class="plus" aria-hidden="true">+</span><span class="member"><strong>Your brick?</strong><span>Connect X to find out</span></span></button></form></li>${wallRows(entries)}</ol>
<div class="more"><button id="more" aria-controls="feed">Show the whole wall ↓</button></div>
</div>
</section>

<section id="how">
<h2>how it works<i>.</i></h2>
<ol>
<li><b>01</b><h3>Connect X</h3>
<p>Sign in with X. Access is read-only and covers profiles and posts. The access token is used during sign-in and never stored.</p></li>
<li><b>02</b><h3>We look at his timeline</h3>
<p>The site asks X for up to five of @theo’s recent posts as you. If none come back, he has probably blocked you.</p></li>
<li><b>03</b><h3>Take your place</h3>
<p>If it looks like a block, your handle and avatar go on the wall. You can remove yourself anytime.</p></li>
</ol>
</section>

<section id="faq">
<h2>asked,<br>answered<i>.</i></h2>
<div>
<details open><summary>How sure is the result?</summary>
<p>It’s an estimate. X has no documented API field for blocks, so the site checks whether @theo’s timeline comes back empty for you. An empty timeline can have other causes.</p></details>
<details><summary>What do you store?</summary>
<p>Your X access token and posts are never stored. The wall keeps your handle, when you joined and your avatar’s address. Sessions expire after 24 hours.</p></details>
<details><summary>How do I get off the wall?</summary>
<p>Sign in and choose Remove me from the wall. Only your account ID is kept, so later sign-ins don’t list you again. Add me back undoes that.</p></details>
<details><summary>Who can see my result card?</summary>
<p>Anyone with the link, even after you leave the wall. Card links have no scheduled expiry.</p></details>
</div>
</section>

<footer>
<p class="big">another block in the wall<i>.</i></p>
<p>created by <a href="https://x.com/jasonzhang10" ${outside}>@jasonzhang10</a></p>
<p><a href="${source}" ${outside}>Open source ↗</a></p>
</footer>

<canvas id="confetti"></canvas>
</body></html>`;
