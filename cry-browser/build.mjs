import fs from "node:fs";

fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist");
for (const f of ["index.html", "main.js", "clips.json"]) {
  fs.copyFileSync(f, `dist/${f}`);
}
