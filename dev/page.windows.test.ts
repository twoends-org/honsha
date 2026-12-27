// What the script of the page does, in a browser as a visitor has it: `site/page.js` works on a page, and only a browser
// has one. It opens the page that `dev/site.ts` writes, without a window and with a profile of its own that goes with the
// test, does there what a visitor does, and holds what the page then shows. It asks for no package: it takes the browser
// that the machine has. Where there is none it is skipped, and never in a pipeline, which has one.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, relative } from "node:path";
import { test } from "node:test";
import { spawn } from "../base/programs.ts";
import { temporaryFolder } from "../base/testing.ts";
import { otherPlugin } from "./other-plugin.ts";
import { buildSite } from "./site.ts";

const BROWSER = [
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/microsoft-edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].find((path) => existsSync(path));

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** A visit begins once the page is there: as it ends loading, the browser itself goes to what the address names. */
const LOADED = `
if (document.readyState !== "complete") await new Promise((done) => addEventListener("load", done));
await new Promise((done) => setTimeout(done, 100));
`;

/** What a visitor does, one thing after the other, and what the page shows after each. It ends by naming it all. */
const VISIT = `
const at = (selector) => document.querySelector(selector);
const seen = (selector) => [...document.querySelectorAll(selector)].filter((each) => each.checkVisibility());
const names = (selector) => seen(selector).map((each) => each.dataset.module);
const open = () => seen("#details article").map((each) => each.id).join(" ") + " " + location.hash;
const press = (selector) => at(selector).click();
// The address that a link changes is followed by the page in a turn of its own.
const follow = async (selector) => {
  press(selector);
  await new Promise((done) => setTimeout(done, 100));
};
const go = (path, said) => location.assign(path + "?" + encodeURIComponent(JSON.stringify(said)));
const search = (words) => {
  at("#find").value = words;
  at("#find").dispatchEvent(new Event("input"));
  return seen("#rows li").map((each) => each.querySelector("code").textContent);
};

const said = location.search === "" ? {} : JSON.parse(decodeURIComponent(location.search.slice(1)));
try {
  if (location.search === "") {
    said.first = open();
    await follow('#rows a[href="#honsha-flow"]');
    said.link = open();
    press('#modules [data-module="review"] a');
    said.tile = open();
    await follow('#rows a[href="#honsha-flow"]');
    said.linkAgain = open();

    press('#path [data-step="review"] button');
    said.reviewStop = names("#modules .acts");
    press('[data-turn="review"]');
    said.reviewOff = names("#modules .acts");
    said.chosen = at("#chosen").textContent;
    press('[data-turn="flow"]');
    said.bothOff = at("#chosen").textContent;
    press('[data-turn="flow"]');
    said.key = at("#key").textContent;
    said.onGitHub = seen("[data-without]").length;
    press('[data-turn="github"]');
    said.elsewhere = [at("#key").textContent, ...seen("[data-without]").map((each) => each.dataset.without)];
    press('[data-turn="github"]');
    press('#sets [data-off="*"]');
    said.ending = seen("[data-ending]").map((each) => each.dataset.ending);
    press('[data-turn="lessons"]');
    said.keyAgain = at("#key").textContent;

    said.found = search("honsha lesson FIND");
    said.none = [search("no such thing").length, seen("#none").length];
    press('[data-pick="Agents"]');
    said.agents = [at("#find").value, ...seen("#rows li").map((each) => each.dataset.kind)];

    // A click that a script makes may not write what the person copies: this stands for the clipboard.
    const copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => copied.push(text) } });
    const copies = seen("[data-copy]");
    for (const button of copies) button.click();
    await new Promise((done) => setTimeout(done, 100));
    said.copied = copied;
    said.copies = copies.map((button) => button.textContent);
    // Where the browser refuses the clipboard, a second click comes while the button still says so.
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("refused"); } } });
    await new Promise((done) => setTimeout(done, 1700));
    copies[0].click();
    await new Promise((done) => setTimeout(done, 100));
    said.refused = copies[0].textContent;
    copies[0].click();
    await new Promise((done) => setTimeout(done, 1800));
    said.afterwards = copies[0].textContent;
    go("/", said);
  } else {
    said.kept = at("#key").textContent;
    go("/said", said);
  }
} catch (error) {
  go("/said", { ...said, error: String(error) });
}
`;

/** What a visitor with a small screen does: the map is out of sight by then, so a module's tile has to lead to its text. */
const SMALL_VISIT = `
const flow = document.querySelector("#honsha-flow");
const review = document.querySelector("#honsha-review");
const inSight = () => {
  const { top } = review.getBoundingClientRect();
  return review.checkVisibility() && top >= 0 && top < innerHeight;
};
const before = inSight();
document.querySelector('#modules [data-module="review"] a').click();
// The page moves there by itself, in its own time.
for (let turn = 0; turn < 50 && !inSight(); turn += 1)
  await new Promise((done) => setTimeout(done, 100));
const said = { before, address: location.hash, inSight: inSight(), other: flow.checkVisibility() };
location.assign("/said?" + encodeURIComponent(JSON.stringify(said)));
`;

