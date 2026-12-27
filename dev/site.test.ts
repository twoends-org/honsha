// The page of `site/`: that all of what the plugin has is on it, by the words of its own documents, and that a hole, a
// name that is gone or a text that is markup never reaches it. The other plugin that the page shows is a small one, made
// here: what the real one says is held by its own tests, and by the build, which stops where something is missing.

import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";
import { allModules } from "../base/registry.ts";
import { temporaryFolder } from "../base/testing.ts";
import { acting, endsBy, goes, profileKeys } from "../site/map.js";
import { otherPlugin, README, REFERENCE } from "./other-plugin.ts";
import { buildSite, declaredIn, html, pageOf, readDeclared, readPlugin, rowsOf, stepsOf } from "./site.ts";

/** What a plugin that stands for the hub's says of itself. */
const read = (folder: string) => readPlugin(folder, "honsha-hub", declaredIn(folder));

test("the page names every module, command, skill and agent of the plugin, and leaves no place empty", () => {
  const out = join(temporaryFolder(), "out");
  buildSite(otherPlugin(), out);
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
  for (const script of ["page.js", "map.js"])
    for (const [, file = ""] of readFileSync(join(out, script), "utf8").matchAll(/^import .* from "([^"]+)"/gm))
      assert.ok(existsSync(join(out, file)), file);
  assert.match(readFileSync(join(out, "style.css"), "utf8"), /url\("fonts\/figtree\.woff2"\)/);
  assert.doesNotMatch(readFileSync(join(out, "style.css"), "utf8"), /https?:/);
  assert.ok(existsSync(join(out, "fonts", "OFL.txt")));
});

test("each link within the page leads to something that is there, and each name is of one thing", () => {
  const out = temporaryFolder();
  buildSite(otherPlugin(), out);
  const page = readFileSync(join(out, "index.html"), "utf8");
  const ids = [...page.matchAll(/ id="([^"]+)"/g)].map(([, id = ""]) => id);
  assert.deepEqual(ids.toSorted(), [...new Set(ids)].toSorted());
  for (const [, id = ""] of page.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), id);
  // What the script looks for by its name is on the page.
  for (const [, id = ""] of readFileSync(join(out, "page.js"), "utf8").matchAll(/one\("([\w-]+)"\)/g))
    assert.ok(ids.includes(id), id);
});

test("the page calls the person's own folder their home, as the other plugin does", () => {
  const out = join(temporaryFolder(), "out");
  buildSite(otherPlugin(), out);
  const seen = readFileSync(join(out, "index.html"), "utf8")
    .replace(/<!--[\s\S]*?-->/g, " ")
    // Some texts stand in a tag: what a screen reader says, what a field shows while it is empty, what a search finds.
    // The rest of a tag is a space: without one, the words on its two sides would be read as one.
    .replace(/<[^>]*>/g, (tag) =>
      [
        "",
        ...[...tag.matchAll(/ (?:aria-label|placeholder|content|title|alt)="([^"]*)"/g)].map(([, text]) => text),
        "",
      ].join(" "),
    )
    .replaceAll("honsha-hub", "");
  assert.match(seen, /On this page/);
  assert.match(seen, /Your home is a private folder of yours/);
  assert.doesNotMatch(seen, /\bhub\b/i);
});

test("the page says which commands are the person's own to run, as the reference does", () => {
  const rows = rowsOf(readFileSync(join(PLUGIN_ROOT, "docs", "reference.md"), "utf8"), "Commands");
  const theirs = rows
    .filter((row) => /\b(you run it|yours (alone )?to run)\b/i.test(row.join(" ")))
    .map(([command = ""]) => html(command));
  assert.ok(theirs.length > 0);
  const [, said = ""] =
    /id="list">[\s\S]*?<p>([\s\S]*?)<\/p>/.exec(readFileSync(join(PLUGIN_ROOT, "site", "index.html"), "utf8")) ?? [];
  for (const command of theirs) assert.ok(said.includes(command), command);
});

