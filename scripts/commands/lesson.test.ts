import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { writeHub } from "../lib/hub.ts";
import { homeFolder } from "../lib/paths.ts";
import {
  closeOnYes,
  fillWork,
  isolateGit,
  joinedProject,
  mustGit,
  placeHub,
  removeHub,
  temporaryFolder,
  temporaryRepository,
} from "../lib/testing.ts";
import { lessonAdd, lessonFind, lessonTopics } from "./lesson.ts";
import { workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
const LOCKFILE =
  "Symptom: The build passes here and fails in CI.\nCause: The lockfile was not committed.\nDo: Commit the lockfile with the manifest.\n";
const HEREDOC =
  "Symptom: A script written in a heredoc lost its backslashes.\nCause: The shell reads them.\nDo: Write the file with the edit tool.\n";
/** A topic of the hub's as a person writes its file by hand. */
const STORE_FILE =
  "# Lessons: store\n\n## 2026-12-01\n\n- Symptom: An install took a version that was published an hour before.\n- Cause: The store had no wait.\n- Do: Set the wait in the workspace's file.\n";

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** A project with an open work of the quick lane, on a machine that names a hub with no lesson yet. */
function projectWithWork(): { repository: string; hub: string } {
  const repository = joinedProject();
  const hub = placeHub();
  workNew(repository, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  return { repository, hub };
}

/** A hub that is a repository and has joined, named as the hub of the tests' home. */
function joinedHub(): string {
  const hub = joinedProject();
  writeHub(homeFolder(), hub);
  return hub;
}

test("a project's lesson is written in the repository, under the work that learnt it", () => {
  const { repository } = projectWithWork();
  const shown = capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}docs\/lessons\/build\.md \(1 of 10\)\nCommit it with the work\.$/);
  assert.equal(
    readFileSync(join(repository, "docs", "lessons", "build.md"), "utf8"),
    "# Lessons: build\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The build passes here and fails in CI.\n- Cause: The lockfile was not committed.\n- Do: Commit the lockfile with the manifest.\n",
  );
});

test("a project's lesson needs an open work, since nothing changes in the repository outside one", () => {
  const onMain = joinedProject();
  assert.throws(() => lessonAdd(onMain, "project", "build", LOCKFILE, TODAY, () => {}), /main is no work's branch/);
  assert.ok(!existsSync(join(onMain, "docs", "lessons")));

  const { repository } = projectWithWork();
  fillWork(repository, "0001-add-login");
  closeOnYes(repository, TODAY, () => {});
  assert.throws(
    () => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {}),
    /is closed, and a project's lesson is committed with an open work/,
  );
});

test("the machine's lesson is written in the hub, in a folder that git does not read, from a project with no work open", () => {
  const repository = joinedProject();
  const hub = temporaryRepository();
  writeHub(homeFolder(), hub);
  const shown = capture((log) => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, log));
  assert.match(shown, /^added {4}shell\.md, in the machine's lessons \(1 of 10\)$/);
  assert.match(
    readFileSync(join(hub, "lessons", "machine", "shell.md"), "utf8"),
    /^# Lessons: shell\n\n## 2026-12-06\n\n- Symptom: A script/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
  // What is true of one machine is no file of the hub's repository, which other machines hold too.
  assert.equal(mustGit(hub, "status", "--porcelain", "--untracked-files=all"), "");
  lessonAdd(repository, "machine", "shell", LOCKFILE, TODAY, () => {});
  assert.equal(mustGit(hub, "status", "--porcelain", "--untracked-files=all"), "");
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], hub: [] });
});

test("the machine's lesson is refused where it would be a file of the hub's repository, or of another folder", () => {
  const repository = joinedProject();
  const add = (): void => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  const reads =
    /: git reads lessons\/machine\/shell\.md in the hub, and the machine's lessons are no file of its repository/;

  // A folder that someone gave a `.gitignore` of their own, which keeps nothing from git.
  const open = temporaryRepository();
  writeHub(homeFolder(), open);
  mkdirSync(join(open, "lessons", "machine"), { recursive: true });
  writeFileSync(join(open, "lessons", "machine", ".gitignore"), "# nothing\n");
  assert.throws(add, reads);
  assert.ok(!existsSync(join(open, "lessons", "machine", "shell.md")));

  // A topic that the hub's repository tracks already.
  const tracked = temporaryRepository();
  writeHub(homeFolder(), tracked);
  mkdirSync(join(tracked, "lessons", "machine"), { recursive: true });
  writeFileSync(join(tracked, "lessons", "machine", "shell.md"), "# Lessons: shell\n");
  mustGit(tracked, "add", "--all");
  mustGit(tracked, "commit", "--message", "chore: track a lesson");
  assert.throws(add, reads);
  assert.equal(mustGit(tracked, "status", "--porcelain"), "");

  // A link in the place of the folder, which leads to the hub's root.
  const linked = temporaryRepository();
  writeHub(homeFolder(), linked);
  mkdirSync(join(linked, "lessons"));
  symlinkSync(linked, join(linked, "lessons", "machine"), "junction");
  assert.throws(
    add,
    /: the machine's lessons are kept in .+\/lessons\/machine, and that path leads to another folder$/,
  );
  assert.ok(!existsSync(join(linked, ".gitignore")));
  assert.ok(!existsSync(join(linked, "shell.md")));
});

