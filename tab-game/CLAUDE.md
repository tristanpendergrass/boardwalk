# Tab Game

An open-world RPG played entirely through a stripped-down, mostly text UI:
tabs down the left, the selected tab's content on the right.

## Design

- **Old-school web, not modern polish.** Think a 1990s/early-2000s homepage:
  table layout, browser-default fonts and colors, blue underlined links,
  native form controls, `<hr>` and headings for structure.
- **No stylesheet.** Use plain HTML (and old HTML attributes like `border`,
  `valign`, `cellpadding` where layout needs them). No custom fonts, colors,
  shadows, rounded corners, animations, icons, or CSS frameworks.
- **Text first.** Show game state as text, lists, and tables — not graphics.

## Content rule

**Do not invent game content.** Tristan supplies all items, stats, monsters,
mechanics, numbers, and text. When something is unspecified, leave it empty
with a `TODO` comment rather than filling in placeholder content. Build the
engine/UI scaffolding that's asked for; don't build out the game.

## Files

- `data.js` — game content (only what Tristan has supplied).
- `main.js` — tab definitions and rendering.
- `build.mjs` — copies the static files into `dist/`.
