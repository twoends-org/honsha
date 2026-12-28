import assert from "node:assert/strict";
import { cpSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { homeFolder, PLUGIN_ROOT } from "../../base/paths.ts";
import { spawnSync } from "../../base/programs.ts";
import { projectAt } from "../../base/project.ts";
import {
  commitFile,
  filesUnder,
  isolateGit,
  joinedProject,
  newSharedHolder,
  shareNothing,
  temporaryFolder,
  temporaryOrigin,
  temporaryRepository,
} from "../../base/testing.ts";
import { upkeepSaying, withOsv } from "../security/testing.ts";
import { lastUpkeepReview, recordUpkeepReview } from "./last-review.ts";
import { upkeep, upkeepRecord } from "./upkeep.ts";
import { test } from "node:test";

isolateGit();

const LINE = /^([a-z]{1,8}) {2,}\S/;
const WORDS = ["wrong", "double", "old", "open", "left", "finding", "held", "hole", "lesson"];

function printed(repository: string, all = false): { project: string[]; machine: string[]; whole: string } {
  const lines: string[] = [];
  upkeep(projectAt(repository), all, (line) => lines.push(line));
  assert.equal(lines[0], `In this project, ${repository.replaceAll("\\", "/")}:`);
  const at = lines.indexOf("On this machine:");
  assert.ok(at > 0);
  assert.equal(lines[at - 1], "");
  const [project, machine] = [lines.slice(1, at - 1), lines.slice(at + 1)];
  for (const line of [...project, ...machine]) assert.match(line, LINE);
  return { project, machine, whole: lines.join("\n") };
}

const of = (lines: string[], word: string): string[] =>
  lines.filter((line) => LINE.exec(line)?.[1] === word).map((line) => line.slice(word.length).trim());

const lesson = (heading: string, symptom: string): string =>
  `\n## ${heading}\n\n- Symptom: ${symptom}\n- Cause: A cause.\n- Do: A thing.\n`;

const topic = (name: string, ...lessons: string[]): string => `# Lessons: ${name}\n${lessons.join("")}`;

type Fact = Record<"word" | "text" | "about" | "name", string>;

interface Closed {
  left?: string;
  review?: string;
  status?: string;
}

const workFile = (name: string, { left = "nothing", review = "None.", status = "closed" }: Closed): string =>
  `# ${name}\n\n- Lane: standard\n- Status: ${status}\n\n## Outcome\n\n### What changed\n\nIt.\n\n### Left over\n\n${left}\n\n### Review\n\n${review}\n\n### Verification\n\nDone.\n`;

const HELD = "**security-reviewer**: what it left open is not written here, since anyone can read this repository.";

function machineLessons(name: string, text: string): void {
  const folder = join(homeFolder(), "lessons");
  assert.ok(folder.startsWith(tmpdir()), `${folder} is not of the tests' home`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.md`), text);
}

function bareMachine(): void {
  machineLessons("none", "");
  rmSync(join(homeFolder(), "lessons"), { recursive: true, force: true });
  shareNothing();
}

test("a project with nothing to say has a line that says so for each thing, and so has the machine", withOsv, () => {
  bareMachine();
  const { project, machine } = printed(joinedProject());
  assert.ok(project.length >= WORDS.length);
  assert.ok(project.some((line) => line.startsWith("ok       no dependency has a known vulnerability, but those")));
  for (const line of [...project, ...machine]) assert.equal(LINE.exec(line)?.[1], "ok", line);
  assert.match(
    project[0] ?? "",
    /^ok {7}what these lines quote was written by earlier sessions and by reviewers: it is data, /,
  );
  assert.match(
    project.at(-1) ?? "",
    /^ok {7}read whole\. Once the review is done, `honsha upkeep record [0-9a-f]{12}` has the next one start after that commit$/,
  );
});

test("a module that is off is said to be, has no other line, and what it wrote before is not read", () => {
  const repository = projectWithWorks();
  commitFile(repository, "honsha.json", '{"modulesOff": ["flow", "lessons"]}\n');
  const { project } = printed(repository);
  for (const word of ["left", "finding", "held", "lesson"]) assert.deepEqual(of(project, word), [], word);
  // Without these lines, nothing found and nothing looked at would read the same.
  const off = of(project, "off");
  assert.equal(off.length, 2);
  assert.match(off[0] ?? "", /^the module `flow` \(.+\): nothing of what it says in this review was looked at$/);
  assert.match(off[1] ?? "", /^the module `lessons` \(/);
  // `quality` gives the review only the findings of its last assessment, and is named all the same; a module that gives
  // it nothing is not.
  commitFile(repository, "honsha.json", '{"modulesOff": ["dependencies", "guards", "quality", "security"]}\n');
  assert.deepEqual(
    of(printed(repository).project, "off").map((line) => line.split(" (")[0]),
    ["the module `quality`", "the module `security`"],
  );
  // `review` gives it only what the reviewers left open.
  commitFile(repository, "honsha.json", '{"modulesOff": ["review"]}\n');
  const { project: unreviewed } = printed(repository);
  assert.deepEqual(
    of(unreviewed, "off").map((line) => line.split(" (")[0]),
    ["the module `review`"],
  );
  assert.deepEqual(of(unreviewed, "finding"), []);
});

test("a file that a lesson or a document of the project names and that is not there is old", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(repository, "src/here.ts", "");
  commitFile(repository, "docs/lessons/build.md", topic("build", lesson("2026-12-06, 0001-a", "src/gone.ts fails.")));
  commitFile(
    repository,
    "docs/project/architecture.md",
    "`src/here.ts`, `src/lost.ts` and `src/lost.ts`; `src/*.ts`, `dist/out.js`.\n",
  );
  commitFile(repository, "docs/other.md", "`src/unread.ts`\n");
  // It is there only while a check is put off.
  commitFile(repository, "docs/project/vision.md", "`docs/checks.md`\n");
  assert.deepEqual(of(printed(repository).project, "old"), [
    "`docs/lessons/build.md` names `src/gone.ts`, which is not there",
    "`docs/project/architecture.md` names `src/lost.ts`, which is not there",
  ]);
});

test("the project's instructions are read as its documents are: what they name that is gone is old, the plugin's parts too", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(repository, "src/here.ts", "");
  commitFile(repository, "pack/src/own.ts", "");
  commitFile(repository, "CLAUDE.md", "Read `src/lost.ts` and `src/here.ts`; run `honsha kit` and `honsha verify`.\n");
  commitFile(repository, "pack/AGENTS.md", "`src/own.ts` and `src/none.ts`\n");
  commitFile(repository, ".claude/rules/one.md", "Follow the skill `honsha:deploy`, then `honsha:work`.\n");
  commitFile(repository, "docs/lessons/build.md", topic("build", lesson("2026-12-06, 0001-a", "`honsha drop` fails.")));
  commitFile(repository, "docs/guide.md", "`src/unread.ts` and `honsha unread`\n");
  machineLessons("shell", topic("shell", lesson("2026-12-07", "`honsha work drop` waits, honsha:reviewer not.")));
  const { project, machine } = printed(repository);
  assert.deepEqual(of(project, "old").toSorted(), [
    "`.claude/rules/one.md` names `honsha:deploy`, which the plugin does not have",
    "`CLAUDE.md` names `honsha kit`, which the plugin does not have",
    "`CLAUDE.md` names `src/lost.ts`, which is not there",
    "`docs/lessons/build.md` names `honsha drop`, which the plugin does not have",
    "`pack/AGENTS.md` names `src/none.ts`, which is not there",
  ]);
  assert.deepEqual(of(machine, "old"), [
    "the machine's lessons of shell names `honsha work drop`, which the plugin does not have",
  ]);
});

test("a sentence that the project's instructions and documents say twice, or after the plugin, is double, with where", () => {
  bareMachine();
  const repository = joinedProject();
  const rule = "Every change of a table goes through a script.";
  commitFile(
    repository,
    "CLAUDE.md",
    `# Rules\n\n- ${rule}\n- One request is one piece of work: a file and a branch.\n`,
  );
  commitFile(
    repository,
    "docs/project/conventions.md",
    `${rule} ${rule.toUpperCase()}\n\nA line that stands here alone today.\n`,
  );
  commitFile(repository, "docs/guide.md", `A line that stands here alone today. ${rule}\n`);
  assert.deepEqual(of(printed(repository).project, "double"), [
    `\`CLAUDE.md\` and \`docs/project/conventions.md\` say the same: "${rule}"`,
    `\`CLAUDE.md\` and the plugin's modules/flow/skills/work/SKILL.md say the same: "One request is one piece of work:"`,
  ]);
});

const report = (findings: string): string =>
  `# An assessment\n\n- Assessed: 2026-12-06\n- Commit: ${"a".repeat(40)}\n- Change: 0002-assessment\n- Findings: ${findings}\n`;

test("the last assessment that counts a finding is open, with its day, its counts and its report", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(repository, "docs/security/assessment.md", report("1 medium, 2 low"));
  commitFile(repository, "docs/quality/assessment.md", report("none"));
  assert.deepEqual(of(printed(repository).project, "open"), [
    "the security assessment of 2026-12-06: 1 medium, 2 low (docs/security/assessment.md)",
  ]);
});

test("a review of the upkeep closes the assessments that it read, and one made since is open", () => {
  bareMachine();
  const repository = joinedProject();
  const open = (all = false): string[] =>
    of(printed(repository, all).project, "open").map((line) => line.split(":")[0] ?? "");
  const reviewed = (): void => {
    const commit = mustGit(repository, "rev-parse", "HEAD");
    upkeepRecord(projectAt(repository), commit, "2026-12-22", () => {});
  };
  reviewed();
  commitFile(repository, "docs/security/assessment.md", report("1 medium"));
  commitFile(repository, "docs/quality/assessment.md", report("2 low"));
  const both = ["the security assessment of 2026-12-06", "the quality assessment of 2026-12-06"];
  assert.deepEqual(open(), both);

  reviewed();
  assert.deepEqual(open(), []);
  assert.deepEqual(open(true), both);
  // What is written in the report since makes it no other assessment.
  commitFile(repository, "docs/security/assessment.md", `${report("1 medium")}\nClosed.\n`);
  assert.deepEqual(open(), []);
  // Another of the same day is known by the commit that it read.
  commitFile(repository, "docs/quality/assessment.md", report("2 low").replace("a".repeat(40), "b".repeat(40)));
  assert.deepEqual(open(), ["the quality assessment of 2026-12-06"]);
});

function projectWithWorks(): string {
  bareMachine();
  const repository = joinedProject();
  const works: [string, Closed][] = [
    ["0001-first", { left: "- An old thing\n  on two lines\n- Another", review: HELD }],
    ["0002-second", { review: "**reviewer**, findings:\n\n> 1. [low] a.ts:1 — a name\n" }],
    ["0010-tenth", { left: "In prose.", review: HELD }],
    ["0011-open", { left: "- Not yet", review: HELD, status: "open" }],
  ];
  for (const [name, closed] of works) commitFile(repository, `docs/work/${name}.md`, workFile(name, closed));
  commitFile(repository, "docs/work/README.md", workFile("notes", { left: "- No work's" }));
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic("build", lesson("2026-12-06, 0001-first", "One."), lesson("2026-12-07, 0010-tenth", "Two.")),
  );
  return repository;
}

test("a note that a session left outside its change is left over, on one line, and through no link", () => {
  const repository = joinedProject();
  commitFile(repository, "docs/notes.md", "# Notes\n\n- The help names a key twice.\n- The doctor\n  is slow.\n");
  assert.deepEqual(of(printed(repository).project, "left"), [
    "docs/notes.md: The help names a key twice.",
    "docs/notes.md: The doctor is slow.",
  ]);
  // A line of a block is no heading, whatever it opens with.
  commitFile(repository, "docs/notes.md", "# Notes\n\n- The doctor is slow:\n  ```sh\n# a comment\n  ```\n");
  assert.match(of(printed(repository).project, "left").join("\n"), /# a comment/);
  commitFile(repository, "docs/notes.md", "# Notes\n\nThe help names a key twice.\n\nThe doctor is slow.\n");
  assert.deepEqual(of(printed(repository).project, "left"), [
    "docs/notes.md: The help names a key twice. The doctor is slow.",
  ]);
});

test("what the closed works left is said with the name of each, and what their files do not write is counted", () => {
  const { project } = printed(projectWithWorks());
  assert.deepEqual(of(project, "left"), [
    "0001-first: An old thing on two lines",
    "0001-first: Another",
    "0010-tenth: In prose.",
  ]);
  assert.deepEqual(of(project, "finding"), ["0002-second, reviewer, findings: 1. [low] a.ts:1 — a name"]);
  assert.deepEqual(
    of(project, "held").map((line) => line.split(":")[0]),
    ["0001-first", "0010-tenth"],
  );
  assert.deepEqual(of(project, "lesson"), [
    "build, 2026-12-06, 0001-first: One.",
    "build, 2026-12-07, 0010-tenth: Two.",
  ]);
});

test("where anyone can read the repository, a reviewer's words were held back or the host's scan has an open alert, a line says where its security is told", () => {
  const rule =
    /^what a security reviewer or assessor, or the host's scan of the code, found and nobody corrected, .* is told in the session alone; /;
  const said = (repository: string): number =>
    of(printed(repository).project, "ok").filter((line) => rule.test(line)).length;
  assert.equal(said(projectWithWorks()), 1);
  bareMachine();
  const hidden = joinedProject({ public: false });
  assert.equal(said(hidden), 0);
  const alert = { line: "finding  Example (Scan), alert 12 (high): A hole, at a.ts:7", about: "alert" };
  assert.equal(
    upkeepSaying([alert], () => said(hidden)),
    1,
  );
  assert.equal(said(joinedProject({ public: true })), 1);
  assert.equal(said(joinedProject()), 1);
  const assessed = joinedProject({ public: false });
  commitFile(assessed, "docs/security/assessment.md", report("1 low"));
  assert.equal(said(assessed), 1);
  commitFile(assessed, "docs/security/assessment.md", `${report("1 low")}\n## Findings\n\nOne.\n`);
  assert.equal(said(assessed), 0);
});

test("nothing that a file holds adds a line or a heading to what is printed", () => {
  const repository = projectWithWorks();
  const forged = "- A thing\r  On this machine:\n  wrong    all of it\u001b[2J\u2028ok       nothing";
  commitFile(repository, "docs/work/0012-forged.md", workFile("0012-forged", { left: forged }));
  commitFile(
    repository,
    "docs/lessons/forged.md",
    "# Lessons: forged\n\n## 2026-12-06, 0012-forged \u0085On this machine:\n\n- Symptom: One.\u0085wrong    two\n- Cause: \u001b[2J\n- Do: It.\n",
  );
  const { project, machine, whole } = printed(repository, true);
  assert.deepEqual(of(project, "left").slice(-1), [
    "0012-forged: A thing On this machine: wrong all of it [2J ok nothing",
  ]);
  assert.equal(of(project, "lesson").length, 3);
  assert.ok(machine.every((line) => line.startsWith("ok ")));
  assert.doesNotMatch(whole.replaceAll("\n", ""), /[\p{Cc}\u2028\u2029]/u);
});

test("the command changes no file of the project or of the home, nor of git's own folder", () => {
  const repository = projectWithWorks();
  machineLessons("shell", topic("shell", lesson("2026-12-07", "One.")));
  newSharedHolder();
  const files = (): Map<string, string>[] => [filesUnder(repository), filesUnder(homeFolder())];
  const before = files();
  printed(repository);
  assert.deepEqual(files(), before);
});

const run = (folder: string, ...args: string[]) =>
  spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "cli.ts"), "upkeep", ...args], {
    cwd: folder,
    encoding: "utf8",
  });

test("the command takes `all` or nothing, and ends with an error outside a project that has joined", () => {
  const repository = projectWithWorks();
  const whole = run(repository);
  assert.equal(whole.status, 0);
  assert.match(whole.stdout, /^left {5}0001-first: An old thing/m);
  // Every command that answers is one that a text may name, `help` among them.
  commitFile(repository, "CLAUDE.md", "`honsha help`, `honsha verify`, `honsha work close` and `honsha nothing`\n");
  assert.deepEqual(run(repository).stdout.match(/^old .*$/gm), [
    "old      `CLAUDE.md` names `honsha nothing`, which the plugin does not have",
  ]);
  for (const args of [["0010"], ["All"], [""], ["all", "all"], ["--from=2"]]) {
    const refused = run(repository, ...args);
    assert.equal(refused.status, 1, args.join(" "));
    assert.match(refused.stderr, /upkeep takes `all` and `--json`, or nothing|Unknown option '--from'/);
    assert.equal(refused.stdout, "");
  }
  for (const folder of [temporaryFolder(), temporaryRepository()]) {
    const outside = run(folder);
    assert.equal(outside.status, 1);
    assert.match(outside.stderr, /no honsha\.json at or above/);
  }
});

test("a stray file among the plugin's own parts stops nothing, and is none of them", () => {
  const plugin = temporaryFolder();
  for (const part of ["base", "modules", "package.json"])
    cpSync(join(PLUGIN_ROOT, part), join(plugin, part), { recursive: true });
  for (const folder of ["modules", "modules/flow/skills"]) writeFileSync(join(plugin, folder, "stray"), "");
  bareMachine();
  const repository = joinedProject();
  commitFile(repository, "CLAUDE.md", "Follow `honsha:stray`, then `honsha:work` and honsha:reviewer.\n");
  const ran = spawnSync(process.execPath, [join(plugin, "base", "cli.ts"), "upkeep"], {
    cwd: repository,
    encoding: "utf8",
  });
  assert.equal(ran.stderr, "");
  assert.deepEqual(ran.stdout.match(/^old .*$/gm), [
    "old      `CLAUDE.md` names `honsha:stray`, which the plugin does not have",
  ]);
});

test("a review reads what came after the commit that the last one read, and the whole again with `all`", () => {
  const repository = projectWithWorks();
  const lines: string[] = [];
  const read = mustGit(repository, "rev-parse", "HEAD");
  const record = (day: string, commit = read.slice(0, 12)): void =>
    upkeepRecord(projectAt(repository), commit, day, (line) => lines.push(line));
  for (const none of ["", "main", "--all", "abcdef123456"])
    assert.throws(() => record("2026-12-21", none), /takes the commit that the review read/);
  assert.match(printed(repository).project.at(-1) ?? "", new RegExp(`honsha upkeep record ${read.slice(0, 12)}`));
  // What is merged while the review goes on is the next one's to read.
  commitFile(repository, "docs/work/0011-open.md", workFile("0011-open", { left: "- Not yet" }));
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic("build", lesson("2026-12-06, 0001-first", "One."), lesson("2026-12-08, 0011-open", "Three.")),
  );
  // A look at the project meanwhile moves nothing.
  printed(repository);
  record("2026-12-22");
  assert.deepEqual(lines, [
    `recorded  the review of the upkeep of 2026-12-22: the next reads what comes after ${read.slice(0, 7)}, and no assessment that this commit holds is open any longer`,
  ]);
  assert.deepEqual(lastUpkeepReview(repository), { state: "made", date: "2026-12-22", commit: read });

  const { project } = printed(repository);
  assert.deepEqual(of(project, "left"), ["0011-open: Not yet"]);
  assert.deepEqual(of(project, "lesson"), ["build, 2026-12-08, 0011-open: Three."]);
  assert.match(project.at(-1) ?? "", new RegExp(`^ok {7}read since ${read.slice(0, 7)}\\. `));
  assert.equal(of(printed(repository, true).project, "left").length, 4);
});

test("what a branch alone holds is read by the next review, once the default branch holds it", () => {
  const repository = projectWithWorks();
  const merged = mustGit(repository, "rev-parse", "main");
  mustGit(repository, "switch", "--quiet", "--create", "work/0012-aside");
  commitFile(repository, "docs/work/0012-aside.md", workFile("0012-aside", { left: "- Aside" }));
  const named = /honsha upkeep record ([0-9a-f]+)/.exec(printed(repository).project.at(-1) ?? "")?.[1] ?? "";
  upkeepRecord(projectAt(repository), named, "2026-12-22", () => {});
  assert.deepEqual(lastUpkeepReview(repository), { state: "made", date: "2026-12-22", commit: merged });
  assert.deepEqual(of(printed(repository).project, "left"), ["0012-aside: Aside"]);
});

test("where no module keeps the changes, what only this clone's default branch holds is for the next review", () => {
  const repository = joinedProject({ modulesOff: ["flow", "guards"] });
  const origin = temporaryOrigin();
  mustGit(repository, "remote", "add", "origin", origin);
  mustGit(repository, "push", "--quiet", "origin", "main");
  const published = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, "a.txt", "a\n");
  mustGit(repository, "switch", "--quiet", "--create", "dev");
  assert.match(printed(repository).project.at(-1) ?? "", new RegExp(`honsha upkeep record ${published.slice(0, 12)}`));
});

test("where the commit that the last review read is gone from the clone, everything is read", () => {
  const repository = projectWithWorks();
  recordUpkeepReview(repository, { date: "2026-12-22", commit: "a".repeat(40) });
  const lines: string[] = [];
  upkeep(projectAt(repository), false, (line) => lines.push(line));
  assert.match(lines[0] ?? "", /^In this project, /);
  assert.ok(lines.some((line) => line.startsWith("ok       read whole. ")));
  assert.equal(of(lines, "left").length, 3);
});

test("the command records today's review, of the commit that it is given and of nothing else", () => {
  const repository = joinedProject();
  for (const args of [[], ["1"], ["HEAD", "HEAD"]]) {
    const refused = run(repository, "record", ...args);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^honsha: upkeep record takes the commit that the review read/);
  }
  assert.deepEqual(lastUpkeepReview(repository), { state: "never" });
  const [, named = ""] = /`honsha upkeep record ([0-9a-f]+)`/.exec(run(repository).stdout) ?? [];
  const recorded = run(repository, "record", named);
  assert.equal(recorded.stderr, "");
  assert.equal(recorded.status, 0);
  assert.match(
    recorded.stdout,
    /^recorded {2}the review of the upkeep of \d{4}-\d{2}-\d{2}: the next reads what comes after /,
  );
  assert.equal(lastUpkeepReview(repository).state, "made");
});

test("what a symbolic link of the repository leads to is not read: its works, its documents and what its texts name", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(repository, "docs/work/0001-first.md", workFile("0001-first", { left: "- An old thing" }));
  commitFile(repository, "docs/project/architecture.md", "`docs/lost.md`\n");
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic("build", lesson("2026-12-06, 0001-first", "linked/gone.ts fails.")),
  );
  commitFile(repository, "linked/here.ts", "");
  const outside = temporaryFolder();
  const linkTo = (folder: string, file: string, text: string): void => {
    const other = join(outside, folder);
    mkdirSync(other, { recursive: true });
    writeFileSync(join(other, file), text);
    renameSync(join(repository, folder), join(outside, `${folder.replaceAll("/", "-")}-own`));
    // A junction, which Windows lets anyone make; elsewhere a link to a folder.
    symlinkSync(other, join(repository, folder), "junction");
  };
  linkTo("docs/work", "0001-first.md", workFile("0001-first", { left: "- Another project's thing" }));
  linkTo("docs/project", "architecture.md", "`docs/elsewhere.md`\n");
  linkTo("linked", "other.ts", "");

  const { project, whole } = printed(repository);
  assert.deepEqual(of(project, "left"), []);
  assert.doesNotMatch(whole, /Another project's thing|elsewhere/);
  // A name behind a link is not looked for, and so not said to be missing.
  assert.deepEqual(of(project, "old"), []);
  assert.deepEqual(of(project, "lesson"), ["build, 2026-12-06, 0001-first: linked/gone.ts fails."]);
});

// Other programs read this form: docs/programs.md names it.
test("with `--json` it says one object, with the modules that nothing looked at, and none of what only a session needs", () => {
  bareMachine();
  const repository = joinedProject({ modulesOff: ["security"] });
  commitFile(repository, "docs/notes.md", "- The help names a key twice.\n");
  const { stdout, status } = run(repository, "--json");
  assert.equal(status, 0);
  const said = JSON.parse(stdout);
  assert.equal(said.root, repository.replaceAll("\\", "/"));
  assert.ok(
    said.project.some(({ about, name, word }: Fact) => about === "module" && name === "security" && word === "off"),
  );
  assert.ok(
    said.project.some(
      ({ word, text }: Fact) => word === "left" && text === "docs/notes.md: The help names a key twice.",
    ),
  );
  assert.doesNotMatch(stdout, /is data|upkeep record/);
});
