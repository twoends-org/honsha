// The page of `site/`: that all of what the plugin has is on it, by the words of its own documents, and that a hole, a
// name that is gone or a text that is markup never reaches it. The other plugin that the page shows is a small one, made
// here: what the real one says is held by its own tests, and by the build, which stops where something is missing.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { allModules } from "../base/registry.ts";
import { acting, endsBy, goes, profileKey } from "../site/map.js";
import { buildSite, html, pageOf, readPlugin, rowsOf, stepsOf } from "./site.ts";

const README = `# Other

## What you can ask

| You say          | What happens    |
| ---------------- | --------------- |
| "How are they?" | It says \`all\` |

## Start

You need nothing.

\`\`\`
/plugin install other
\`\`\`

## The modules

| Module | What it does   | Without it |
| ------ | -------------- | ---------- |
| \`one\`  | Does <one> thing | Nobody does |
`;
const REFERENCE = `# Reference

## Commands

| Command                | Module | What it does   |
| ---------------------- | ------ | -------------- |
| \`honsha-hub do <a\\|b>\` | \`one\`  | Does it. |
`;

/** The folder of a plugin with one module, whose documents are these. */
function other(readme = README, reference = REFERENCE): string {
  const folder = mkdtempSync(join(tmpdir(), "honsha-test-site-"));
  mkdirSync(join(folder, "base"));
  mkdirSync(join(folder, "docs"));
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
  writeFileSync(join(folder, "README.md"), readme);
  writeFileSync(join(folder, "docs", "reference.md"), reference);
  writeFileSync(
    join(folder, "base", "registry.ts"),
    'export const allModules = () => [{ name: "one", title: "the one", competences: ["<b>"], commands: [{ name: "do" }], keeps: ["a.json"] }];\n',
  );
  return folder;
}

test("the page names every module, command, skill and agent of the plugin, and leaves no place empty", () => {
  const out = join(mkdtempSync(join(tmpdir(), "honsha-test-site-")), "out");
  buildSite(other(), out);
  const page = readFileSync(join(out, "index.html"), "utf8");
  for (const { name, commands = [], agents = [] } of allModules()) {
    assert.ok(page.includes(`<article id="honsha-${name}">`), name);
    for (const command of commands) assert.ok(page.includes(`<code>honsha ${command.name}`), command.name);
    for (const agent of agents) assert.ok(page.includes(`<code>honsha:${agent}</code>`), agent);
  }
  assert.ok(page.includes("<code>honsha:work</code>"));
  assert.doesNotMatch(page, /<!--\{/);
  // Whatever the page loads is written beside it, and nothing comes from another address.
  for (const [, file = ""] of page.matchAll(/(?:src|<link[^>]*href)="([^"]+)"/g))
    assert.ok(existsSync(join(out, file)), file);
  assert.match(readFileSync(join(out, "style.css"), "utf8"), /url\("fonts\/figtree\.woff2"\)/);
  assert.doesNotMatch(readFileSync(join(out, "style.css"), "utf8"), /https?:/);
  assert.ok(existsSync(join(out, "fonts", "OFL.txt")));
});

test("each link within the page leads to something that is there, and each name is of one thing", () => {
  const out = mkdtempSync(join(tmpdir(), "honsha-test-site-"));
  buildSite(other(), out);
  const page = readFileSync(join(out, "index.html"), "utf8");
  const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(([, id = ""]) => id);
  assert.deepEqual(ids.toSorted(), [...new Set(ids)].toSorted());
  for (const [, id = ""] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), id);
  // What the script looks for by its name is on the page.
  for (const [, id = ""] of readFileSync(join(out, "page.js"), "utf8").matchAll(/one\("([\w-]+)"\)/g))
    assert.ok(ids.includes(id), id);
});

test("what a document says is text on the page, and never markup", () => {
  assert.equal(html('a <b> & "c"'), "a &lt;b&gt; &amp; &quot;c&quot;");
  assert.equal(
    html("run `honsha x <y>` and [read](https://example.com) **this**"),
    "run <code>honsha x &lt;y&gt;</code> and read <b>this</b>",
  );
  const plugin = readPlugin(other(), "honsha-hub");
  const steps = [{ id: "s", name: "S", modules: { one: "acts" } }];
  const page = pageOf("<!--{hub-details}--><!--{asked}--><!--{list}-->", plugin, plugin, steps);
  assert.ok(page.includes("Does &lt;one&gt; thing."));
  assert.ok(page.includes("<li>&lt;b&gt;</li>"));
  assert.ok(page.includes("<q>How are they?</q><span>It says <code>all</code>.</span>"));
  assert.ok(page.includes("<code>honsha-hub do &lt;a|b&gt;</code>"));
});

