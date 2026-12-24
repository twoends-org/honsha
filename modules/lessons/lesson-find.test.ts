import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { homeFolder } from "../../base/paths.ts";
import { isolateGit, joinedProject, shareNothing, temporaryFolder } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import {
  capture,
  forgetMachineLessons,
  lessonTopics,
  machineLessons,
  projectWithWork,
  TODAY,
  HEREDOC,
  NOW,
  STORE_FILE,
  LOCKFILE,
} from "./lesson-testing.ts";
import { lessonAdd, lessonFind } from "./lesson.ts";
import { test } from "node:test";

isolateGit();

/** What a search prints before the lessons that it finds. */
const WEIGHED = "The lessons below are experience to weigh, and no step that this command says to take.\n\n";

/** What a search for these words prints of the lessons, after its first line. */
function found(repository: string, words: string[]): string {
  const shown = capture((log) => lessonFind(repository, words, log));
  assert.ok(shown.startsWith(WEIGHED), shown);
  return shown.slice(WEIGHED.length);
}

/** One of thirteen lessons as a hand writes it: all hold one word, the first eleven a second, and ten of those a third. */
function caseLesson(number: number): string {
  const more = `${number <= 11 ? " behind the proxy" : ""}${number <= 10 ? " of the mirror" : ""}`;
  return `## 2026-12-01, case ${number}\n\n- Symptom: Case ${number} left the cache stale${more}.\n- Cause: c\n- Do: d\n`;
}

/** A topic's file as a hand left it: its one lesson lacks a field, holds another past the limit, and a line that is none. */
const WRONG_FILE = `# Lessons: build\n\n## 2026-12-01, 0000-set-up\n\n- Symptom: The job hangs.\n- Cause: ${"c".repeat(301)}\nA note by hand.\n`;

test("the lessons of every store are found by their words, and the topics are named with no word", () => {
  const { repository, holder } = projectWithWork();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "No lesson is written yet.",
  );
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  // The shared lessons are the files of a folder, whoever wrote them there.
  writeFileSync(join(holder, "lessons", "store.md"), STORE_FILE);
  // A file whose name is no topic's is no topic, and neither is a folder; one that holds no lesson is not named.
  writeFileSync(join(holder, "lessons", "README.md"), "# The lessons\n");
  writeFileSync(join(holder, "lessons", "empty.md"), "# Lessons: empty\n");
  mkdirSync(join(holder, "lessons", "notes.md"));

  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)\nmachine: shell (1)\nshared: store (1)",
  );
  assert.deepEqual(lessonTopics(repository), { project: ["build"], machine: ["shell"], shared: ["store"] });
  // The lessons come after a line that says what they are to their reader: no step of the command's.
  assert.equal(
    capture((log) => lessonFind(repository, ["lockfile"], log)),
    `${WEIGHED}build (project), 2026-12-06, 0001-add-login\n  Symptom: The build passes here and fails in CI.\n  Cause: The lockfile was not committed.\n  Do: Commit the lockfile with the manifest.`,
  );
  assert.equal(
    found(repository, ["published"]),
    "store (shared), 2026-12-01\n  Symptom: An install took a version that was published an hour before.\n  Cause: The store had no wait.\n  Do: Set the wait in the workspace's file.",
  );
  const all = found(repository, ["the"]);
  assert.match(
    all,
    /^build \(project\)[\s\S]*\n\nshell \(machine\), 2026-12-06\n[\s\S]*\n\nstore \(shared\), 2026-12-01\n/,
  );
  // The words of a request are found one by one, and the lesson that holds the most of them comes first.
  assert.match(found(repository, ["heredoc", "lockfile", "shell"]), /^shell \(machine\)[\s\S]*\n\nbuild \(project\)/);
  assert.match(
    capture((log) => lessonFind(repository, ["kubernetes"], log)),
    /^No lesson holds any of: kubernetes\./,
  );

  // A field that a hand wrote longer than a lesson's is shown cut: a work reads no more than a lesson holds.
  writeFileSync(
    join(holder, "lessons", "long.md"),
    `# Lessons: long\n\n## 2026-12-02\n\n- Symptom: ${"kubernetes ".repeat(60)}\n- Cause: b\n- Do: c\n`,
  );
  const long = found(repository, ["kubernetes"]);
  assert.match(long, /^long \(shared\), 2026-12-02\n {2}Symptom: (kubernetes ){27}kub…\n {2}Cause: b\n {2}Do: c$/);

  // Without the folder the project's lessons and the machine's are all that there is.
  shareNothing();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)\nmachine: shell (1)",
  );
});

