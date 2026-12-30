import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { spawnSync } from "../../base/programs.ts";
import { commitFile, isolateGit, joinedProject, publishedProject, temporaryFolder } from "../../base/testing.ts";
import { worktrees } from "../../base/worktrees.ts";
import { workReopen } from "./close.ts";
import { closeOnYes, fillWork } from "./testing.ts";
import { workClear } from "./update.ts";
import { capture, LATER, NOW, open, PASSES } from "./work-testing.ts";

isolateGit();

/** Adds a word to a file outside the repository at each run. */
const counting = (file: string, word = "ran"): string =>
  `node -e "require('fs').appendFileSync('${file.replaceAll("\\", "/")}','${word} ')"`;

const ran = (file: string): string => (existsSync(file) ? readFileSync(file, "utf8").trim() : "");

interface Hosted {
  repository: string;
  host: string;
  /** What the commands of `publish` wrote. */
  file: string;
}

function hosted(publish?: (file: string) => string[], provider = "other"): Hosted {
  const file = join(temporaryFolder(), "ran.txt");
  const commands = publish === undefined ? {} : { publish: publish(file) };
  const { repository, origin } = publishedProject({ verify: [PASSES], provider, public: false, ...commands });
  return { repository, host: origin, file };
}

function writeProfile(folder: string, changed: object): void {
  const file = join(folder, "honsha.json");
  const held = JSON.parse(readFileSync(file, "utf8")) as object;
  writeFileSync(file, `${JSON.stringify({ ...held, ...changed })}\n`);
}

/** Opens a work in a worktree of its own, and closes it there, which pushes its branch. */
function closedWork(repository: string, slug: string): { tree: string; branch: string } {
  const tree = join(temporaryFolder(), slug);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree, "main");
  open(tree, slug);
  const branch = mustGit(tree, "branch", "--show-current");
  fillWork(tree, branch.replace("work/", ""));
  closeOnYes(tree, NOW, () => {});
  return { tree, branch };
}

function squashOnHost(host: string, branch: string): void {
  const person = temporaryFolder();
  mustGit(person, "clone", "--quiet", host, ".");
  mustGit(person, "fetch", "--quiet", "origin", branch);
  mustGit(person, "merge", "--quiet", "--squash", "FETCH_HEAD");
  mustGit(person, "commit", "--quiet", "--message", `feat: ${branch}`);
  mustGit(person, "push", "--quiet", "origin", "main");
}

const worktreeOf = (repository: string, branch: string): string =>
  worktrees(repository)?.find((tree) => tree.branch === `refs/heads/${branch}`)?.folder ?? "";

const clear = (folder: string): string => capture((log) => workClear(folder, log));

test("once the person merged, clearing runs the commands of `publish` on the merged version, and once for the merge", () => {
  const { repository, host, file } = hosted((to) => [counting(to), `git rev-parse HEAD > "${to}.at"`]);
  const { branch } = closedWork(repository, "first");
  assert.doesNotMatch(clear(repository), /^ran /m);
  assert.equal(ran(file), "");

  squashOnHost(host, branch);
  const shown = clear(repository);
  assert.match(shown, /^cleared {2}work\/0001-first, /m);
  assert.match(shown, /\nran {6}node -e .+\nran {6}git rev-parse HEAD /);
  assert.equal(ran(`${file}.at`), mustGit(host, "--git-dir=.", "rev-parse", "main"));
  assert.doesNotMatch(clear(repository), /^ran /m);
  assert.equal(ran(file), "ran");
});

test("works merged before one clearing have the commands run once, and `honsha work new` runs none", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const works = ["first", "second"].map((slug) => closedWork(repository, slug));
  for (const { branch } of works) squashOnHost(host, branch);
  const tree = join(temporaryFolder(), "third");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree, "main");
  open(tree, "third");
  assert.equal(ran(file), "");
  clear(repository);
  assert.equal(ran(file), "ran");
});

test("a clone where the work was not made runs nothing", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const { branch } = closedWork(repository, "first");
  const other = temporaryFolder();
  mustGit(other, "clone", "--quiet", host, ".");
  squashOnHost(host, branch);
  assert.match(clear(other), /^updated {2}main to origin\/main$/m);
  assert.equal(ran(file), "");
});

test("the commands are those that the default branch holds, and never those of a branch", () => {
  const { repository, host, file } = hosted((to) => [counting(to, "merged")]);
  const { branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  const tree = join(temporaryFolder(), "other");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "other", tree, "main");
  writeProfile(tree, { publish: [counting(file, "branch")] });
  clear(tree);
  assert.equal(ran(file), "merged");
});