test("on a machine that names no hub, or one that is gone, the machine has no lessons and none can be written", () => {
  const repository = joinedProject();
  removeHub();
  assert.throws(
    () => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {}),
    /the machine's lessons are kept in the hub, and this machine names none: `honsha hub <folder>` names one$/,
  );
  assert.deepEqual(lessonTopics(repository), { project: [], machine: [], hub: [] });

  const hub = placeHub();
  rmSync(hub, { recursive: true });
  assert.throws(
    () => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {}),
    /the machine's lessons are kept in the hub, and its folder is not there: `honsha doctor` says where it was$/,
  );
  assert.ok(!existsSync(hub));
  assert.deepEqual(lessonTopics(repository), { project: [], machine: [], hub: [] });
});

test("a lesson of the hub's is written in the hub's own repository alone, with a work of it", () => {
  const { repository, hub } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "hub", "build", LOCKFILE, TODAY, () => {}),
    /the hub's lessons are written in the hub's own repository, with a work of it\. Write this one as the project's/,
  );
  assert.ok(!existsSync(join(hub, "lessons")));
  removeHub();
  assert.throws(
    () => lessonAdd(repository, "hub", "build", LOCKFILE, TODAY, () => {}),
    /this machine names no hub: `honsha hub <folder>` names one$/,
  );

  // In the hub it is a lesson as a project's is: a file of the repository, committed with the work that wrote it.
  const own = joinedHub();
  assert.throws(() => lessonAdd(own, "hub", "build", LOCKFILE, TODAY, () => {}), /main is no work's branch/);
  workNew(own, { slug: "gather-lessons", lane: "quick", today: TODAY }, () => {});
  const shown = capture((log) => lessonAdd(own, "hub", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}lessons\/build\.md \(1 of 10\)\nCommit it with the work\.$/);
  assert.match(
    readFileSync(join(own, "lessons", "build.md"), "utf8"),
    /^# Lessons: build\n\n## 2026-12-06, 0001-gather-lessons\n\n- Symptom: The build passes/,
  );
  // The hub's own lessons, of the project that it is, are another store.
  lessonAdd(own, "project", "layout", HEREDOC, TODAY, () => {});
  assert.deepEqual(lessonTopics(own), { project: ["layout"], machine: [], hub: ["build"] });

  // The machine may name the hub by another path that leads to the same folder.
  const link = join(temporaryFolder(), "hub");
  symlinkSync(own, link, "junction");
  writeHub(homeFolder(), link);
  lessonAdd(own, "hub", "shell", HEREDOC, TODAY, () => {});
  assert.ok(existsSync(join(own, "lessons", "shell.md")));
});

test("a store that does not exist, a wrong topic and a wrong lesson write nothing", () => {
  const { repository } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "plugin", "build", LOCKFILE, TODAY, () => {}),
    /a lesson is the project's, the machine's or the hub's: "plugin" is none of project, machine, hub/,
  );
  assert.throws(() => lessonAdd(repository, "project", "Build", LOCKFILE, TODAY, () => {}), /is no name for a topic/);
  assert.throws(
    () => lessonAdd(repository, "project", "build", "It broke.", TODAY, () => {}),
    /a lesson is three lines/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
});

