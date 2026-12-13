# Pitch deck

The 10-minute pitch deck of Epoch Drops: 15 slides at 1920×1080.

| File | What it is |
|---|---|
| `index.html` | The deck: one `<section>` per slide, CSS and JS inline. Open it in a browser and use the arrow keys (or click) to move between slides. |
| `notes.md` | Speaker notes, about 40 s per slide, 10 minutes in total. |
| `export.mjs` | Rebuilds [`docs/pitch.pdf`](../pitch.pdf) (one slide per page) from `index.html` with headless Chromium (Playwright). |
| `assets/` | Screenshots of the web app (demo mode) and the fonts (Inter and JetBrains Mono, SIL Open Font License). |

The deck uses the web app's design tokens (`frontend/src/styles.css`), the
dot-matrix numerals and identicons of the landing page, and the brand mesh
gradient of the pitch video.

## Rebuild the PDF

Playwright and its Chromium must be installed somewhere. Point
`PLAYWRIGHT_ROOT` at a directory whose `node_modules` contains `playwright`
(or leave it unset if `playwright` resolves from this directory):

```bash
PLAYWRIGHT_ROOT=/path/to/dir-with-playwright node docs/pitch-deck/export.mjs
```

It writes `docs/pitch.pdf`; pass another path as the first
argument to write elsewhere. To check the pages as images:

```bash
pdftoppm -png -r 72 docs/pitch.pdf /tmp/deck-preview/slide
```

The PDF is rendered on macOS, where Helvetica Neue is available; elsewhere the
deck falls back to the bundled Inter.
