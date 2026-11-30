import { ITEMS, MONSTERS } from "./data.js";

// Each tab: id (used in the URL hash), label (shown in the left column), and
// render() returning the HTML for the right column.
const TABS = [
  {
    id: "character",
    label: "Character",
    render: () => `
      <h2>Character</h2>
      <h3>Loadout</h3>
      ${
        // TODO: loadout slots and selecting items into them.
        ITEMS.length === 0 ? "<p><i>(empty)</i></p>" : ""
      }
    `,
  },
  {
    id: "monsters",
    label: "Monsters",
    render: () => `
      <h2>Monsters</h2>
      <ul>
        ${MONSTERS.map((m) => `<li>${m.name}</li>`).join("")}
      </ul>
    `,
  },
];

function currentTab() {
  const id = location.hash.slice(1);
  return TABS.find((t) => t.id === id) ?? TABS[0];
}

function render() {
  const active = currentTab();
  document.getElementById("tabs").innerHTML = TABS.map((t) =>
    t === active ? `<li><b>${t.label}</b></li>` : `<li><a href="#${t.id}">${t.label}</a></li>`
  ).join("");
  document.getElementById("content").innerHTML = active.render();
}

window.addEventListener("hashchange", render);
render();
