# Boardwalk

Static games monorepo. Production site: https://boardwalk.tristanpendergrass.com (Netlify site `boardwalk-tristan`, also reachable at https://boardwalk-tristan.netlify.app). Each top-level folder is one game, served at `/<folder-name>/`. The site root is an auto-generated index page listing all games. There is no server component — everything is static assets.

## Game folder convention

A game is any top-level folder with a `package.json` whose `scripts.build` writes final static assets (including an `index.html`) to `<game>/dist/`. Optional `displayName` field in package.json sets the name shown on the landing page (falls back to folder name).

To add a new game: create a new kebab-case folder following the `omnom/` structure (any stack is fine — Vite, plain HTML, whatever — as long as `npm run build` produces `dist/index.html`).

**Games must use relative asset paths** (`./main.js`, not `/main.js`) — they are served from `/<game>/`, not the site root. For Vite games, set `base: "./"` in vite.config.

## Commands (run from repo root)

- `npm run build` — builds all games into `dist/` and regenerates the landing page. Incremental: unchanged games are skipped (source hash in `.buildcache.json`); pass `-- --force` to rebuild everything. Fault-tolerant: a game whose build fails is warned about and skipped (its last-good `dist/` output keeps being served), so one broken game never blocks deploying the others.
- `npm run preview` — serve `dist/` locally.
- `npm run deploy:draft` — build + deploy to a draft URL for checking.
- `npm run deploy` — build + deploy to production.

Both deploy scripts run the build through the Netlify CLI (`netlify deploy` builds by default), which injects environment variables configured in the Netlify UI into the local build. `VITE_GOOGLE_MAPS_API_KEY` holds the Google Maps API key (referrer-restricted browser key; the value is set in Netlify, never committed). Plain `npm run build` runs without the key, which is expected — games that need it only get it baked in via the deploy scripts.

The folder is linked to the Netlify site via `.netlify/state.json`; the Netlify CLI is a devDependency, so no global install is needed.

## Tile Ranger art (from Procreate)

Tile Ranger's hand-drawn icons and scene art come from `tile-ranger/design/tileranger_1.procreate` (Tristan draws on iPad and sends the `.procreate` file, often zipped). `tile-ranger/scripts/extract-procreate.mjs` decodes it and writes one PNG per drawing to `tile-ranger/src/art/<name>.png`; `src/sketch.js` picks up every PNG there automatically, so `drawArt("<name>")` works as soon as the file exists. (The older tile art — fern, fern with berries, gnarled tree — is vector strokes from the Excalidraw file via `npm run extract-art`.)

To update the art from a new Procreate file:

1. Unzip it if needed and copy the `.procreate` over `tile-ranger/design/tileranger_1.procreate` (or pass its path as an argument).
2. From `tile-ranger/`, run `npm run extract-procreate -- --sheet`. `--sheet` writes `design/procreate-canvas.png`, the whole canvas at 1/4 scale on white — view it to see where each drawing sits.
3. For a new drawing, add an entry to `CROPS` in the script: a rough search box `[x0, y0, x1, y1]` in full-size canvas pixels (sheet coordinates × 4) and a max size (`ICON` for items, `SCENE` for tiles). Keep the box clear of the drawing's handwritten label. Moved drawings need their boxes updated the same way. Re-run; an "ink touches the search box edge" warning means the box clips the drawing or reaches into a label. A drawing that leans can take an optional third value, degrees to turn it anticlockwise (e.g. the pond, cave and house are straightened by 3–8°); judge it by the ground line or base, and give the box room for the turned drawing.
4. Look at the output PNGs to check each crop, then delete `design/procreate-canvas.png` (it isn't committed).
5. Wire new items/tiles into `ITEMS` / `TILES` in `src/main.js` by art name. A drawing that replaces an existing one keeps the same name, so nothing else changes.
