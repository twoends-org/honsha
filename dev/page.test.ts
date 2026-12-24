// What the script of the page does, in a browser as a visitor has it: `site/page.js` works on a page, and only a browser
// has one. It opens the page that `dev/site.ts` writes, without a window and with a profile of its own that goes with the
// test, does there what a visitor does, and holds what the page then shows. It asks for no package: it takes the browser
// that the machine has. Where there is none it is skipped, and never in a pipeline, which has one.

import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { test } from "node:test";
import { spawn } from "../base/programs.ts";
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
    said.key = at("#key").textContent;
    press('#sets [data-off="*"]');
    said.ending = seen("[data-ending]").map((each) => each.dataset.ending);
    press('[data-turn="lessons"]');
    said.keyAgain = at("#key").textContent;

    said.found = search("honsha lesson FIND");
    said.none = [search("no such thing").length, seen("#none").length];
    press('[data-pick="Agents"]');
    said.agents = [at("#find").value, ...seen("#rows li").map((each) => each.dataset.kind)];
    go("/", said);
  } else {
    said.kept = at("#key").textContent;
    go("/said", said);
  }
} catch (error) {
  go("/said", { ...said, error: String(error) });
}
`;

/** Opens the page of a folder in the browser, and gives what the visit named. */
async function visit(browser: string, folder: string): Promise<Record<string, unknown>> {
  const said = Promise.withResolvers<Record<string, unknown>>();
  const server = createServer((request, response) => {
    const { pathname, search } = new URL(request.url ?? "/", "http://localhost");
    if (pathname === "/said") said.resolve(JSON.parse(decodeURIComponent(search.slice(1))));
    const file = join(folder, pathname === "/" ? "index.html" : pathname);
    if (pathname === "/visit.js") response.writeHead(200, { "content-type": "text/javascript" }).end(VISIT);
    else if (!existsSync(file)) response.writeHead(404).end();
    else {
      const type = TYPES[extname(file)] ?? "text/plain";
      const body = readFileSync(file);
      // The visit begins after the page's own script, as modules run in the order in which the page names them.
      const visited = body.toString().replace("</body>", '<script type="module" src="visit.js"></script></body>');
      response.writeHead(200, { "content-type": type }).end(pathname === "/" ? visited : body);
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const profile = mkdtempSync(join(tmpdir(), "honsha-test-browser-"));
  const run = spawn(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--disable-extensions",
      "--disable-background-networking",
      "--window-size=1280,900",
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    ],
    { stdio: "ignore" },
  );
  const ended = once(run, "exit");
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
    rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

test(
  "in a browser, the page opens a module, says what acts with others off, and searches",
  {
    skip: BROWSER === undefined && process.env["CI"] === undefined && "this machine has no browser that is known here",
  },
  async () => {
    const out = mkdtempSync(join(tmpdir(), "honsha-test-site-"));
    buildSite(otherPlugin(), out);
    const said = await visit(BROWSER ?? assert.fail("this pipeline has no browser that is known here"), out);
    assert.deepEqual(said, {
      first: "honsha-flow ",
      link: "honsha-flow #honsha-flow",
      // A module opened on the map is the one that the address names, or the same link would then lead nowhere.
      tile: "honsha-review #honsha-review",
      linkAgain: "honsha-flow #honsha-flow",
      reviewStop: ["review", "security"],
      reviewOff: [],
      chosen: "Review: none of the modules that are on acts here.",
      key: '"modulesOff": ["review"]',
      ending: ["none"],
      keyAgain: '"modulesOff": ["flow", "review", "security", "quality", "dependencies", "guards", "upkeep"]',
      found: ["honsha lesson find [word…]"],
      none: [0, 1],
      agents: ["", "Agents", "Agents", "Agents", "Agents"],
      // What is off is kept in the browser, for the next visit.
      kept: '"modulesOff": ["flow", "review", "security", "quality", "dependencies", "guards", "upkeep"]',
    });
  },
);
