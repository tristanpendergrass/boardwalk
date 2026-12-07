// Writes clips.json: the cleaned-set recordings of gveres/donateacry-corpus,
// read from the repo's file listing on GitHub. The game streams the audio
// straight from GitHub, so nothing else is downloaded.
//
//   npm run fetch-clips
import fs from "node:fs";

const DIR = "donateacry_corpus_cleaned_and_updated_data/";
const res = await fetch("https://api.github.com/repos/gveres/donateacry-corpus/git/trees/master?recursive=1");
if (!res.ok) throw new Error(`GitHub API: ${res.status} ${await res.text()}`);
const { tree } = await res.json();

const clips = tree
  .filter((e) => e.type === "blob" && e.path.startsWith(DIR) && e.path.endsWith(".wav"))
  .map((e) => {
    const path = e.path.slice(DIR.length); // <category>/<file>.wav
    const [category, file] = path.split("/");
    // <uuid (36 chars)>-<timestamp>-<app version>-<gender>-<age>-<reason>.wav
    const [timestamp, , gender, age] = file.slice(37, -4).split("-");
    // Android timestamps are in milliseconds, iOS ones in seconds.
    const ms = timestamp.length > 10 ? Number(timestamp) : Number(timestamp) * 1000;
    return { path, category, gender, age, recorded: new Date(ms).toISOString().slice(0, 10) };
  });

fs.writeFileSync(new URL("../clips.json", import.meta.url), JSON.stringify(clips));
const counts = Object.groupBy(clips, (c) => c.category);
console.log(`Wrote ${clips.length} clips:`, Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v.length])));
