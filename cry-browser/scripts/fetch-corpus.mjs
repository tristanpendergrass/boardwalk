// Builds clips.json and audio/*.mp3 from the donateacry-corpus repo, keeping
// only the clips in its cleaned subset.
//
//   npm run fetch-corpus [-- <path to a checkout of gveres/donateacry-corpus>]
//
// Without a path it shallow-clones the repo into the OS temp folder. The
// original uploads are AMR (.3gp, Android) and IMA ADPCM (.caf, iOS), which
// browsers can't play, so every clip is converted to a small mono MP3 with
// ffmpeg (must be on PATH).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);
const REPO = "https://github.com/gveres/donateacry-corpus";
const here = path.dirname(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")));

let src = process.argv[2];
if (!src) {
  src = path.join(os.tmpdir(), "donateacry-corpus");
  if (!fs.existsSync(src)) {
    console.log(`Cloning ${REPO} into ${src}`);
    execFileSync("git", ["clone", "--depth", "1", REPO, src], { stdio: "inherit" });
  }
}

const BUCKETS = {
  "donateacry-android-upload-bucket": "android",
  "donateacry-ios-upload-bucket": "ios",
};
const CLEANED = "donateacry_corpus_cleaned_and_updated_data";
const stem = (f) => f.replace(/\.[^.]+$/, "");

// Which clips made it into the cleaned subset, and under which category.
const cleaned = {};
for (const cat of fs.readdirSync(path.join(src, CLEANED), { withFileTypes: true })) {
  if (!cat.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(src, CLEANED, cat.name))) {
    cleaned[stem(f)] = { category: cat.name, path: `${CLEANED}/${cat.name}/${f}` };
  }
}

const jobs = [];
for (const [bucket, platform] of Object.entries(BUCKETS)) {
  for (const file of fs.readdirSync(path.join(src, bucket)).sort()) {
    const id = stem(file);
    // Only keep clips that made it into the cleaned subset (real cries with a
    // usable label); the rest of the raw uploads are left out entirely.
    if (!cleaned[id]) continue;
    // <uuid (36 chars)>-<timestamp>-<app version>-<gender>-<age>-<reason>
    const [timestamp, appVersion, gender, age, reason] = id.slice(37).split("-");
    const ms = platform === "android" ? Number(timestamp) : Number(timestamp) * 1000;
    jobs.push({
      id,
      platform,
      appInstance: id.slice(0, 36),
      recordedAt: new Date(ms).toISOString(),
      appVersion,
      gender,
      age,
      reason,
      originalPath: `${bucket}/${file}`,
      category: cleaned[id].category,
      cleanedPath: cleaned[id].path,
    });
  }
}

const outDir = path.join(here, "audio");
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir);

let done = 0;
async function convert(clip) {
  const input = path.join(src, clip.originalPath);
  const { stdout } = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", input]);
  clip.duration = Math.round(Number(stdout.trim()) * 100) / 100;
  await run("ffmpeg", ["-v", "error", "-y", "-i", input, "-ac", "1", "-ar", "16000", "-b:a", "16k", path.join(outDir, `${clip.id}.mp3`)]);
  if (++done % 100 === 0) console.log(`${done}/${jobs.length}`);
}

const queue = [...jobs];
await Promise.all(
  Array.from({ length: os.availableParallelism?.() ?? 8 }, async () => {
    while (queue.length) await convert(queue.shift());
  }),
);

jobs.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
fs.writeFileSync(path.join(here, "clips.json"), JSON.stringify(jobs));
console.log(`Wrote ${jobs.length} clips.`);
