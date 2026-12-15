import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { writeHub } from "../lib/hub.ts";
import { homeFolder } from "../lib/paths.ts";
import {
  closeOnYes,
  commitFile,
  fillWork,
  isolateGit,
  joinedProject,
  mustGit,
  placeHub,
  removeHub,
  temporaryFolder,
  temporaryRepository,
} from "../lib/testing.ts";
import { lessonAdd, lessonFind, lessonsOfWork, lessonTopics } from "./lesson.ts";
import { workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
/** When the works of the tests are opened and closed: the morning of `TODAY`, on this machine's clock. */
const NOW = new Date(2026, 11, 6, 9, 0);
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

/** The folder of the machine's lessons, in the tests' home. */
const machineLessons = (): string => join(homeFolder(), "lessons");

/** Has the tests' home hold no lesson of the machine's, as on a machine where none was written yet. */
function forgetMachineLessons(): void {
  // It removes a folder of a home: never of the home of whoever runs the tests.
  assert.ok(machineLessons().startsWith(tmpdir()), `${machineLessons()} is not of the tests' home`);
  rmSync(machineLessons(), { recursive: true, force: true });
}

/** A project with an open work of the quick lane, on a machine with no lesson of its own that names a hub with none. */
function projectWithWork(): { repository: string; hub: string } {
  const repository = joinedProject();
  forgetMachineLessons();
  const hub = placeHub();
  workNew(repository, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  return { repository, hub };
}

/** A hub that is a repository and has joined, named as the hub of the tests' home, which holds no lesson of the machine's. */
function joinedHub(): string {
  const hub = joinedProject();
  forgetMachineLessons();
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
  closeOnYes(repository, NOW, () => {});
  assert.throws(
    () => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {}),
    /is closed, and a project's lesson is committed with an open work/,
  );
});

test("the machine's lesson is written in the plugin's folder of the person's home, with no work open and no hub", () => {
  const repository = joinedProject();
  forgetMachineLessons();
  removeHub();
  const shown = capture((log) => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, log));
  assert.match(shown, /^added {4}shell\.md, in the machine's lessons \(1 of 10\)$/);
  assert.match(
    readFileSync(join(machineLessons(), "shell.md"), "utf8"),
    /^# Lessons: shell\n\n## 2026-12-06\n\n- Symptom: A script/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], hub: [] });
  // Every project of the machine reads it.
  assert.deepEqual(lessonTopics(joinedProject()).machine, ["shell"]);

  // A session that works on a project writes nothing in the hub, whatever the hub is.
  const hub = temporaryRepository();
  writeHub(homeFolder(), hub);
  lessonAdd(repository, "machine", "shell", LOCKFILE, TODAY, () => {});
  assert.equal(mustGit(hub, "status", "--porcelain", "--untracked-files=all"), "");
  assert.ok(!existsSync(join(hub, "lessons")));
});

test("the hub's lessons are there with the hub: a machine whose hub is gone, or that names none, has the others", () => {
  const { repository, hub } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], hub: ["store"] });

  rmSync(hub, { recursive: true });
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], hub: [] });
  removeHub();
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], hub: [] });
});