test("what a document says is text on the page, and never markup", () => {
  assert.equal(html('a <b> & "c"'), "a &lt;b&gt; &amp; &quot;c&quot;");
  assert.equal(
    html("run `honsha x <y>` and [read](https://example.com) **this**"),
    "run <code>honsha x &lt;y&gt;</code> and read <b>this</b>",
  );
  const plugin = read(otherPlugin());
  const steps = [{ id: "s", name: "S", modules: { one: "acts" } }];
  const page = pageOf("<!--{hub-details}--><!--{asked}--><!--{list}-->", plugin, plugin, steps);
  assert.ok(page.includes("Does &lt;one&gt; thing."));
  assert.ok(page.includes("<li>&lt;b&gt;</li>"));
  assert.ok(page.includes("<q>How are they?</q><span>It says <code>all</code>.</span>"));
  assert.ok(page.includes("<code>honsha-hub do &lt;a|b&gt;</code>"));
});

test("the page is made from declarations that are data, with none of the other plugin's code run", () => {
  const folder = otherPlugin();
  const printed = spawnSync(process.execPath, [join(PLUGIN_ROOT, "dev", "site.ts"), "--declared", folder], {
    encoding: "utf8",
  });
  assert.equal(printed.status, 0, printed.stderr);
  assert.deepEqual(readDeclared(printed.stdout), declaredIn(folder));

  const ran = join(folder, "ran");
  writeFileSync(
    join(folder, "base", "registry.ts"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(ran)}, "");\n`,
  );
  const out = join(temporaryFolder(), "out");
  const made = spawnSync(process.execPath, [join(PLUGIN_ROOT, "dev", "site.ts"), folder, out], {
    encoding: "utf8",
    env: { ...process.env, HUB_DECLARED: printed.stdout },
  });
  assert.equal(made.status, 0, made.stderr);
  assert.ok(readFileSync(join(out, "index.html"), "utf8").includes('<article id="honsha-hub-one">'));
  assert.ok(!existsSync(ran));

  // A pipeline that does not give them is stopped: this code would run there where the page is made.
  const { HUB_DECLARED: _, ...without } = process.env;
  const stopped = spawnSync(process.execPath, [join(PLUGIN_ROOT, "dev", "site.ts"), folder, out], {
    encoding: "utf8",
    env: { ...without, CI: "true" },
  });
  assert.notEqual(stopped.status, 0);
  assert.match(stopped.stderr, /in a pipeline the page is made from HUB_DECLARED/);
  assert.ok(!existsSync(ran));
});

test("declarations in another form are refused, a name that leads to another folder among them", () => {
  const [one = assert.fail()] = declaredIn(otherPlugin());
  assert.deepEqual(readDeclared(JSON.stringify([one])), [one]);
  for (const wrong of [
    [],
    {},
    [null],
    [{ ...one, name: "../one" }],
    [{ ...one, title: 1 }],
    [{ ...one, keeps: [1] }],
    [{ ...one, turnedBy: undefined }],
    [{ ...one, turnedBy: "honsha" }],
  ])
    assert.throws(() => readDeclared(JSON.stringify(wrong)), /not in the form that `--declared` prints/);
  assert.throws(() => readDeclared(""), /HUB_DECLARED, are not in the form/);
});

test("a table is read by its cells, and a section that is not there is an error", () => {
  assert.deepEqual(rowsOf(REFERENCE, "Commands"), [["`honsha-hub do <a|b>`", "`one`", "Does it."]]);
  assert.deepEqual(rowsOf("## Empty\n\nNo table.\n", "Empty"), []);
  assert.throws(() => rowsOf(REFERENCE, "Skills"), /no section "Skills"/);
  const quoting = "## One\n\n```md\n## Two\n```\n\n| A |\n| --- |\n| b |\n";
  assert.deepEqual(rowsOf(quoting, "One"), [["b"]]);
  assert.throws(() => rowsOf(quoting, "Two"), /no section "Two"/);
});

