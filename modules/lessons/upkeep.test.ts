import assert from "node:assert/strict";
import { spawnSync } from "../../base/programs.ts";
import { test } from "node:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { homeFolder } from "../../base/paths.ts";
import { projectAt } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";
import { commitFile, isolateGit, joinedProject, placeShared, shareNothing } from "../../base/testing.ts";
import { doubles, type PlacedLesson, TOOLS, upkeepOfLessons, versionsNamed } from "./upkeep.ts";
import { lineOf } from "../../base/report.ts";

isolateGit();

/** The lines, where these are the versions of the tools that run: by default none answers. */
function printed(repository: string, versions: Record<string, string> = {}): { project: string[]; machine: string[] } {
  const { project, machine } = upkeepOfLessons(projectAt(repository), null, (tool) => versions[tool] ?? null);
  return { project: project.map(lineOf), machine: machine.map(lineOf) };
}

/** The lines that open with this word, without it. */
const of = (lines: string[], word: string): string[] =>
  lines.filter((line) => line.startsWith(`${word} `)).map((line) => line.slice(word.length).trim());

const lesson = (heading: string, symptom: string): string =>
  `\n## ${heading}\n\n- Symptom: ${symptom}\n- Cause: A cause.\n- Do: A thing.\n`;

const topic = (name: string, ...lessons: string[]): string => `# Lessons: ${name}\n${lessons.join("")}`;

/** Writes a topic of the machine's lessons in the tests' home, in place of those that were there. */
function machineLessons(name: string, text: string): void {
  const folder = join(homeFolder(), "lessons");
  assert.ok(folder.startsWith(tmpdir()), `${folder} is not of the tests' home`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, `${name}.md`), text);
}

function sharedLessons(name: string, text: string): void {
  const folder = join(placeShared(), "lessons");
  writeFileSync(join(folder, `${name}.md`), text);
}

/** A machine with no lesson of its own, that shares no folder. */
function bareMachine(): void {
  machineLessons("none", "");
  rmSync(join(homeFolder(), "lessons"), { recursive: true, force: true });
  shareNothing();
}

const placed = (store: PlacedLesson["store"], named: string, symptom: string): PlacedLesson => ({
  store,
  topic: named,
  heading: "2026-12-06",
  symptom,
});

test("the lessons that hold one symptom come together, whichever store they are in", () => {
  const lessons = [
    placed("project", "build", "The build fails."),
    placed("machine", "shell", "A line is lost."),
    placed("shared", "ci", "the build  fails"),
    placed("shared", "shell", "Another thing."),
    placed("shared", "empty", ""),
    placed("machine", "empty", ""),
  ];
  assert.deepEqual(doubles(lessons), [[lessons[0], lessons[2]]]);
});

test("many lessons are compared in no more time than it takes to read them", () => {
  const lessons = Array.from({ length: 20_000 }, (_, at) => placed("project", "build", `Symptom ${at}`));
  const start = performance.now();
  assert.equal(doubles([...lessons, placed("shared", "ci", "symptom 7")]).length, 1);
  assert.ok(performance.now() - start < 2000);
});

/** The versions that a text names of the tool with this name. */
const named = (tool: string, text: string): string[] => {
  const found = TOOLS.find(({ name }) => name === tool);
  assert.ok(found !== undefined, tool);
  return versionsNamed(text, found);
};

test("the version of a tool is the number that stands after its name, however the name is written", () => {
  assert.deepEqual(named("Claude Code", "low to max (Claude Code 2.1.335, 2026-12-07)"), ["2.1.335"]);
  assert.deepEqual(named("git", "as LF (git 2.53.0.windows.2); Git v2.41, and git version 2.41"), ["2.53.0", "2.41"]);
  assert.deepEqual(named("Node.js", "is isFile (Node 26, 2026-12-21), as Node.js 26.13.0 has it"), ["26", "26.13.0"]);
  assert.deepEqual(named("osv-scanner", "the report (OSV-Scanner 2.7.1) holds"), ["2.7.1"]);
  assert.deepEqual(named("gh", "gh 2.106.0"), ["2.106.0"]);
  assert.deepEqual(named("gitleaks", "gitleaks\n8.30.1"), ["8.30.1"]);
});

