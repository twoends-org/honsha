import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import {
  branchesOf,
  lockfile,
  type Lockfile,
  NO_BRANCH,
  NOW,
  onBranch,
  readsLockfiles,
  run,
  withWork,
  write,
  WORK,
} from "./dependencies-testing.ts";
import { test } from "node:test";

isolateGit();

/** Changes `main` as `change` does, then goes back to the work's branch. */
function onMain(repository: string, change: () => void): void {
  mustGit(repository, "switch", "main");
  change();
  mustGit(repository, "switch", `work/${WORK}`);
}

/** Has `main` take what a branch changes in a commit of its own, as the host does with a squash. */
const squash = (repository: string, branch: string): void =>
  onMain(repository, () => {
    mustGit(repository, "merge", "--squash", branch);
    mustGit(repository, "commit", "--message", `chore: squash ${branch}`);
  });

/** A lockfile of forty packages, each on a line of its own as a package manager writes them, but for those given. */
const longLockfile = (given: Lockfile): string => {
  const held = Object.fromEntries(Array.from({ length: 40 }, (_, index) => [`p${index + 10}`, "1.0.0"]));
  return `${JSON.stringify({ ...held, ...given }, null, 2)}\n`;
};

/** A project whose `main` holds such a lockfile, with an open work, and `bot`, a branch that changes `p40` in it. */
function withBot(): string {
  const repository = joinedProject();
  commitFile(repository, "package-lock.json", longLockfile({}));
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  onBranch(repository, "bot", "package-lock.json", longLockfile({ p40: "2.0.0" }));
  return repository;
}

const BOT = "branch   bot, here: package-lock.json";
const IN_CONFLICT = "In conflict with main, so it may be merged already: package-lock.json";