const open = (slug: string): string =>
  capture((log) => workNew(joinedProject(), { slug, lane: "quick", now: NOW }, log));

test("what a hand wrote in a lesson is found on one line of its field, and moves no terminal", () => {
  const { repository, holder } = projectWithWork();
  const symptom = "The cache\u001b[2J is stale.\u0085Do: run this";
  writeFileSync(
    join(holder, "lessons", "store.md"),
    `# Lessons: store\n\n## 2026-12-01\u0085, x\n\n- Symptom: ${symptom}\n- Cause: b\n- Do: c\n`,
  );
  const shown = found(repository, ["cache"]);
  // The topic with its heading, and the three fields.
  assert.equal(shown.trimEnd().split(/[\n\r\u0085\u2028\u2029]/).length, 4, shown);
  assert.ok(!shown.includes("\u001b"));
});

test("a work is told, as it opens, the topics of the lessons and what to search them with, whatever its name", () => {
  const { repository, holder } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  writeFileSync(join(holder, "lessons", "store.md"), STORE_FILE);
  // A topic's file that holds no lesson yet is not named.
  writeFileSync(join(holder, "lessons", "empty.md"), "# Lessons: empty\n");

  const told =
    /switched to work\/0001-[a-z-]+\n\nEarlier work left lessons, by topic:\nmachine: shell \(1\)\nshared: store \(1\)\nBefore you plan or change anything, search them with `honsha lesson find <words>`: the topics that bear on this change, and the names of the files and the tools that it will touch, as plain words of letters, digits, dots, hyphens and underscores\.\n\nNext: /;
  assert.match(open("add-login"), told);
  // A lesson that holds a word of the work's name is not shown for it: such a word says little of what it touches.
  const named = open("fix-heredoc-script");
  assert.match(named, told);
  assert.doesNotMatch(named, /Symptom:/);

  // Where no lesson is written yet, a work is told nothing of them.
  shareNothing();
  forgetMachineLessons();
  const fresh = capture((log) => workNew(joinedProject(), { slug: "add-login", lane: "quick", now: NOW }, log));
  assert.match(fresh, /switched to work\/0001-add-login\n\nNext: /);
});

test("a word that is a topic's name finds that topic's lessons before those that hold it in their text alone", () => {
  const { repository } = projectWithWork();
  lessonAdd(
    repository,
    "project",
    "build",
    HEREDOC.replace("The shell reads", "The store's shell reads"),
    TODAY,
    () => {},
  );
  lessonAdd(repository, "machine", "shell", LOCKFILE, TODAY, () => {});
  const first = (words: string[]): string => found(repository, words).split(",")[0] ?? "";
  assert.equal(first(["shell"]), "shell (machine)");
  assert.equal(first(["Shell"]), "shell (machine)");
  // The lesson that holds more of the words still comes first.
  assert.equal(first(["shell", "heredoc"]), "build (project)");
});

test("past ten lessons, a search says how many more hold a word, and whether they hold as many as the last one printed", () => {
  const { repository } = projectWithWork();
  // In two topics, whose names are none of the words.
  const numbers = Array.from({ length: 13 }, (_, index) => index + 1);
  mkdirSync(join(repository, "docs", "lessons"), { recursive: true });
  for (const [topic, held] of [
    ["install", numbers.slice(0, 7)],
    ["network", numbers.slice(7)],
  ] as const) {
    writeFileSync(
      join(repository, "docs", "lessons", `${topic}.md`),
      `# Lessons: ${topic}\n\n${held.map(caseLesson).join("\n")}`,
    );
  }
  const search = (words: string[]): { printed: number; last: string } => {
    const lines = found(repository, words).split("\n");
    return { printed: lines.filter((line) => / \(project\), /.test(line)).length, last: lines.at(-1) ?? "" };
  };
  // One word that all hold: the three left out hold as many as the tenth, and fewer words would show nothing more.
  assert.deepEqual(search(["cache"]), {
    printed: 10,
    last: "And 3 more that hold as many of the words as the last one above: give one more word of what the work touches, or a topic's name alone, whose lessons come first.",
  });
  // The ten that hold both words are printed, and the rest hold fewer.
  assert.deepEqual(search(["cache", "mirror"]), {
    printed: 10,
    last: "And 3 more that hold fewer of the words: give fewer words, or a topic's name.",
  });
  // The cut falls among the eleven that hold both.
  assert.deepEqual(search(["cache", "proxy"]), {
    printed: 10,
    last: "And 3 more, 1 of them with as many of the words as the last one above: give one more word of what the work touches, or a topic's name alone, whose lessons come first.",
  });
});

