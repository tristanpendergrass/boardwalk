# Tile Ranger

Prototype built to look like its Excalidraw design (`design/tileranger_v1.excalidraw`).

- Boxes and the Explore ellipse are re-drawn at runtime with rough.js using Excalidraw's own option mapping (and the drawing's seeds).
- Tile and item art is the drawing's actual freedraw strokes, extracted into `src/art.json` and rendered with perfect-freehand the same way Excalidraw does.
- Text uses Excalifont (Excalidraw's font, SIL OFL 1.1), Latin subset, in `src/fonts/`.

After changing the drawing, re-extract the art:

    npm run extract-art

Which boxes the art is pulled from is listed at the top of `scripts/extract-art.mjs`.

## Controls

- `1`–`5` / `Shift+1`–`Shift+5`: put that hotbar slot's item in hands (clicking a slot does the same).
- Drag inventory → hotbar to place an item (it stays in the inventory).
- Drag hotbar → hotbar to swap; drag off the bar to remove.
- Explore does nothing yet.
