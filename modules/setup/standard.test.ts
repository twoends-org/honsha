import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { parseProfile } from "../../base/profile.ts";
import { projectAt } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";
import { type Fact, type Line, lineOf, onPoint, point } from "../../base/report.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { doctor } from "./doctor.ts";
import { standardLines, withoutGivenUp } from "./standard.ts";

isolateGit();

const said = (root: string, name: string): string =>
  lineOf(
    standardLines(projectAt(root)).find((line) => typeof line !== "string" && line.name === name) ??
      assert.fail(`no line on ${name}`),
  );

test("a README and short instructions are asked for by their names, at the top of the repository", () => {
  const project = joinedProject();
  assert.match(said(project, "readme"), /^missing {2}README\.md: there is none\. It says /);
  assert.match(said(project, "instructions"), /^missing {2}CLAUDE\.md, short: there is none\. /);
  commitFile(project, "README.md", "# A project\n");
  commitFile(project, "CLAUDE.md", "A line.\n".repeat(200));
  assert.equal(said(project, "readme"), "ok       README.md");
  assert.equal(said(project, "instructions"), "ok       CLAUDE.md, short");
  commitFile(project, "CLAUDE.md", "A line.\n".repeat(201));
  assert.match(
    said(project, "instructions"),
    /it is 201 lines long, and every session reads them all: 200 at most\. .+ `\.claude\/rules\/`, under their paths$/,
  );
});

test("of the project's four documents it names those that are not there, and those that nobody filled in", () => {
  const project = joinedProject();
  const templates = join(import.meta.dirname, "documents");
  const [first = "", second = "", ...others] = readdirSync(templates).toSorted();
  assert.match(said(project, "documents"), /architecture\.md, .+, vision\.md are not there, and `honsha init` places /);
  for (const name of others) commitFile(project, `docs/project/${name}`, "# Written\n");
  commitFile(project, `docs/project/${second}`, readFileSync(join(templates, second), "utf8"));
  assert.equal(
    said(project, "documents"),
    `missing  the four documents of \`docs/project/\`: ${first} is not there, and \`honsha init\` places each as a template to fill in; ${second} still hold the note of the template`,
  );
  for (const name of [first, second]) commitFile(project, `docs/project/${name}`, "# Written\n");
  assert.equal(said(project, "documents"), "ok       the four documents of `docs/project/`");
});

test("a folder of documents that is not one of the plugin's is named, and a file straight in `docs/` is not", () => {
  const project = joinedProject();
  for (const file of ["docs/hosts.md", "docs/project/vision.md", "docs/work/0001-a.md", "docs/images/one.svg"])
    commitFile(project, file, "text\n");
  assert.match(said(project, "folders"), /^ok /);
  commitFile(project, "docs/00-vision/deep/vision.md", "text\n");
  assert.match(said(project, "folders"), /^missing .+: `00-vision` holds documents\. What a session has to know /);
  for (const at of [1, 2, 3, 4, 5]) commitFile(project, `docs/0${at}-more/a.md`, "text\n");
  assert.match(
    said(project, "folders"),
    /: `00-vision`, `01-more`, `02-more`, `03-more`, `04-more` and 1 more hold documents\./,
  );
});

test("the folders that a module declares are the plugin's, those of a module that is off too", () => {
  const declared = allModules().flatMap(({ documents = [] }) => documents);
  assert.deepEqual(declared.toSorted(), ["docs/lessons", "docs/project", "docs/quality", "docs/security", "docs/work"]);
  for (const modulesOff of [[], ["flow", "lessons", "quality", "security"]]) {
    const project = joinedProject({ modulesOff });
    for (const folder of declared) commitFile(project, `${folder}/one.md`, "text\n");
    assert.match(said(project, "folders"), /^ok /);
  }
});

test("the notes that Claude Code keeps for the repository on this machine alone are counted, and not read", (context) => {
  const project = joinedProject();
  assert.match(said(project, "knowledge"), /^ok /);
  // By git's name for it: a folder may have a short one on Windows.
  const root = mustGit(project, "rev-parse", "--show-toplevel");
  const keep = (settings: string): string => {
    const folder = join(settings, "projects", root.replaceAll(/[^A-Za-z0-9]/g, "-"), "memory");
    mkdirSync(folder, { recursive: true });
    return folder;
  };
  const folder = keep(join(homedir(), ".claude"));
  writeFileSync(join(folder, "MEMORY.md"), "- the index\n");
  assert.match(said(project, "knowledge"), /^ok /);
  writeFileSync(join(folder, "one.md"), "A note.\n");
  const one = /^missing .+: Claude Code keeps 1 note on this machine alone, in .+\/memory\./;
  assert.match(said(project, "knowledge"), one);
  const worktree = join(temporaryFolder(), "worktree");
  mustGit(project, "worktree", "add", "--quiet", "--detach", worktree);
  assert.match(said(worktree, "knowledge"), one);
  const other = temporaryFolder();
  process.env.CLAUDE_CONFIG_DIR = other;
  context.after(() => {
    delete process.env.CLAUDE_CONFIG_DIR;
  });
  assert.match(said(project, "knowledge"), /^ok /);
  writeFileSync(join(keep(other), "one.md"), "A note.\n");
  assert.match(said(project, "knowledge"), one);
});