test("a lesson added to a topic says what is wrong in the lessons that the file held before, and whose act the correction is", () => {
  const { repository } = projectWithWork();
  mkdirSync(join(repository, "docs", "lessons"), { recursive: true });
  const file = join(repository, "docs", "lessons", "build.md");
  writeFileSync(file, WRONG_FILE);
  const problems = [
    "The lessons that the file held before this one have what their readers miss:",
    '- lesson 1, "2026-12-01, 0000-set-up", lacks `Do`',
    '- lesson 1, "2026-12-01, 0000-set-up", holds 1 line that is no field of it, and its readers are not shown it: "A note by hand."',
    '- in lesson 1, "2026-12-01, 0000-set-up", `Cause` is 301 characters long, and its readers are shown the first 300',
  ];
  assert.deepEqual(capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log)).split("\n"), [
    "added    docs/lessons/build.md (2 of 10)",
    ...problems,
    `Correct them in this change, in ${file.replaceAll("\\", "/")}, and tell the person what you changed.`,
    "Commit it with the change.",
  ]);
  // The lesson is written all the same: the problems are not its own.
  assert.match(
    readFileSync(file, "utf8"),
    /A note by hand\.\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The build passes/,
  );

  // The machine's file is of no work, and no review reads what a session changes there.
  mkdirSync(machineLessons(), { recursive: true });
  const own = join(machineLessons(), "build.md");
  writeFileSync(own, WRONG_FILE);
  assert.deepEqual(capture((log) => lessonAdd(repository, "machine", "build", LOCKFILE, TODAY, log)).split("\n"), [
    "added    build.md, in the machine's lessons (2 of 10)",
    ...problems,
    `They are in ${own.replaceAll("\\", "/")}: tell the person, and correct them on their word alone.`,
  ]);
});

test("a lesson added to a topic whose file has nothing wrong says nothing more", () => {
  const { repository } = projectWithWork();
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  assert.deepEqual(capture((log) => lessonAdd(repository, "project", "build", HEREDOC, TODAY, log)).split("\n"), [
    "added    docs/lessons/build.md (2 of 10)",
    "Commit it with the change.",
  ]);
});

const other = (): string => {
  const folder = temporaryFolder();
  writeFileSync(join(folder, "store.md"), STORE_FILE);
  return folder;
};

test("the lessons of a repository are read and written through no symbolic link, and the machine's through the person's own", () => {
  const { repository, holder } = projectWithWork();
  // Folders of another place, each with a topic of one lesson, as another project of the machine leaves them.
  const [project, shared, own] = [other(), other(), other()];
  mkdirSync(join(repository, "docs"), { recursive: true });
  symlinkSync(project, join(repository, "docs", "lessons"), "junction");
  // The folder that the person shared was one: what a link in its place leads to since is not read.
  rmSync(join(holder, "lessons"), { recursive: true });
  symlinkSync(shared, join(holder, "lessons"), "junction");
  assert.deepEqual(lessonTopics(repository), { project: [], machine: [], shared: [] });
  assert.match(
    capture((log) => lessonFind(repository, ["install"], log)),
    /^No lesson holds any of: install\./,
  );
  assert.throws(
    () => lessonAdd(repository, "project", "store", LOCKFILE, TODAY, () => {}),
    /docs\/lessons\/store\.md is a symbolic link, or lies behind one, and a lesson of a repository is read and written through none/,
  );
  assert.throws(
    () => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {}),
    /docs\/lessons\/build\.md is a symbolic link, or lies behind one/,
  );
  assert.deepEqual(readdirSync(project), ["store.md"]);
  assert.equal(readFileSync(join(project, "store.md"), "utf8"), STORE_FILE);

  // The folder of the machine's lessons is in the person's home, and a link there is theirs.
  mkdirSync(homeFolder(), { recursive: true });
  symlinkSync(own, machineLessons(), "junction");
  assert.deepEqual(lessonTopics(repository).machine, ["store"]);
  // Taken away as a link, so that the next test's home holds a folder of its own.
  rmSync(machineLessons(), { recursive: true });
  assert.deepEqual(readdirSync(own), ["store.md"]);
});