test("the page is not made where a module or a command has no words", () => {
  assert.throws(() => read(otherPlugin(README.replace("| `one`", "| `two`"))), /what the module `one` does/);
  for (const cell of ["Does <one> thing", "Nobody does"])
    assert.throws(() => read(otherPlugin(README.replace(cell, ""))), /too little of the module `one`/);
  assert.throws(
    () => read(otherPlugin(README, REFERENCE.replace("honsha-hub do", "honsha-hub done"))),
    /what `honsha-hub do` does/,
  );
  const plugin = read(otherPlugin());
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
  assert.deepEqual(at("review"), ["review", "quality", "security"]);
  // The second reader is started by the review, the assessors and the list of the updates by the upkeep, and the pull request is said by the workflow.
  assert.deepEqual(at("review", "review"), ["quality"]);
  assert.deepEqual(at("whole", "upkeep"), ["setup"]);
  assert.deepEqual(at("end"), ["flow", "review", "lessons", "github"]);
  assert.deepEqual(at("end", "flow"), ["review"]);
  // The earlier lessons are told as a work opens, and the workflow has the session write the new ones.
  assert.deepEqual(at("ask"), ["flow", "quality", "lessons"]);
  assert.deepEqual(at("ask", "flow"), ["quality"]);
  // The gates run in a review and at the end of a work: with neither, a module's own do not.
  assert.deepEqual(at("review", "flow", "review"), []);
  assert.deepEqual(at("checks", "flow"), ["security"]);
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
  const modules = [
    { name: "flow", by: "modulesOff" },
    { name: "github", by: "provider" },
    { name: "review", by: "modulesOff" },
  ];
  const keys = (...off: string[]): string => profileKeys(modules, new Set(off));
  assert.equal(keys(), '"modulesOff": []');
  assert.equal(keys("review", "flow"), '"modulesOff": ["flow", "review"]');
  // `modulesOff` takes no name of a host's module: the profile names another host in its place.
  assert.equal(keys("github"), '"provider": "other", "modulesOff": []');
  assert.equal(keys("github", "flow"), '"provider": "other", "modulesOff": ["flow"]');
});

test("the page says of every module whether one may go without it, and by which key", () => {
  const out = temporaryFolder();
  buildSite(otherPlugin(), out);
  const page = readFileSync(join(out, "index.html"), "utf8");
  const tileOf = (name: string): string =>
    new RegExp(`<li data-module="${name}">.*</li>`).exec(page)?.[0] ?? assert.fail(`no tile of ${name}`);
  for (const { name, always, host } of allModules()) {
    const tile = tileOf(name);
    const by = / data-by="(\w+)"/.exec(tile)?.[1];
    assert.equal(by, always === true ? undefined : host === undefined ? "modulesOff" : "provider", name);
    assert.equal(tile.includes(">Always on<"), always === true, name);
    // What the page says once the host's own module is off names that module.
    assert.equal(page.includes(`data-without="${name}"`), host !== undefined, name);
  }
  // The other plugin has no map, and nothing to switch: its tiles say it in words.
  assert.match(tileOf("one"), />Optional</);
  assert.doesNotMatch(tileOf("one"), /role="switch"/);
  const folder = otherPlugin();
  const always = declaredIn(folder).map((each) => ({ ...each, turnedBy: null }));
  buildSite(folder, out, always);
  const other = readFileSync(join(out, "index.html"), "utf8");
  assert.match(other, /<li data-module="one">.*>Always on<.*<\/li>/);
  assert.match(other, /<article id="honsha-hub-one">.*<p class="off">Nobody does\.<\/p>/);
  assert.match(page, /<article id="honsha-hub-one">.*<p class="off">Without it: Nobody does\.<\/p>/);
});
