import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import {
  branchesOf,
  filesLine,
  lockfile,
  NO_BRANCH,
  NOW,
  readsLockfiles,
  run,
  withWork,
  write,
  WORK,
} from "./dependencies-testing.ts";
import { originTips } from "./branches.ts";
import { dependencies } from "./dependencies.ts";
import { test } from "node:test";

isolateGit();

/** A project whose origin is another repository on this machine, with an open work, and that origin. */
function withOrigin(): { repository: string; origin: string } {
  const origin = joinedProject({ provider: "other", verify: ["true"] });
  const repository = temporaryFolder();
  mustGit(repository, "clone", "--quiet", origin, ".");
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  return { repository, origin };
}

const refsOf = (repository: string): string => mustGit(repository, "for-each-ref", "refs/remotes");

test("the files that the work changes itself are all named", () => {
  const repository = withWork();
  const files = Array.from({ length: 12 }, (_, index) => `p${index + 10}/package.json`);
  for (const file of files) write(repository, file, "{}\n");
  assert.equal(run(repository, readsLockfiles).packages[0], filesLine(files.join(", ")));
});

test("a branch that shares no commit with the default one is left out", () => {
  const repository = withWork();
  mustGit(repository, "switch", "--orphan", "pages");
  commitFile(repository, "package.json", "{}\n");
  mustGit(repository, "switch", `work/${WORK}`);
  assert.deepEqual(run(repository, readsLockfiles).branches, [NO_BRANCH]);
});

test("origin is asked which branches it has now, and none that it lacks is named or brought back here", () => {
  const { repository, origin } = withOrigin();
  const refs = refsOf(repository);
  mustGit(origin, "switch", "--create", "elsewhere");
  commitFile(origin, "Cargo.lock", "version = 4\n");
  // A branch that the host deleted after it was fetched here.
  mustGit(repository, "fetch", "--quiet", "origin", "elsewhere:refs/remotes/origin/gone");
  const { before, branches } = run(repository, readsLockfiles);
  assert.deepEqual([before, branches], [[], ["branch   elsewhere, on origin: Cargo.lock"]]);
  mustGit(repository, "update-ref", "-d", "refs/remotes/origin/gone");
  mustGit(repository, "update-ref", "-d", "refs/remotes/origin/elsewhere");
  // Its new commit comes here, and no ref for it.
  commitFile(origin, "Cargo.lock", "version = 5\n");
  run(repository, readsLockfiles);
  assert.equal(refsOf(repository), refs);
});

test("many branches with long names stop nothing, and each is named: first the one that changes the work's own lockfile", () => {
  const { repository, origin } = withOrigin();
  mustGit(origin, "switch", "--create", "other");
  commitFile(origin, "Cargo.toml", "[package]\n");
  const other = mustGit(origin, "rev-parse", "HEAD");
  mustGit(origin, "switch", "main");
  mustGit(origin, "switch", "--create", "y");
  commitFile(origin, "poetry.lock", "[metadata]\n");
  mustGit(origin, "switch", "main");
  mustGit(origin, "switch", "--create", "z");
  commitFile(origin, "Cargo.lock", "version = 4\n");
  // Written as git packs them: a name this long is no file's on every system. Together they pass a command's line.
  const names = Array.from({ length: 210 }, (_, index) => `b${index + 100}${"x".repeat(230)}`);
  mustGit(origin, "pack-refs", "--all");
  const packed = join(origin, ".git", "packed-refs");
  const refs = names.map((name) => `${other} refs/heads/${name}`);
  const [head = "", ...held] = readFileSync(packed, "utf8").trim().split("\n");
  const inOrder = [...held, ...refs].toSorted((one, two) => (one.slice(41) < two.slice(41) ? -1 : 1));
  writeFileSync(packed, `${[head, ...inOrder].join("\n")}\n`);
  write(repository, "Cargo.lock", "version = 3\n");
  const { before, branches } = run(repository, readsLockfiles);
  assert.deepEqual(before, []);
  assert.equal(branches[0], "branch   z, on origin: Cargo.lock. This change touches Cargo.lock too");
  assert.equal(branches[1], "branch   y, on origin: poetry.lock");
  assert.equal(branches[2], `branch   b100${"x".repeat(96)}…${"x".repeat(100)}, on origin: Cargo.toml`);
  // The 210, `other`, `y` and `z`.
  assert.equal(branches.length, 213);
});

