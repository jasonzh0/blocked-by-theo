# Contributing

Follow the [local setup](README.md#run-locally) first. Most changes can be developed with the sample results and the test fixtures.

## Where to make changes

| Files | Responsibility |
| --- | --- |
| `src/worker.mjs` | HTTP routes, OAuth state, sessions, wall membership and scheduled cleanup |
| `src/x.mjs` | X API requests, global sign-in budget and timeline interpretation |
| `src/page.mjs`, `public/app.js`, `public/style.css` | Initial HTML, live updates, search and result screens |
| `public/wall.js` | Shared handle and avatar validation, timestamps, wall rows and the newest-member summary |
| `src/cards.mjs`, `public/share.js` | Signed result URLs, PNG rendering and X drafts |
| `public/badge.js` | The profile picture and banner downloads, drawn in the browser |
| `migrations/` | D1 schema in application order |
| `test/` | Node tests with in-memory SQLite and simulated X responses |

## Before submitting

1. Add tests for changed behavior. Run `npm test` for a fast local check. For schema changes, add a new numbered SQL file and leave existing migrations intact. The tests load all migrations in filename order.
2. For UI changes, check narrow and wide screens, both preview links and reduced motion. For wall changes, try searching while scrolled away from the top. The content security policy allows images from this site and X only, so add artwork as files in `public/`.
3. Run `npm run format` to format the JavaScript and CSS, then `npm run check` to run the same checks as CI.
4. Describe the change and how you tested it. Use fictional handles in fixtures. Leave out credentials, cookies, callback URLs with query strings, private diagnostic links and production data.

## Updating the artwork

The generated images are checked in so a normal build needs no Python setup. The optional scripts use Pillow and the bundled Archivo font. Run them from the repository root with [uv](https://docs.astral.sh/uv/).

The visitor is the one who gets blocked, so the prohibition sign goes over the silhouette and never over Theo’s portrait. `scripts/artwork.py` draws both for all three scripts.

```sh
uv run --with pillow python scripts/social-card.py
uv run --with pillow python scripts/result-cards.py
uv run --with pillow python scripts/favicon.py
```

The first script writes `public/og.png`. The second writes both result templates, and the handle glyphs when macOS Menlo is available. Elsewhere it keeps the checked-in `public/handles.png`. Keep the glyph layout in sync with `src/cards.mjs` and inspect the two sample cards after rebuilding.

The favicon script builds seven sizes of `public/favicon.ico` from the crossed-out silhouette. When updating the icon, change its version in `src/head.mjs` so browsers refresh cached copies.
