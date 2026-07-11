# PIEN_aligned.mp4 — the combat song

Written 2026-07-07, when the playback wiring was removed from the game. The
song file itself (`PIEN_aligned.mp4`, ~4.8 MB, 140 BPM) remains in this folder
and in the `build.mjs` copy list, so it still ships to `dist/` as an asset.
This documents how it was hooked up and the gameplay tuning that came out of
it, in case we bring music back.

## How it was included

- Copied from `../../tunes/PIEN_aligned.mp4` (relative to this folder) into
  the game root, and added to the file list in `build.mjs` so the static
  build copies it into `dist/`.
- Loaded eagerly on page load via an `Audio` element with `preload = 'auto'`.
- A `#song-status` div at the bottom of the page (below the buff display)
  showed "Loading song…" on load, flipped to "Song loaded" on the audio
  element's `canplaythrough` event, and "Song failed to load" on `error`.

## Playback logic

- Playback started inside `fire()` in `game.js`, the moment
  `state.combatStart` transitioned from `null` — i.e. the player's first
  ability press of a combat. That press is always a genuine user gesture
  (keydown or mousedown), so browser autoplay policy permitted `play()`.
  The call was `song.currentTime = 0; song.play().catch(() => {})`.
- The Reset button paused the song and rewound it to 0, so the next combat
  started the track from the top, keeping the beat grid aligned with the
  first cast.

## Gameplay effects (still in place)

Syncing casts to the song's beat drove the current timing constants, which
were kept after playback was removed:

- `BEAT_MS = 60000 / 140` ≈ 428.6 ms — one beat at 140 BPM.
- `GCD_DURATION = 3 * BEAT_MS` ≈ 1285.7 ms — base GCD, so every cast lands
  on a beat. (The pre-music GCD was 1500 ms, which is exactly 3.5 beats —
  every other cast landed off-beat.)
- `HASTED_GCD_DURATION = 2 * BEAT_MS` ≈ 857.1 ms — GCD during the Frenzy
  buff (ability 4, `;` key, 10 s duration). Still on the beat grid, just a
  denser one.
- Internal cooldowns are whole multiples of the base GCD (Slash 2×, Heavy
  4×, Frenzy 8×), so abilities come off cooldown on the grid too.

Durations are expressed as exact fractions (`3 * 60000 / 140`), not rounded
literals, so no drift accumulates against the track.

## Re-adding playback

Recreate the `Audio` element at the top of `game.js`, call
`song.currentTime = 0; song.play().catch(() => {})` inside the
`state.combatStart === null` branch of `fire()`, and pause/rewind in
`reset()`. Sync only holds if the track has no leading silence before beat
one (the `_aligned` suffix refers to the file having been trimmed for this).