test("in a shallow clone a branch that parted before what the clone holds is named with why", () => {
  const origin = joinedProject({ provider: "none", verify: ["true"] });
  mustGit(origin, "switch", "--create", "bot");
  commitFile(origin, "package-lock.json", lockfile({ ms: "2.1.3" }));
  mustGit(origin, "switch", "main");
  commitFile(origin, "src.txt", "one\n");
  const repository = temporaryFolder();
  const address = `file://${origin.startsWith("/") ? "" : "/"}${origin.replaceAll("\\", "/")}`;
  mustGit(repository, "clone", "--quiet", "--depth=1", "--no-single-branch", address, ".");
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  const [bot = "", ...others] = branchesOf(repository);
  assert.match(bot, /^branch {3}bot, on origin: git could not say what its merge changes \(this clone is shallow, /);
  assert.deepEqual(others, []);
});

test("a branch that was just merged on the host is held by origin's default branch, though the one here is behind", () => {
  const { repository, origin } = withOrigin();
  mustGit(origin, "switch", "--create", "bot");
  commitFile(origin, "package-lock.json", lockfile({ ms: "2.1.3" }));
  assert.deepEqual(run(repository, readsLockfiles).branches, ["branch   bot, on origin: package-lock.json"]);
  mustGit(origin, "switch", "main");
  mustGit(origin, "merge", "--quiet", "--no-ff", "--message", "Merge bot", "bot");
  const { before, branches } = run(repository, readsLockfiles);
  assert.match(before.join("\n"), /^warning {2}main is 2 commits behind origin\/main, /);
  assert.deepEqual(branches, [NO_BRANCH]);
});

test("where origin does not answer its branches are those of the last fetch, with a warning", () => {
  const { repository, origin } = withOrigin();
  mustGit(origin, "switch", "--create", "elsewhere");
  commitFile(origin, "Cargo.lock", "version = 4\n");
  mustGit(repository, "fetch", "--quiet", "origin");
  mustGit(repository, "remote", "set-url", "origin", join(origin, "gone"));
  const { before, branches } = run(repository, readsLockfiles);
  assert.match(before.join("\n"), /^warning {2}origin did not answer: /);
  assert.deepEqual(branches, ["branch   elsewhere, on origin: Cargo.lock"]);
});

test("in a project that keeps no work, what is committed on the default branch and not on origin's is the change", () => {
  const repository = joinedProject({ modulesOff: ["flow"] });
  commitFile(repository, "package-lock.json", lockfile({ one: "1.0.0" }));
  mustGit(repository, "update-ref", "refs/remotes/origin/main", "main");
  commitFile(repository, "package-lock.json", lockfile({ one: "1.0.0", two: "2.0.0" }));
  const { packages } = run(repository, readsLockfiles);
  assert.match(packages.join("\n"), /^added +two 2\.0\.0 \(npm\), in package-lock\.json$/m);
});

test("where the module that reads the packages is off, the files are named and the diff is to be read", () => {
  const repository = joinedProject({ modulesOff: ["security"] });
  mustGit(repository, "switch", "--quiet", "--create", "aside");
  commitFile(repository, "package-lock.json", lockfile({ one: "1.0.0" }));
  const lines: string[] = [];
  dependencies(repository, (line) => lines.push(line));
  assert.match(
    lines.join("\n"),
    /^unread {3}the module that reads the packages is off in this project\. Read the diff/m,
  );
});

test("a name that no branch can have, which origin lists, goes back to git in no command", () => {
  const commit = "a".repeat(40);
  const listed = ["main", "evil:refs/heads/planted", "two words", "all*", "work/0001-a"].map(
    (name) => `${commit}\trefs/heads/${name}`,
  );
  assert.deepEqual(
    originTips(listed.join("\n")).map(({ name }) => name),
    ["main", "work/0001-a"],
  );
});