/** What the server of a visit answers: the files that are in the folder as it starts, by their address, and no other. */
function filesOf(folder: string): Map<string, { type: string; body: Buffer | string }> {
  return new Map(
    readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [
        `/${relative(folder, path).replaceAll("\\", "/")}`,
        { type: TYPES[extname(path)] ?? "text/plain", body: readFileSync(path) },
      ]),
  );
}

/** Opens the page of a folder in the browser, in a window this wide, and gives what the visit named. */
async function visit(browser: string, folder: string, script: string, width: number): Promise<Record<string, unknown>> {
  const files = filesOf(folder);
  const page = files.get("/index.html")?.body.toString() ?? assert.fail("there is no page");
  // The visit begins after the page's own script, as modules run in the order in which the page names them.
  const visited = page.replace("</body>", '<script type="module" src="visit.js"></script></body>');
  files.set("/", { type: "text/html; charset=utf-8", body: visited });
  files.set("/visit.js", { type: "text/javascript", body: `${LOADED}${script}` });
  const said = Promise.withResolvers<Record<string, unknown>>();
  const server = createServer((request, response) => {
    const [path = "", words = ""] = (request.url ?? "").split("?");
    if (path === "/said") said.resolve(JSON.parse(decodeURIComponent(words)));
    const file = files.get(path);
    if (file === undefined) response.writeHead(404).end();
    else response.writeHead(200, { "content-type": file.type }).end(file.body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const profile = temporaryFolder();
  const run = spawn(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--disable-extensions",
      "--disable-background-networking",
      `--window-size=${width},900`,
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    ],
    { stdio: "ignore" },
  );
  // A browser that does not start ends by its error alone.
  const ended = new Promise((done) => {
    run.once("exit", done);
    run.once("error", done);
  });
  const late = setTimeout(() => said.reject(new Error("the page named nothing in 60 seconds")), 60_000);
  run.once("error", said.reject);
  run.once("exit", (code) => said.reject(new Error(`the browser ended, with code ${code}, before the visit did`)));
  try {
    return await said.promise;
  } finally {
    clearTimeout(late);
    run.kill();
    await ended;
    server.closeAllConnections();
    server.close();
    // The browser's other processes let go of the profile a moment after it.
    await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

const skip =
  BROWSER === undefined && process.env["CI"] === undefined && "this machine has no browser that is known here";
const browser = (): string => BROWSER ?? assert.fail("this pipeline has no browser that is known here");

function site(): string {
  const out = temporaryFolder();
  buildSite(otherPlugin(), out);
  return out;
}

test(
  "in a browser, the page opens a module, says what acts with others off, searches and copies",
  { skip },
  async () => {
    assert.deepEqual(await visit(browser(), site(), VISIT, 1280), {
      first: "honsha-flow ",
      link: "honsha-flow #honsha-flow",
      // A module opened on the map is the one that the address names, or the same link would then lead nowhere.
      tile: "honsha-review #honsha-review",
      linkAgain: "honsha-flow #honsha-flow",
      reviewStop: ["review", "security", "quality"],
      reviewOff: ["quality"],
      // The checks run as a work ends too, and with neither nothing runs them.
      chosen: "Review and tests: quality acts here.",
      bothOff: "Review and tests: none of the modules that are on acts here.",
      key: '"modulesOff": ["review"]',
      onGitHub: 0,
      elsewhere: ['"provider": "other", "modulesOff": ["review"]', "github"],
      ending: ["none"],
      keyAgain:
        '"provider": "other", "modulesOff": ["flow", "review", "security", "quality", "dependencies", "guards", "upkeep"]',
      found: ["honsha lesson find [word…]"],
      none: [0, 1],
      agents: ["", "Agents", "Agents", "Agents", "Agents"],
      copied: [
        '"provider": "other", "modulesOff": ["flow", "review", "security", "quality", "dependencies", "guards", "upkeep"]',
        "/plugin marketplace add twoends-org/honsha\n/plugin install honsha@honsha\n/reload-plugins",
        "/plugin install other",
      ],
      copies: ["Copied", "Copied", "Copied"],
      refused: "Select it by hand",
      afterwards: "Copy",
      // What is off is kept in the browser, for the next visit.
      kept: '"provider": "other", "modulesOff": ["flow", "review", "security", "quality", "dependencies", "guards", "upkeep"]',
    });
  },
);

test("on a small screen, a tile of the map leads to what is said of its module", { skip }, async () => {
  assert.deepEqual(await visit(browser(), site(), SMALL_VISIT, 500), {
    before: false,
    address: "#honsha-review",
    inSight: true,
    other: false,
  });
});

test("a browser that does not start is an error, and leaves nothing open", async () => {
  const none = join(temporaryFolder(), "none");
  await assert.rejects(visit(none, site(), VISIT, 1280), /ENOENT/);
});
