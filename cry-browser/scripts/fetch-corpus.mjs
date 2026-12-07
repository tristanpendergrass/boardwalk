// Builds clips.json from the donateacry-corpus repo, keeping only the clips in
// its cleaned subset. The app streams each clip's cleaned WAV straight from
// GitHub, so no audio is stored here.
//
//   npm run fetch-corpus [-- <path to a checkout of gveres/donateacry-corpus>]
//
// Without a path it shallow-clones the repo into the OS temp folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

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

// Length in seconds of a WAV file, from its fmt and data chunk headers.
function wavDuration(file) {
  const buf = fs.readFileSync(file);
  let byteRate = 0;
  for (let i = 12; i + 8 <= buf.length; ) {
    const id = buf.toString("ascii", i, i + 4);
    const size = buf.readUInt32LE(i + 4);
    if (id === "fmt ") byteRate = buf.readUInt32LE(i + 16);
    if (id === "data") return Math.round((Math.min(size, buf.length - i - 8) / byteRate) * 100) / 100;
    i += 8 + size + (size % 2);
  }
  throw new Error(`No data chunk in ${file}`);
}

// Which clips are in the cleaned subset, and under which category.
const cleaned = {};
for (const cat of fs.readdirSync(path.join(src, CLEANED), { withFileTypes: true })) {
  if (!cat.isDirectory()) continue;
  for (const f of fs.readdirSync(path.join(src, CLEANED, cat.name))) {
    cleaned[stem(f)] = { category: cat.name, path: `${CLEANED}/${cat.name}/${f}` };
  }
}

const clips = [];
for (const [bucket, platform] of Object.entries(BUCKETS)) {
  for (const file of fs.readdirSync(path.join(src, bucket))) {
    const id = stem(file);
    if (!cleaned[id]) continue;
    // <uuid (36 chars)>-<timestamp>-<app version>-<gender>-<age>-<reason>
    const [timestamp, appVersion, gender, age, reason] = id.slice(37).split("-");
    const ms = platform === "android" ? Number(timestamp) : Number(timestamp) * 1000;
    clips.push({
      id,
      platform,
      appInstance: id.slice(0, 36),
      recordedAt: new Date(ms).toISOString(),
      appVersion,
      gender,
      age,
      reason,
      category: cleaned[id].category,
      cleanedPath: cleaned[id].path,
      originalPath: `${bucket}/${file}`,
      duration: wavDuration(path.join(src, cleaned[id].path)),
    });
  }
}

clips.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
fs.writeFileSync(path.join(here, "clips.json"), JSON.stringify(clips));
console.log(`Wrote ${clips.length} clips.`);
