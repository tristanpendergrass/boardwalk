import fs from "node:fs";

fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist");
for (const f of ["index.html", "game.js", "dev.js", "styles.css", "PIEN_aligned.mp4"]) {
  fs.copyFileSync(f, `dist/${f}`);
}