test("a lesson of the hub's is written in the hub's own repository alone, with a work of it", () => {
  const { repository, hub } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "hub", "build", LOCKFILE, TODAY, () => {}),
    /the hub's lessons are written in the hub's own repository, with a work of it\. Write this one as the project's/,
  );
  assert.ok(!existsSync(join(hub, "lessons")));
  // A machine that names no hub hears the same, and nothing of how a hub is named: that is the person's to do.
  removeHub();
  assert.throws(
    () => lessonAdd(repository, "hub", "build", LOCKFILE, TODAY, () => {}),
    /^Error: the hub's lessons are written in the hub's own repository, with a work of it\. Write this one as the project's \(`honsha lesson add project <topic>`\), and tell the person that it may hold for other projects$/,
  );

  // In the hub it is a lesson as a project's is: a file of the repository, committed with the work that wrote it.
  const own = joinedHub();
  assert.throws(() => lessonAdd(own, "hub", "build", LOCKFILE, TODAY, () => {}), /main is no work's branch/);
  workNew(own, { slug: "gather-lessons", lane: "quick", now: NOW }, () => {});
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

test("a lesson of the hub's is written from every worktree of the hub's repository, in the folder of its work", () => {
  const hub = joinedHub();
  // The hub's main folder has a work of its own open, which wrote a topic that is not committed yet.
  workNew(hub, { slug: "first", lane: "quick", now: NOW }, () => {});
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  const tree = join(temporaryFolder(), "tree");
  mustGit(hub, "worktree", "add", "--quiet", "--detach", tree, "main");
  assert.throws(() => lessonAdd(tree, "hub", "build", LOCKFILE, TODAY, () => {}), /is no work's branch/);
  workNew(tree, { slug: "second", lane: "quick", now: NOW }, () => {});
  const name = mustGit(tree, "branch", "--show-current").replace("work/", "");

  const shown = capture((log) => lessonAdd(tree, "hub", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}lessons\/build\.md \(1 of 10\)\nCommit it with the work\.$/);
  assert.match(
    readFileSync(join(tree, "lessons", "build.md"), "utf8"),
    new RegExp(`^# Lessons: build\\n\\n## 2026-12-06, ${name}\\n\\n- Symptom: The build passes`),
  );
  // A new topic is set beside those of the folder where it is written, and the main folder's are not there.
  const next = capture((log) => lessonAdd(tree, "hub", "shell", HEREDOC, TODAY, log));
  assert.match(next, /\n"shell" is a new topic\. If the lesson belongs to one of these, move it there: build\.\n/);
  assert.deepEqual(readdirSync(join(hub, "lessons")), ["store.md"]);

  // The machine may name a worktree of the hub, and the work be open in the main folder.
  writeHub(homeFolder(), tree);
  lessonAdd(hub, "hub", "ci", LOCKFILE, TODAY, () => {});
  assert.deepEqual(readdirSync(join(hub, "lessons")).toSorted(), ["ci.md", "store.md"]);
  assert.ok(!existsSync(join(tree, "lessons", "ci.md")));

  // A closed work writes nothing, in a worktree as in the main folder.
  fillWork(tree, name);
  closeOnYes(tree, NOW, () => {});
  assert.throws(
    () => lessonAdd(tree, "hub", "tests", LOCKFILE, TODAY, () => {}),
    /is closed, and a lesson of the hub's is committed with an open work/,
  );
  assert.ok(!existsSync(join(tree, "lessons", "tests.md")));
});

test("a clone of the hub, or another folder of the hub's repository, is not the hub", () => {
  const hub = joinedHub();
  const clone = join(temporaryFolder(), "clone");
  mustGit(hub, "clone", "--quiet", hub, clone);
  workNew(clone, { slug: "copy", lane: "quick", now: NOW }, () => {});
  assert.throws(
    () => lessonAdd(clone, "hub", "build", LOCKFILE, TODAY, () => {}),
    /the hub's lessons are written in the hub's own repository, with a work of it/,
  );
  assert.ok(!existsSync(join(clone, "lessons")));
  assert.ok(!existsSync(join(hub, "lessons")));
  // Nor is any folder where the hub that the machine names is gone.
  rmSync(hub, { recursive: true });
  assert.throws(
    () => lessonAdd(clone, "hub", "build", LOCKFILE, TODAY, () => {}),
    /the hub's lessons are written in the hub's own repository, with a work of it/,
  );

  // A repository of git that holds the hub in a folder of its own, and a project in another.
  const whole = temporaryRepository();
  commitFile(whole, "hub/honsha.json", '{ "verify": [] }\n');
  commitFile(whole, "other/honsha.json", '{ "verify": [] }\n');
  writeHub(homeFolder(), join(whole, "hub"));
  workNew(join(whole, "other"), { slug: "beside", lane: "quick", now: NOW }, () => {});
  assert.throws(
    () => lessonAdd(join(whole, "other"), "hub", "build", LOCKFILE, TODAY, () => {}),
    /the hub's lessons are written in the hub's own repository, with a work of it/,
  );
  assert.ok(!existsSync(join(whole, "other", "lessons")));
  // The hub's folder in a worktree of that repository is the hub.
  const tree = join(temporaryFolder(), "tree");
  mustGit(whole, "worktree", "add", "--quiet", "--detach", tree, "main");
  workNew(join(tree, "hub"), { slug: "inside", lane: "quick", now: NOW }, () => {});
  lessonAdd(join(tree, "hub"), "hub", "build", LOCKFILE, TODAY, () => {});
  assert.ok(existsSync(join(tree, "hub", "lessons", "build.md")));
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

test("a project's lesson whose symptom the hub holds already is written, and said to be there", () => {
  const { repository, hub } = projectWithWork();
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  const same =
    "Symptom: an install took a version that was published an hour before\nCause: No wait here.\nDo: Set it.\n";
  const shown = capture((log) => lessonAdd(repository, "project", "install", same, TODAY, log));
  assert.match(
    shown,
    /^added {4}docs\/lessons\/install\.md \(1 of 10\)\nThe hub's lessons hold this symptom already, in `store` under "2026-12-01", and every project reads it there: keep this one only if it says more of this project, and take it out of its file before the commit if it does not\.\nCommit it with the work\.$/,
  );
  assert.ok(existsSync(join(repository, "docs", "lessons", "install.md")));

  // Another symptom, the machine's store, and a machine without the hub hear nothing of it.
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log)),
    /The hub's lessons/,
  );
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "machine", "install", same, TODAY, log)),
    /The hub's lessons/,
  );
  removeHub();
  const other = same.replace("Cause: No wait here.", "Cause: Another cause.");
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "project", "store", other, TODAY, log)),
    /The hub's lessons/,
  );
});