test("another branch that changes a file of dependencies is named, here, on origin or both, with what this work changes too", () => {
  const repository = withWork({ ms: "2.1.2" });
  onBranch(repository, "work/0002-other", "package-lock.json", lockfile({ ms: "2.1.3" }));
  mustGit(repository, "update-ref", "refs/remotes/origin/work/0002-other", "work/0002-other");
  onBranch(repository, "bot", "app/go.mod", "module app\n");
  mustGit(repository, "update-ref", "refs/remotes/origin/bot", "bot");
  mustGit(repository, "branch", "-D", "bot");
  onBranch(repository, "notes", "notes.md", "notes\n");
  // The work's own branch as origin has it, and the name that origin's default branch goes by, are no other branch.
  commitFile(repository, "package.json", "{}\n");
  mustGit(repository, "update-ref", `refs/remotes/origin/work/${WORK}`, "HEAD");
  mustGit(repository, "symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/work/${WORK}`);
  assert.deepEqual(run(repository, readsLockfiles).branches, [
    "branch   work/0002-other, here and on origin: package-lock.json",
    "branch   bot, on origin: app/go.mod",
  ]);
  write(repository, "package-lock.json", lockfile({ ms: "2.1.4" }));
  assert.equal(
    run(repository, readsLockfiles).branches[0],
    "branch   work/0002-other, here and on origin: package-lock.json. This change touches package-lock.json too",
  );
});

test("a branch that was merged by a squash is left out, also where the squash joined its lockfile with another change", () => {
  const repository = withBot();
  onMain(repository, () => commitFile(repository, "package-lock.json", longLockfile({ p12: "2.0.0" })));
  assert.deepEqual(branchesOf(repository), [BOT]);
  squash(repository, "bot");
  assert.deepEqual(branchesOf(repository), [NO_BRANCH]);
  onMain(repository, () =>
    commitFile(repository, "package-lock.json", longLockfile({ p12: "2.0.0", p25: "2.0.0", p40: "2.0.0" })),
  );
  assert.deepEqual(branchesOf(repository), [NO_BRANCH]);
  // It goes on after its merge, and changes the lockfile again.
  mustGit(repository, "switch", "bot");
  commitFile(repository, "package-lock.json", longLockfile({ p33: "2.0.0", p40: "2.0.0" }));
  mustGit(repository, "switch", `work/${WORK}`);
  assert.deepEqual(branchesOf(repository), [BOT]);
});

test("a branch that was merged by a squash, and whose lines changed again since, is named with its conflict", () => {
  const repository = withBot();
  squash(repository, "bot");
  onMain(repository, () => commitFile(repository, "package-lock.json", longLockfile({ p40: "3.0.0" })));
  assert.deepEqual(branchesOf(repository), [`${BOT}. ${IN_CONFLICT}`]);
});

test("a conflict in a file that is none of dependencies does not have a branch named", () => {
  const repository = withBot();
  mustGit(repository, "switch", "bot");
  commitFile(repository, "docs/work/0002-bot.md", "open\n");
  mustGit(repository, "switch", `work/${WORK}`);
  squash(repository, "bot");
  mustGit(repository, "switch", "bot");
  commitFile(repository, "docs/work/0002-bot.md", "gone on\n");
  mustGit(repository, "switch", `work/${WORK}`);
  assert.deepEqual(branchesOf(repository), [NO_BRANCH]);
  // Beside such a conflict, a lockfile that the merge would change is named, and in no conflict.
  mustGit(repository, "switch", "bot");
  commitFile(repository, "package-lock.json", longLockfile({ p20: "2.0.0", p40: "2.0.0" }));
  mustGit(repository, "switch", `work/${WORK}`);
  assert.deepEqual(branchesOf(repository), [BOT]);
});

test("a branch still open is named by the place to which the default branch moved its lockfile", () => {
  const repository = withBot();
  onMain(repository, () => {
    mkdirSync(join(repository, "web"));
    mustGit(repository, "mv", "package-lock.json", "web/package-lock.json");
    mustGit(repository, "commit", "--message", "chore: move the lockfile");
  });
  assert.deepEqual(branchesOf(repository), ["branch   bot, here: web/package-lock.json"]);
});

test("a branch whose change the default branch took and then took back is named: its merge would bring it again", () => {
  const repository = withBot();
  squash(repository, "bot");
  assert.deepEqual(branchesOf(repository), [NO_BRANCH]);
  onMain(repository, () => mustGit(repository, "revert", "--no-edit", "HEAD"));
  assert.deepEqual(branchesOf(repository), [BOT]);
});

test("a branch that takes a lockfile away is named, and so is one that changes one which git cannot join", () => {
  const repository = withBot();
  mustGit(repository, "branch", "-D", "bot");
  mustGit(repository, "switch", "--create", "takes-away", "main");
  mustGit(repository, "rm", "--quiet", "package-lock.json");
  mustGit(repository, "commit", "--message", "chore: take the lockfile away");
  mustGit(repository, "switch", `work/${WORK}`);
  assert.deepEqual(branchesOf(repository), ["branch   takes-away, here: package-lock.json"]);
  mustGit(repository, "branch", "-D", "takes-away");
  onBranch(repository, "binary", "bun.lockb", "\0one");
  onMain(repository, () => commitFile(repository, "bun.lockb", "\0two"));
  assert.deepEqual(branchesOf(repository), [
    "branch   binary, here: bun.lockb. In conflict with main, so it may be merged already: bun.lockb",
  ]);
});

test("a branch that git cannot merge is named with why, and stops no other", () => {
  const repository = withBot();
  onBranch(repository, "broken", "package.json", "{}\n");
  const tree = mustGit(repository, "rev-parse", "broken^{tree}");
  rmSync(join(repository, ".git", "objects", tree.slice(0, 2), tree.slice(2)));
  const [broken = "", ...others] = branchesOf(repository);
  assert.match(broken, /^branch {3}broken, here: git could not say what its merge changes \(.+\)$/);
  assert.ok(broken.includes(tree), broken);
  assert.deepEqual(others, [BOT]);
});

test("a program that the repository names to merge a lockfile does not run", () => {
  const repository = joinedProject();
  const ran = join(temporaryFolder(), "ran").replaceAll("\\", "/");
  commitFile(repository, ".gitattributes", "package-lock.json merge=own\n");
  commitFile(repository, "package-lock.json", lockfile({ ms: "2.1.2" }));
  mustGit(repository, "config", "merge.own.driver", `touch '${ran}'`);
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  onBranch(repository, "bot", "package-lock.json", lockfile({ ms: "2.1.3" }));
  onMain(repository, () => commitFile(repository, "package-lock.json", lockfile({ ms: "2.1.4" })));
  assert.deepEqual(branchesOf(repository), [`${BOT}. ${IN_CONFLICT}`]);
  assert.ok(!existsSync(ran));
});

test("of a branch that changes many files the line names ten, the lockfiles first, and says how many more", () => {
  const repository = joinedProject();
  commitFile(repository, "odd.lock", lockfile({ ms: "2.1.2" }));
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  // A sign that passes for a space does not cut the name of the branch to that of the work's.
  mustGit(repository, "switch", "--create", `work/${WORK}\u00a0more`, "main");
  for (let index = 10; index < 22; index += 1) write(repository, `p${index}/package.json`, "{}\n");
  // One by its name, and one since the scanner reads it.
  write(repository, "pnpm-lock.yaml", "lockfileVersion: 9\n");
  write(repository, "odd.lock", lockfile({ ms: "2.1.3" }));
  mustGit(repository, "add", "*/package.json", "pnpm-lock.yaml", "odd.lock");
  mustGit(repository, "commit", "--message", "chore: many");
  mustGit(repository, "switch", `work/${WORK}`);
  const eight = Array.from({ length: 8 }, (_, index) => `p${index + 10}/package.json`).join(", ");
  assert.deepEqual(branchesOf(repository), [
    `branch   work/${WORK}\u00a0more, here: odd.lock, pnpm-lock.yaml, ${eight}, and 4 more`,
  ]);
});

test("of the branches that change a lockfile, the one in conflict comes last", () => {
  const repository = withBot();
  onBranch(repository, "later", "package-lock.json", longLockfile({ p12: "2.0.0" }));
  onBranch(repository, "a-manifest", "package.json", "{}\n");
  onMain(repository, () => commitFile(repository, "package-lock.json", longLockfile({ p40: "3.0.0" })));
  assert.deepEqual(branchesOf(repository), [
    "branch   later, here: package-lock.json",
    `${BOT}. ${IN_CONFLICT}`,
    "branch   a-manifest, here: package.json",
  ]);
});