test("a new topic names the ones that the store has, so that a lesson is not put beside its own topic", () => {
  const { repository } = projectWithWork();
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  const shown = capture((log) =>
    lessonAdd(
      repository,
      "project",
      "ci",
      "Symptom: The job hangs.\nCause: It waits for input.\nDo: Pass --yes.\n",
      TODAY,
      log,
    ),
  );
  assert.match(shown, /"ci" is a new topic\. If the lesson belongs to one of these, move it there: build\./);
  const again = capture((log) =>
    lessonAdd(
      repository,
      "project",
      "ci",
      "Symptom: The job is slow.\nCause: No cache.\nDo: Cache the store.\n",
      TODAY,
      log,
    ),
  );
  assert.doesNotMatch(again, /new topic/);
  assert.match(again, /\(2 of 10\)/);
});

test("the lessons of every store are found by their words, and the topics are named with no word", () => {
  const { repository, hub } = projectWithWork();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "No lesson is written yet.",
  );
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  // The hub's lessons are files that its own repository holds, whoever wrote them there.
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  // A file whose name is no topic's is no topic, and neither is the folder of the machine's lessons.
  writeFileSync(join(hub, "lessons", "README.md"), "# The lessons\n");
  mkdirSync(join(hub, "lessons", "notes.md"));

  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)\nmachine: shell (1)\nhub: store (1)",
  );
  assert.deepEqual(lessonTopics(repository), { project: ["build"], machine: ["shell"], hub: ["store"] });
  assert.equal(
    capture((log) => lessonFind(repository, ["lockfile"], log)),
    "build (project), 2026-12-06, 0001-add-login\n  Symptom: The build passes here and fails in CI.\n  Cause: The lockfile was not committed.\n  Do: Commit the lockfile with the manifest.",
  );
  assert.equal(
    capture((log) => lessonFind(repository, ["published"], log)),
    "store (hub), 2026-12-01\n  Symptom: An install took a version that was published an hour before.\n  Cause: The store had no wait.\n  Do: Set the wait in the workspace's file.",
  );
  const all = capture((log) => lessonFind(repository, ["the"], log));
  assert.match(
    all,
    /^build \(project\)[\s\S]*\n\nshell \(machine\), 2026-12-06\n[\s\S]*\n\nstore \(hub\), 2026-12-01\n/,
  );
  // The words of a request are found one by one, and the lesson that holds the most of them comes first.
  assert.match(
    capture((log) => lessonFind(repository, ["heredoc", "lockfile", "shell"], log)),
    /^shell \(machine\)[\s\S]*\n\nbuild \(project\)/,
  );
  assert.match(
    capture((log) => lessonFind(repository, ["kubernetes"], log)),
    /^No lesson holds any of: kubernetes\./,
  );

  // A field that a hand wrote longer than a lesson's is shown cut: a work reads no more than a lesson holds.
  writeFileSync(
    join(hub, "lessons", "long.md"),
    `# Lessons: long\n\n## 2026-12-02\n\n- Symptom: ${"kubernetes ".repeat(60)}\n- Cause: b\n- Do: c\n`,
  );
  const long = capture((log) => lessonFind(repository, ["kubernetes"], log));
  assert.match(long, /^long \(hub\), 2026-12-02\n {2}Symptom: (kubernetes ){27}kub…\n {2}Cause: b\n {2}Do: c$/);

  // Without the hub the project's lessons are all that there is.
  removeHub();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)",
  );
});

test("a work is shown, as it opens, the lessons that hold a word of its name", () => {
  const { repository, hub } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  const open = (slug: string, title?: string): string =>
    capture((log) => workNew(joinedProject(), { slug, lane: "quick", title, today: TODAY }, log));

  assert.match(
    open("fix-heredoc-script"),
    /switched to work\/0001-fix-heredoc-script\n\nEarlier work left these lessons, which hold a word of this work's name\. Read them before you plan:\n\nshell \(machine\), 2026-12-06\n {2}Symptom: A script written in a heredoc lost its backslashes\.\n[\s\S]*\n\n`honsha lesson find <words>` looks further, with the words of the person's request\.\n\nNext: /,
  );
  assert.match(open("add-login", "Keep the backslashes"), /Earlier work left these lessons[\s\S]*shell \(machine\)/);
  assert.match(open("set-the-install-wait"), /Earlier work left these lessons[\s\S]*store \(hub\), 2026-12-01\n/);
  assert.match(
    open("add-login"),
    /switched to work\/0001-add-login\n\nNo lesson holds a word of this work's name\. `honsha lesson find <words>` looks further/,
  );
  // Where no lesson is written yet, a work is told nothing of them.
  removeHub();
  const fresh = capture((log) => workNew(joinedProject(), { slug: "add-login", lane: "quick", today: TODAY }, log));
  assert.match(fresh, /switched to work\/0001-add-login\n\nNext: /);
});
