const REPO = "https://github.com/gveres/donateacry-corpus/blob/master/";

const GENDER = { m: "Boy", f: "Girl" };
const AGE = {
  "04": "0–4 weeks",
  "48": "4–8 weeks",
  "26": "2–6 months",
  "72": "7 months – 2 years",
  "22": "Over 2 years",
};
const REASON = {
  hu: "Hungry",
  bu: "Needs burping",
  bp: "Belly pain",
  dc: "Discomfort",
  ti: "Tired",
  lo: "Lonely",
  ch: "Cold/hot",
  sc: "Scared",
  dk: "Don't know",
};

const app = document.getElementById("app");
const clips = await (await fetch("./clips.json")).json();
const byId = new Map(clips.map((c, i) => [c.id, { ...c, n: i + 1 }]));

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
const label = (map, key) => map[key] ?? key;
const date = (iso) => new Date(iso).toLocaleString();
const href = (c) => `#/clip/${c.id}`;
const audio = (c) => `./audio/${c.id}.mp3`;

function listView() {
  document.title = "Cry Browser";
  const rows = [...byId.values()]
    .map(
      (c) => `<tr>
        <td><a href="${href(c)}">#${c.n}</a></td>
        <td>${esc(date(c.recordedAt))}</td>
        <td>${esc(label(GENDER, c.gender))}</td>
        <td>${esc(label(AGE, c.age))}</td>
        <td>${esc(label(REASON, c.reason))}</td>
        <td>${c.duration}s</td>
        <td>${c.platform === "ios" ? "iOS" : "Android"}</td>
        <td>${c.cleaned ? "Yes" : ""}</td>
      </tr>`,
    )
    .join("");
  app.innerHTML = `
    <h1>Cry Browser</h1>
    <p>${byId.size} recordings, oldest first.</p>
    <table border="1" cellpadding="4">
      <thead><tr><th>Clip</th><th>Recorded</th><th>Baby</th><th>Age</th><th>Reason given</th><th>Length</th><th>App</th><th>In cleaned set</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function clipView(c) {
  document.title = `Clip #${c.n} – Cry Browser`;
  const prev = byId.get(clips[c.n - 2]?.id);
  const next = byId.get(clips[c.n]?.id);
  const siblings = [...byId.values()].filter((o) => o.appInstance === c.appInstance && o.id !== c.id);
  app.innerHTML = `
    <h1>Clip #${c.n} of ${byId.size}</h1>
    <p>${prev ? `<a href="${href(prev)}">← Previous</a>` : ""} ${next ? `<a href="${href(next)}">Next →</a>` : ""}</p>
    <audio controls autoplay src="${audio(c)}"></audio>
    <table border="1" cellpadding="4">
      <tr><th>Reason given</th><td>${esc(label(REASON, c.reason))}</td></tr>
      <tr><th>Baby</th><td>${esc(label(GENDER, c.gender))}</td></tr>
      <tr><th>Age</th><td>${esc(label(AGE, c.age))}</td></tr>
      <tr><th>Recorded</th><td>${esc(date(c.recordedAt))}</td></tr>
      <tr><th>Length</th><td>${c.duration} seconds</td></tr>
      <tr><th>App</th><td>${c.platform === "ios" ? "iOS" : "Android"}, version ${esc(c.appVersion)}</td></tr>
      <tr><th>App install ID</th><td><code>${esc(c.appInstance)}</code></td></tr>
      <tr><th>In cleaned set</th><td>${
        c.cleaned
          ? `Yes, as <a href="${REPO + c.cleaned.path}">${esc(c.cleaned.category.replace("_", " "))}</a>`
          : "No (dropped from the cleaned set, or never reviewed for it)"
      }</td></tr>
      <tr><th>Original file</th><td><a href="${REPO + c.originalPath}">${esc(c.originalPath.split("/").pop())}</a></td></tr>
    </table>
    <h2>Other recordings from the same app install (${siblings.length})</h2>
    ${
      siblings.length
        ? `<ul>${siblings
            .map((o) => `<li><a href="${href(o)}">#${o.n}</a> – ${esc(label(REASON, o.reason))}, ${esc(date(o.recordedAt))}</li>`)
            .join("")}</ul>`
        : "<p>None.</p>"
    }`;
}

function route() {
  const m = location.hash.match(/^#\/clip\/(.+)$/);
  const c = m && byId.get(decodeURIComponent(m[1]));
  if (m && !c) app.innerHTML = `<p>No recording with that ID. <a href="#/">Back to the list</a></p>`;
  else if (c) clipView(c);
  else listView();
  window.scrollTo(0, 0);
}

document.getElementById("random").addEventListener("click", () => {
  location.hash = href(clips[Math.floor(Math.random() * clips.length)]);
});
window.addEventListener("hashchange", route);
route();
