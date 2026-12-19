# Blocked by Theo?

[Try the site](https://blockedbytheo.com/) · [Contribute](CONTRIBUTING.md) · [Deploy your own copy](docs/deployment.md)

Sign in with X to see whether @theo appears to have blocked you. The site has a searchable live wall and shareable result cards. It runs on Cloudflare Workers and D1 with plain JavaScript in the browser.

**The result is an estimate.** X has no documented API field for this check. An empty timeline can have other causes. Signing in can automatically add your handle and avatar to the public wall.

[![Blocked by Theo?](public/og.png)](https://blockedbytheo.com/)

## Run locally

Use Node.js 24 and npm. The project includes Wrangler. You can run the site, preview both results and run the tests without an X app or Cloudflare account.

```sh
git clone https://github.com/jasonzh0/blocked-by-theo.git
cd blocked-by-theo
npm ci
npm run dev
```

Confirm the local D1 migrations when Wrangler prompts you. Open [the homepage](http://127.0.0.1:8787/), [the blocked preview](http://127.0.0.1:8787/#party) or [the unblocked preview](http://127.0.0.1:8787/#notblocked). The previews use a sample handle and leave the wall unchanged.

The local wall starts empty. **Connect X** stays disabled until you [configure a development app](docs/deployment.md#local-sign-in). Real sign-ins can consume X API credits.

Run `npm run check` to check formatting, run the tests and build the Worker without deploying.

## How the check works

X OAuth grants read access to profiles and posts. During sign-in the Worker identifies the account, checks whether @theo has a public profile with a recent post, then requests up to five posts from his timeline as the signed-in user.

| What X returns | Result | What happens to the wall |
| --- | --- | --- |
| A complete, empty timeline | Likely blocked | Add or update the account unless its owner removed it |
| A complete timeline with posts | Likely unblocked | Remove any existing listing |
| An error or incomplete data during the check | Inconclusive | Keep the existing listing unchanged |

The Worker reuses a clear result for ten minutes. The wall only includes people who have signed in. An entry can stay up after an unblock until the next successful check.

## Privacy and sharing

- The Worker uses the X access token during the callback and stores neither the token nor posts. Pending sign-ins expire after 10 minutes and sessions after 24 hours.
- The public wall shows the handle, join time and optional avatar. Images load from X’s image host. The browser refreshes the wall every 15 seconds while the tab is visible and searches it locally.
- Listings have no scheduled expiry. **Remove me from the wall** saves only the account ID, so later sign-ins don’t list it again. **Add me back** clears that choice after an eligible check.
- The profile picture and banner downloads are drawn in your browser from your X photos. The photos come straight from X’s image host and aren’t sent to the Worker. Your banner’s address is kept with the session, like your avatar’s.
- Share buttons open a draft on X. Anyone with a signed card link can view the handle and result, even after the person leaves the wall. Card links have no scheduled expiry.

## License

The code is available under the [MIT License](LICENSE). The bundled Archivo typeface is under the [SIL Open Font License](public/fonts/OFL.txt). Third-party portraits, trademarks and other third-party material remain subject to their respective owners’ rights.
