// What moves on the page. Everything is there without it, one thing below the other: this shows one module at a time,
// lights the modules that act at a stop and the stops at which a module acts, turns modules off, and searches the list.
// It runs in the browser as it is, loads only `map.js`, and keeps the modules that are off in the browser alone.

import { acting, endsBy, goes, profileKeys } from "./map.js";

const all = (selector, within = document) => [...within.querySelectorAll(selector)];
const one = (id) => document.getElementById(id);
const pressed = (button, is) => button.setAttribute("aria-pressed", String(is));

const stops = all("#path li").map((item) => ({
  item,
  id: item.dataset.step,
  yours: item.dataset.yours,
  acts: JSON.parse(item.dataset.acts),
}));
const tiles = all("#modules li");
const turning = all("#modules [data-turn]").map(({ dataset: { turn, by } }) => ({ name: turn, by }));
const canTurn = turning.map(({ name }) => name);
const off = new Set();
/** What is chosen on the map: a stop or a module. */
let chosen = { stop: null, module: tiles[1].dataset.module };

try {
  for (const name of JSON.parse(localStorage.getItem("honsha-off") ?? "[]")) if (canTurn.includes(name)) off.add(name);
} catch {
  // A browser that keeps nothing begins with every module on.
}

/** Says in words what the map shows in yellow. */
function say() {
  const line = one("chosen");
  const name = document.createElement("b");
  if (chosen.module !== null) {
    const link = tiles.find((tile) => tile.dataset.module === chosen.module).querySelector("a");
    const does = document.querySelector(`${link.hash} .does`).textContent;
    const more = document.createElement("a");
    more.href = link.hash;
    more.textContent = "All that it does";
    name.textContent = chosen.module;
    line.replaceChildren(name, `. ${does} `, more);
    return;
  }
  const stop = stops.find((each) => each.id === chosen.stop);
  const names = acting(stop, off);
  name.textContent = stop.item.textContent.trim();
  const said =
    names.length === 0
      ? "none of the modules that are on acts here."
      : `${names.join(", ")} act${names.length === 1 ? "s" : ""} here.`;
  line.replaceChildren(name, `: ${said}`);
}

function draw() {
  for (const stop of stops) {
    const names = acting(stop, off);
    const gone = goes(stop, off);
    pressed(stop.item.querySelector("button"), stop.id === chosen.stop);
    stop.item.classList.toggle("lit", names.includes(chosen.module));
    stop.item.classList.toggle("free", gone);
    // Where no module acts, what happens there is left to the session: the stop stays, and is empty.
    stop.item.classList.toggle("empty", gone || names.length === 0);
  }
  const stop = stops.find((each) => each.id === chosen.stop);
  const here = stop === undefined ? [] : acting(stop, off);
  for (const tile of tiles) {
    const { module } = tile.dataset;
    const isOff = off.has(module);
    const acts = here.includes(module);
    tile.classList.toggle("off", isOff);
    tile.classList.toggle("acts", acts);
    tile.classList.toggle("idle", stop !== undefined && !acts && !(isOff && module in stop.acts));
    for (const each of all("[data-at]", tile))
      each.style.display = acts && each.dataset.at === chosen.stop ? "block" : "";
    tile.querySelector("[data-turn]")?.setAttribute("aria-checked", String(!isOff));
    const link = tile.querySelector("a");
    if (module === chosen.module) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  for (const button of all("#sets button")) {
    const names = button.dataset.off === "*" ? canTurn : button.dataset.off.split(" ").filter(Boolean);
    pressed(button, names.length === off.size && names.every((name) => off.has(name)));
  }
  for (const line of all("[data-ending]")) line.hidden = line.dataset.ending !== endsBy(off);
  for (const line of all("[data-without]")) line.hidden = !off.has(line.dataset.without);
  one("key").textContent = profileKeys(turning, off);
  say();
}

/** Shows what is said of one module, by the id of its text, in the part of the page that it belongs to. */
function show(id) {
  const article = one(id);
  if (article === null || article.tagName !== "ARTICLE") return false;
  for (const other of all("article", article.parentElement)) other.classList.toggle("shown", other === article);
  for (const link of all("#hub .tiles a")) {
    if (article.parentElement.id !== "hub-details") break;
    if (link.hash === `#${id}`) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  }
  return true;
}

/** Follows the address: a link to a module opens it. */
function follow() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!show(id)) return;
  const tile = all("#modules a").find((link) => link.hash === `#${id}`);
  if (tile !== undefined) chosen = { stop: null, module: tile.parentElement.dataset.module };
  draw();
  one(id).scrollIntoView();
}

function keepOff() {
  try {
    localStorage.setItem("honsha-off", JSON.stringify([...off]));
  } catch {
    // What is off then lasts as long as the page.
  }
}

function setOff(names) {
  off.clear();
  for (const name of names) off.add(name);
  keepOff();
  draw();
}

let kind = "Commands";

function list() {
  const words = one("find").value.trim().toLowerCase();
  const rows = all("#rows li");
  for (const row of rows) {
    row.hidden = words === "" ? row.dataset.kind !== kind : !row.textContent.toLowerCase().includes(words);
  }
  for (const button of all("[data-pick]")) pressed(button, words === "" && button.dataset.pick === kind);
  one("none").hidden = rows.some((row) => !row.hidden);
}

async function copy(button) {
  // What the button says by itself, kept once: at a second click it may still say how the first one ended.
  const said = (button.dataset.said ??= button.textContent);
  try {
    await navigator.clipboard.writeText(one(button.dataset.copy).textContent);
    button.textContent = "Copied";
  } catch {
    button.textContent = "Select it by hand";
  }
  setTimeout(() => (button.textContent = said), 1600);
}

document.addEventListener("click", (event) => {
  const tile = event.target.closest("#modules a");
  const small = matchMedia("(max-width: 860px)").matches;
  if (tile !== null && !small && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    // The map stays in sight, to show where the module acts: what is said of it opens below, and the line links to it.
    // On a small screen the map is out of sight already, and the link goes there.
    event.preventDefault();
    chosen = { stop: null, module: tile.parentElement.dataset.module };
    show(tile.hash.slice(1));
    // The address names what is shown, so that a link to another module, or back to this one, is followed.
    history.replaceState(null, "", tile.hash);
    draw();
    return;
  }
  const button = event.target.closest("button");
  if (button === null) return;
  const { copy: copies, off: names, pick, turn } = button.dataset;
  const stop = button.closest("#path li");
  if (stop !== null) {
    chosen = { stop: stop.dataset.step, module: null };
    draw();
  } else if (turn !== undefined) {
    setOff(off.has(turn) ? [...off].filter((name) => name !== turn) : [...off, turn]);
  } else if (names !== undefined) {
    setOff(names === "*" ? canTurn : names.split(" ").filter(Boolean));
  } else if (pick !== undefined) {
    kind = pick;
    one("find").value = "";
    list();
  } else if (copies !== undefined && button.textContent !== "Copied") {
    void copy(button);
  }
});

one("find").addEventListener("input", list);
addEventListener("hashchange", follow);

document.documentElement.classList.add("on");
for (const hidden of all("#chosen, #sets, #ending, #pick, [data-turn], pre + button")) hidden.hidden = false;
show(tiles[1].querySelector("a").hash.slice(1));
show(one("hub-details").querySelector("article").id);
draw();
list();
follow();