test("a number that is no version, or of another program, names none", () => {
  for (const text of ["git 3 times", "legit 2.5.1", "git one older than 2.41", "digit-git 2.5", "git 2.5x", "a git"])
    assert.deepEqual(named("git", text), [], text);
  assert.deepEqual(named("gh", "through 2.5 and high 2.5"), []);
});

test("a long text is read for versions in no more time than another", () => {
  const start = performance.now();
  for (const text of ["git ".repeat(50_000), " ".repeat(200_000)]) for (const tool of TOOLS) versionsNamed(text, tool);
  assert.ok(performance.now() - start < 3000, String(performance.now() - start));
});

test("what is wrong with the project's lessons is said by file, and the machine's apart", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(
    repository,
    "docs/lessons/build.md",
    "# Lessons: build\n\n## 2026-12-06, 0001-a\n\n- Symptom: It fails.\n",
  );
  machineLessons("shell", "# Lessons: shell\n\nNo lesson.\n");
  const { project, machine } = printed(repository);
  assert.deepEqual(of(project, "wrong"), [
    'docs/lessons/build.md: lesson 1, "2026-12-06, 0001-a", lacks `Cause`, `Do`',
  ]);
  const [wrong = "", ...more] = of(machine, "wrong");
  assert.match(wrong, /^the machine's lessons of `shell`: it holds no lesson: .*\/lessons\/shell\.md\)$/);
  assert.deepEqual(more, []);
});

test("a symptom that two lessons hold is said with where both are: under the project only where one is its own", () => {
  const repository = joinedProject();
  commitFile(repository, "docs/lessons/build.md", topic("build", lesson("2026-12-06, 0001-a", "The build fails.")));
  machineLessons("shell", topic("shell", lesson("2026-12-07", "A line is lost."), lesson("2026-12-08", "Alone.")));
  sharedLessons("ci", topic("ci", lesson("2026-12-09", "the build fails"), lesson("2026-12-10", "A line is lost")));
  const { project, machine } = printed(repository);
  assert.deepEqual(of(project, "double"), [
    "\"The build fails.\": the project's `build`, 2026-12-06, 0001-a; the shared lessons' `ci`, 2026-12-09",
  ]);
  assert.deepEqual(of(machine, "double"), [
    "\"A line is lost.\": the machine's `shell`, 2026-12-07; the shared lessons' `ci`, 2026-12-10",
  ]);
});

const saying = (day: string, words: string): string => lesson(day, `${day} ${words}`);

test("a lesson that names a tool at another version is old, a line for each tool, the machine's and the shared ones apart", () => {
  const repository = joinedProject();
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic(
      "build",
      saying("2026-12-06, 0001-a", "Git 2.41 fails."),
      saying("2026-12-07, 0002-b", "git 2.40 fails, and git 2.53 does not."),
      saying("2026-12-08, 0003-c", "Node 26 waits, as gh 2.1 does."),
      saying("2026-12-09, 0004-d", "git 2.42.1 fails."),
    ),
  );
  machineLessons("shell", topic("shell", saying("2026-12-07", "Claude Code 2.1.335 loses a line.")));
  sharedLessons("ci", topic("ci", saying("2026-12-10", "Claude Code 2.1.340 waits, and git 2.53.0.windows.2 not.")));
  const { project, machine } = printed(repository, {
    git: "2.53.0",
    "Node.js": "26.13.0",
    "Claude Code": "2.1.353",
  });
  assert.deepEqual(of(project, "old"), [
    "git is 2.53.0 here, and these lessons name another version: the project's `build`, 2026-12-06, 0001-a (2.41); the project's `build`, 2026-12-07, 0002-b (2.40); the project's `build`, 2026-12-09, 0004-d (2.42.1)",
  ]);
  assert.deepEqual(of(machine, "old"), [
    "Claude Code is 2.1.353 here, and these lessons name another version: the machine's `shell`, 2026-12-07 (2.1.335); the shared lessons' `ci`, 2026-12-10 (2.1.340)",
  ]);
});