test("what is behind a symbolic link is not read: such a file is said to be there, and no more", (context) => {
  const project = joinedProject();
  const outside = temporaryFolder();
  writeFileSync(join(outside, "CLAUDE.md"), "A line.\n".repeat(300));
  mkdirSync(join(project, "docs", "project"), { recursive: true });
  try {
    for (const file of ["README.md", "CLAUDE.md", "docs/project/vision.md"])
      symlinkSync(join(outside, "CLAUDE.md"), join(project, file), "file");
  } catch {
    context.skip("this machine lets no link be made");
    return;
  }
  const follows = "the plugin follows no symbolic link, as";
  assert.equal(said(project, "readme"), `unknown  README.md: ${follows} \`README.md\``);
  assert.equal(said(project, "instructions"), `unknown  CLAUDE.md, short: ${follows} \`CLAUDE.md\``);
  // Of the documents, what is not there comes first.
  assert.match(
    said(project, "documents"),
    /^missing .+: architecture\.md, conventions\.md, data-model\.md are not there,/,
  );
  for (const name of ["architecture", "conventions", "data-model"])
    commitFile(project, `docs/project/${name}.md`, "# Written\n");
  assert.equal(
    said(project, "documents"),
    `unknown  the four documents of \`docs/project/\`: ${follows} \`docs/project/vision.md\``,
  );
});

test("a point that the person gave up says so with the reason, unless it is met, and a name that is no point's is said", () => {
  const pointsOff = { readme: "Nobody else reads it.", squash: "The host has none.", lost: "It was." };
  const project = projectAt(joinedProject({ pointsOff }));
  const lines: Line[] = [
    "ok       honsha.json",
    point("readme", "README.md", "there is none"),
    onPoint("squash", "the merge by a squash", "ok       on GitHub: the merge by a squash"),
    point("folders", "the folders", "one is there"),
  ];
  assert.deepEqual(withoutGivenUp(lines, project).map(lineOf), [
    "ok       honsha.json",
    "off      README.md: the person gave it up (`readme`): `Nobody else reads it.`",
    "ok       on GitHub: the merge by a squash",
    "missing  the folders: one is there",
    "unknown  `lost`, under `pointsOff` in honsha.json: no point that is looked at here has that name. Correct it where it is mistyped; the name of a point of a module that is off, or of another host, may stay",
  ]);
});

test("`pointsOff` takes a reason on one line under each name, and nothing else", () => {
  assert.deepEqual(parseProfile("{}"), { ...parseProfile("{}"), pointsOff: {} });
  for (const wrong of [["readme"], { readme: "" }, { readme: true }, { "a b": "why" }, { readme: "one\ntwo" }])
    assert.throws(() => parseProfile(JSON.stringify({ pointsOff: wrong })), /"pointsOff" must be an object that gives/);
});

const print = (folder: string): string => {
  const lines: string[] = [];
  doctor(folder, (line) => lines.push(line), { plugin: join(PLUGIN_ROOT, "base") });
  return lines.join("\n");
};

test("the doctor says under the points that lack that nothing asks for them, and only there", () => {
  assert.match(
    print(joinedProject()),
    /\nok {7}nothing asks for a point of the standard, .+`pointsOff` in honsha\.json$/,
  );
  const names = ["readme", "instructions", "documents", "coverageReport", "sensitivePaths"];
  const without = joinedProject({ pointsOff: Object.fromEntries(names.map((name) => [name, "Not here."])) });
  assert.doesNotMatch(print(without), /nothing asks for a point/);
  assert.equal(print(without).match(/the person gave it up/g)?.length, names.length);
});

test("the document of the standard names each point that the code looks at, and no other", () => {
  const code = ["setup", "quality", "security", "dependencies"].flatMap((name) => {
    const folder = join(PLUGIN_ROOT, "modules", name);
    return readdirSync(folder)
      .filter((file) => file.endsWith(".ts") && !file.includes(".test."))
      .map((file) => readFileSync(join(folder, file), "utf8"));
  });
  const named = code.flatMap((text) =>
    [...text.matchAll(/\b(?:onPoint|point|pointIn)\((?:\s*root,\s*(?:\[[^\]]*\]|\w[^\n]+),)?\s*"(\w+)"/g)].map(
      ([, name]) => name,
    ),
  );
  // The settings of a host are points by the keys that the contract gives them.
  const settings = ["squash", "deletion", "history", "pullRequest", "checks", "warnings"];
  const written = readFileSync(join(PLUGIN_ROOT, "docs", "standard.md"), "utf8").matchAll(/^\| `(\w+)`/gm);
  assert.deepEqual([...written].map(([, name]) => name).toSorted(), [...new Set([...named, ...settings])].toSorted());
});

test("a point is a fact that another program finds by its name", () => {
  const fact: Fact = point("readme", "README.md", null);
  assert.deepEqual(fact, { line: "ok       README.md", about: "standard", name: "readme", title: "README.md" });
});