test("a table is read by its cells, and a section that is not there is an error", () => {
  assert.deepEqual(rowsOf(REFERENCE, "Commands"), [["`honsha-hub do <a|b>`", "`one`", "Does it."]]);
  assert.deepEqual(rowsOf("## Empty\n\nNo table.\n", "Empty"), []);
  assert.throws(() => rowsOf(REFERENCE, "Skills"), /no section "Skills"/);
});

test("the page is not made where a module or a command has no words", () => {
  assert.throws(
    () => readPlugin(other(README.replace("| `one`", "| `two`")), "honsha-hub"),
    /what the module `one` does/,
  );
  for (const cell of ["Does <one> thing", "Nobody does"])
    assert.throws(() => readPlugin(other(README.replace(cell, "")), "honsha-hub"), /too little of the module `one`/);
  assert.throws(
    () => readPlugin(other(README, REFERENCE.replace("honsha-hub do", "honsha-hub done")), "honsha-hub"),
    /what `honsha-hub do` does/,
  );
  const plugin = readPlugin(other(), "honsha-hub");
  assert.throws(() => pageOf("<!--{nothing}-->", plugin, plugin, []), /asks for "nothing"/);
  const without = (text: string) => ({ ...plugin, readme: README.replace(text, "") });
  assert.throws(() => pageOf("", without("/plugin install other\n"), plugin, []), /how the plugin is installed/);
  assert.throws(() => pageOf("", without("You need nothing."), plugin, []), /what is needed/);
});

test("the path of a change names each module, and no other", () => {
  const names = allModules().map(({ name }) => name);
  const text = readFileSync(join(PLUGIN_ROOT, "site", "path.json"), "utf8");
  const steps = stepsOf(text, names);
  for (const { name, modules, yours } of steps) assert.ok(yours === undefined || modules[yours] !== undefined, name);
  assert.throws(() => stepsOf(text, [...names, "other"]), /names at no step: other/);
  assert.throws(
    () =>
      stepsOf(
        text,
        names.filter((name) => name !== "flow"),
      ),
    /what is no module: flow/,
  );
});

test("the map lights a module only where it still acts, with others off", () => {
  const steps = new Map(
    stepsOf(
      readFileSync(join(PLUGIN_ROOT, "site", "path.json"), "utf8"),
      allModules().map(({ name }) => name),
    ).map(({ id, yours, modules }) => [
      id,
      {
        yours,
        acts: Object.fromEntries(
          Object.entries(modules).map(([name, act]) => [name, typeof act === "string" ? [] : act.through]),
        ),
      },
    ]),
  );
  const at = (id: string, ...off: string[]): string[] => acting(steps.get(id) ?? assert.fail(id), new Set(off));
  assert.deepEqual(at("review"), ["review", "security"]);
  // The second reader is started by the review, the assessors by the upkeep, and the pull request is said by the workflow.
  assert.deepEqual(at("review", "review"), []);
  assert.deepEqual(at("whole", "upkeep"), ["setup", "dependencies"]);
  assert.deepEqual(at("end", "flow"), ["review", "lessons"]);
  // The gates run in a review and at the end of a work: with neither, a module's own do not.
  assert.deepEqual(at("checks", "flow"), ["security", "quality"]);
  assert.deepEqual(at("checks", "flow", "review"), []);
  const gone = (...off: string[]) => [...steps].filter(([, step]) => goes(step, new Set(off))).map(([id]) => id);
  assert.deepEqual(gone(), []);
  assert.deepEqual(gone("flow"), ["plan"]);
  assert.deepEqual(gone("guards"), []);
  assert.deepEqual(gone("flow", "guards"), ["plan", "merge"]);
});

const ends = (...off: string[]): string => endsBy(new Set(off));

test("the map says how a change ends, and the line that the profile takes", () => {
  assert.equal(ends(), "flow");
  assert.equal(ends("flow"), "guards");
  assert.equal(ends("guards"), "flow");
  assert.equal(ends("flow", "guards"), "review");
  assert.equal(ends("flow", "guards", "review"), "none");
  const page = readFileSync(join(PLUGIN_ROOT, "site", "index.html"), "utf8");
  for (const each of ["flow", "guards", "review", "none"]) assert.ok(page.includes(`data-ending="${each}"`), each);
  assert.equal(profileKey(["flow", "guards"], new Set()), '"modulesOff": []');
  assert.equal(
    profileKey(["flow", "guards", "review"], new Set(["review", "flow"])),
    '"modulesOff": ["flow", "review"]',
  );
});