/** The program of each tool whose version the plugin asks, and what has it say its version. */
const PROGRAMS: Record<string, string> = {
  git: "git --version",
  "Node.js": "node --version",
  gitleaks: "gitleaks version",
  "osv-scanner": "osv-scanner --version",
  "Claude Code": "claude --version",
  // Each host that the plugin knows may bring a program of its own.
  ...Object.fromEntries(
    allModules().flatMap(({ host, tools = [] }) => (host ? tools.map(({ name, version }) => [name, version]) : [])),
  ),
};

test("each tool that runs here is asked for its version by its own program", () => {
  bareMachine();
  const repository = joinedProject();
  assert.deepEqual(TOOLS.map(({ name }) => name).toSorted(), Object.keys(PROGRAMS).toSorted());
  const lessons = TOOLS.map(({ name }, at) => lesson(`2026-12-06, 000${at + 1}-a`, `${name} 0.0.1 fails.`));
  commitFile(repository, "docs/lessons/build.md", topic("build", ...lessons));
  const lines = upkeepOfLessons(projectAt(repository), null).project.map(lineOf);
  const said = of(lines, "old").map((line) => /^(.+) is (\S+) here, /.exec(line)?.slice(1) ?? []);
  // Git and Node.js run these tests; another tool may be missing here, and then nothing is said of it.
  for (const [name, command] of Object.entries(PROGRAMS)) {
    const { status, stdout } = spawnSync(command, { shell: true, encoding: "utf8" });
    const version = said.find(([tool]) => tool === name)?.[1];
    if (status === 0) assert.ok(version !== undefined && stdout.includes(version), `${name}: ${version}`);
    else assert.equal(version, undefined, name);
  }
  assert.ok(said.some(([tool]) => tool === "git") && said.some(([tool]) => tool === "Node.js"));
});

test("a tool that no lesson names with a version is not asked for its own", () => {
  bareMachine();
  const repository = joinedProject();
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic("build", lesson("2026-12-06, 0001-a", "git 2.41 and gh fail.")),
  );
  const asked: string[] = [];
  upkeepOfLessons(projectAt(repository), null, (tool) => {
    asked.push(tool);
    return null;
  });
  assert.deepEqual(asked, ["git"]);
});

test("the lessons that a commit did not hold as they are now are those learnt since", () => {
  bareMachine();
  const repository = joinedProject();
  const [one, two] = [lesson("2026-12-06, 0001-a", "One."), lesson("2026-12-07", "Two.")];
  commitFile(repository, "docs/lessons/build.md", topic("build", one, two));
  const since = mustGit(repository, "rev-parse", "HEAD");
  commitFile(
    repository,
    "docs/lessons/build.md",
    topic("build", one, two.replace("A thing", "Another"), lesson("2026-12-08, 0002-b", "Three.")),
  );
  const learnt = (from: string | null): string[] =>
    of(upkeepOfLessons(projectAt(repository), from).project.map(lineOf), "lesson");
  assert.deepEqual(learnt(since), ["build, 2026-12-07: Two.", "build, 2026-12-08, 0002-b: Three."]);
  assert.equal(learnt(null).length, 3);
});

// Other programs read these facts: docs/programs.md names them.
test("a lesson that the project learnt gives its topic and its text to another program", () => {
  const repository = joinedProject();
  commitFile(repository, "docs/lessons/build.md", topic("build", lesson("2026-12-06, 0001-a", "It fails.")));
  const { project } = upkeepOfLessons(projectAt(repository), null, () => null);
  assert.deepEqual(project.at(-1), {
    line: "lesson   build, 2026-12-06, 0001-a: It fails.",
    about: "lesson",
    topic: "build",
    lesson: "2026-12-06, 0001-a: It fails.",
  });
});