test("the lessons that a work wrote are named to it, where the machine has a hub that they may be for", () => {
  const { repository, hub } = projectWithWork();
  assert.deepEqual(lessonsOfWork(repository, "0001-add-login"), []);
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  lessonAdd(repository, "project", "shell", HEREDOC, TODAY, () => {});
  // A lesson of another work, and the machine's, are none of this work's.
  writeFileSync(
    join(repository, "docs", "lessons", "ci.md"),
    "# Lessons: ci\n\n## 2026-12-01, 0000-set-up\n\n- Symptom: The job hangs.\n- Cause: It waits.\n- Do: Pass --yes.\n",
  );
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  assert.deepEqual(lessonsOfWork(repository, "0001-add-login"), [
    "The work wrote these lessons:",
    "- build: The build passes here and fails in CI.",
    "- shell: A script written in a heredoc lost its backslashes.",
    "Show them to the person, and say which would hold for other projects too. Write nothing in the hub from here: a lesson for more projects than one is written in the hub's own repository, by a work of it, and taking one there is the person's to do.",
  ]);
  assert.deepEqual(lessonsOfWork(repository, "0000-set-up").slice(0, 2), [
    "The work wrote this lesson:",
    "- ci: The job hangs.",
  ]);
  // A work whose name ends as this one's is another work.
  assert.deepEqual(lessonsOfWork(repository, "add-login"), []);
  // What the hub holds already is said, so that nobody proposes it for the hub again.
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "ci.md"), "# Lessons: ci\n\n## 2026-11-30\n\n- Symptom: the job hangs\n");
  // A lesson that the hub holds is shown, and nobody is asked whether it would hold elsewhere: it does already.
  assert.deepEqual(lessonsOfWork(repository, "0000-set-up"), [
    "The work wrote this lesson:",
    "- ci: The job hangs. (the hub's lessons hold this symptom already, in `ci`)",
    "Show it to the person.",
  ]);
  // Among several the question is of those that the hub does not hold, and of none where it holds them all.
  const held = "# Lessons: build\n\n## 2026-11-30\n\n- Symptom: the build passes here and fails in CI\n";
  writeFileSync(join(hub, "lessons", "build.md"), held);
  assert.deepEqual(lessonsOfWork(repository, "0001-add-login"), [
    "The work wrote these lessons:",
    "- build: The build passes here and fails in CI. (the hub's lessons hold this symptom already, in `build`)",
    "- shell: A script written in a heredoc lost its backslashes.",
    "Show them to the person, and say whether the one that the hub does not hold would hold for other projects too. Write nothing in the hub from here: a lesson for more projects than one is written in the hub's own repository, by a work of it, and taking one there is the person's to do.",
  ]);
  const third =
    "# Lessons: ci\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The cache is stale.\n- Cause: c\n- Do: d\n";
  writeFileSync(join(repository, "docs", "lessons", "cache.md"), third.replace("Lessons: ci", "Lessons: cache"));
  assert.match(
    lessonsOfWork(repository, "0001-add-login").at(-1) ?? "",
    /^Show them to the person, and say which of those that the hub does not hold would hold for other projects too\. /,
  );
  rmSync(join(repository, "docs", "lessons", "cache.md"));
  const both = `${held}\n## 2026-11-29\n\n- Symptom: a script written in a heredoc lost its backslashes\n`;
  writeFileSync(join(hub, "lessons", "build.md"), both);
  assert.equal(lessonsOfWork(repository, "0001-add-login").at(-1), "Show them to the person.");

  // A hub whose folder is gone is no hub to take a lesson to, and neither is none.
  rmSync(hub, { recursive: true });
  assert.deepEqual(lessonsOfWork(repository, "0001-add-login"), []);
  removeHub();
  assert.deepEqual(lessonsOfWork(repository, "0001-add-login"), []);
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
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  // A file whose name is no topic's is no topic, and neither is a folder.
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

  // Without the hub the project's lessons and the machine's are all that there is.
  removeHub();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)\nmachine: shell (1)",
  );
});

test("a work is shown, as it opens, the lessons that hold a word of its name", () => {
  const { repository, hub } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  mkdirSync(join(hub, "lessons"));
  writeFileSync(join(hub, "lessons", "store.md"), STORE_FILE);
  const open = (slug: string, title?: string): string =>
    capture((log) => workNew(joinedProject(), { slug, lane: "quick", title, now: NOW }, log));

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
  forgetMachineLessons();
  const fresh = capture((log) => workNew(joinedProject(), { slug: "add-login", lane: "quick", now: NOW }, log));
  assert.match(fresh, /switched to work\/0001-add-login\n\nNext: /);
});