test("a command that fails is told with what to do, nothing of the clearing is lost, and the next one runs them again", () => {
  const { repository, host, file } = hosted((to) => [
    counting(to),
    `node -e "console.log('no room');process.exit(require('fs').existsSync('${to.replaceAll("\\", "/")}.ok')?0:3)"`,
  ]);
  const { tree, branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  const lines: string[] = [];
  assert.throws(
    () => workClear(repository, (line) => lines.push(line)),
    /main holds the merged work, .*`honsha work clear` runs .* again from the first.*status 3\. Tell the person\nno room/s,
  );
  assert.match(lines.join("\n"), /^cleared {2}work\/0001-first, /m);
  assert.ok(!existsSync(tree));
  writeFileSync(`${file}.ok`, "");
  assert.match(clear(repository), /^ran /m);
  assert.equal(ran(file), "ran ran");
});

test("the commands wait for a folder that holds the merged version and nothing else", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const { branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  writeFileSync(join(repository, "draft.txt"), "not committed\n");
  assert.throws(() => clear(repository), /holds changes that are not committed/);
  mustGit(repository, "add", "--all");
  mustGit(repository, "switch", "--quiet", "--create", "draft");
  mustGit(repository, "commit", "--quiet", "--message", "draft");
  assert.throws(() => clear(repository), /no folder has main/);
  assert.equal(ran(file), "");
  mustGit(repository, "switch", "--quiet", "--detach", "main");
  clear(repository);
  assert.equal(ran(file), "ran");
});

test("a work closed again after a reopen counts once that close is merged, and not by an earlier one", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const { tree, branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  workReopen(tree, LATER, () => {});
  commitFile(tree, "more.txt", "more\n");
  mustGit(tree, "commit", "--quiet", "--all", "--message", "reopen");
  closeOnYes(tree, LATER, () => {});
  clear(repository);
  assert.equal(ran(file), "");
});

test("where the merged profile cannot be read it is said, and the commands run once it is corrected", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const { branch } = closedWork(repository, "first");
  const change = (publish: unknown): void => {
    const person = temporaryFolder();
    mustGit(person, "clone", "--quiet", host, ".");
    writeProfile(person, { publish });
    mustGit(person, "commit", "--quiet", "--all", "--message", "the profile");
    mustGit(person, "push", "--quiet", "origin", "main");
  };
  squashOnHost(host, branch);
  change("no list");
  assert.throws(() => clear(repository), /did not all run\. .+"publish" must be a list of commands/);
  change([counting(file)]);
  mustGit(repository, "pull", "--quiet", "--ff-only", "origin", "main");
  clear(repository);
  assert.equal(ran(file), "ran");
});

test("a project with no `publish` has nothing run and nothing said of it", () => {
  const { repository, host } = hosted();
  const { branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  assert.doesNotMatch(clear(repository), /publish|^ran /m);
});

test("where the person merges in the clone itself, the commands are those that the merge brought, and not origin's", () => {
  const { repository, host, file } = hosted((to) => [counting(to, "older")], "none");
  const { branch } = closedWork(repository, "first");
  // Origin holds commands that the person fetched and did not take.
  const other = temporaryFolder();
  mustGit(other, "clone", "--quiet", host, ".");
  writeProfile(other, { publish: [counting(file, "origin")] });
  mustGit(other, "commit", "--quiet", "--all", "--message", "other commands");
  mustGit(other, "push", "--quiet", "origin", "main");
  mustGit(repository, "fetch", "--quiet", "origin");
  mustGit(repository, "merge", "--quiet", "--no-ff", "--no-commit", branch);
  writeProfile(repository, { publish: [counting(file, "merged")] });
  mustGit(repository, "commit", "--quiet", "--all", "--message", "Merge");
  clear(repository);
  assert.equal(ran(file), "merged");
});

test("a work's branch that names itself the default one has none of its commands run", () => {
  const file = join(temporaryFolder(), "ran.txt");
  const repository = joinedProject({ verify: [PASSES], defaultBranch: "trunk" });
  mustGit(repository, "branch", "--move", "main", "trunk");
  open(repository, "first");
  writeProfile(repository, { defaultBranch: "work/0001-first", publish: [counting(file)] });
  fillWork(repository, "0001-first");
  closeOnYes(repository, NOW, () => {});
  clear(repository);
  // A disk that does not tell capitals apart finds the branch by this name too.
  mustGit(repository, "branch", "--force", "Work/0001-first");
  writeProfile(repository, { defaultBranch: "Work/0001-first" });
  mustGit(repository, "commit", "--quiet", "--all", "--message", "other capitals");
  clear(repository);
  assert.equal(ran(file), "");
});

test("a close that stopped before it was done, and is taken up again, has the commands run after the merge too", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  // Nothing can be written in the place of the mark.
  const mark = join(repository, ".git", "honsha", "awaits-merge", "0001-first");
  mkdirSync(mark, { recursive: true });
  assert.throws(() => closedWork(repository, "first"));
  rmSync(mark, { recursive: true });
  const tree = worktreeOf(repository, "work/0001-first");
  closeOnYes(tree, NOW, () => {});
  squashOnHost(host, "work/0001-first");
  clear(repository);
  assert.equal(ran(file), "ran");
});

test("while another session of the clone runs the commands none is started, and one that was cut short holds nothing", () => {
  const { repository, host, file } = hosted((to) => [counting(to)]);
  const { branch } = closedWork(repository, "first");
  squashOnHost(host, branch);
  const running = join(repository, ".git", "honsha", "publish-running");
  writeFileSync(running, String(process.pid));
  assert.throws(() => clear(repository), /^Error: another `honsha work clear` is at the commands of `publish`/);
  assert.equal(ran(file), "");
  const ended = spawnSync(process.execPath, ["--version"]).pid;
  writeFileSync(running, String(ended));
  clear(repository);
  assert.equal(ran(file), "ran");
  assert.ok(!existsSync(running));
});

test("a close says what comes after the merge only where the project has commands of `publish`", () => {
  for (const [publish, says] of [
    [(to: string) => [counting(to)], true],
    [undefined, false],
  ] as const) {
    const { repository } = hosted(publish);
    open(repository, "first");
    fillWork(repository, "0001-first");
    const shown = capture((log) => closeOnYes(repository, NOW, log));
    assert.equal(/run `honsha work clear`.*commands of `publish`/.test(shown), says, shown);
  }
});
