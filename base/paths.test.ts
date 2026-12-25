import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { findProjectRoot, holdsProfile, installed, onAnotherHost } from "./paths.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

/** A project whose first commit holds no profile, on the branch `side`, and whose second, on main, holds one. */
function projectWithOlderBranch(): string {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "side");
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
}

test("the copy of the plugin that Claude Code installed is told by its folder: the commit, the plugin and the marketplace", () => {
  const cache = join("home", ".claude", "plugins", "cache");
  assert.deepEqual(installed(join(cache, "a-marketplace", "a-plugin", "0a1b2c3d4e5f")), {
    commit: "0a1b2c3d4e5f",
    name: "a-plugin@a-marketplace",
  });
  // A clone, as in development, is named by no commit: its git says which one runs, and the doctor asks it.
  assert.equal(installed(join("home", "projects", "a-plugin")), null);
  assert.equal(installed(join(cache, "a-marketplace", "a-plugin", "1.2.0")), null);
});

/** Whether a path is on another host, for a session on Windows in this folder. */
const fromWindows = (path: string, folder = "C:\\work"): boolean => onAnotherHost(path, folder, "win32");

test("a path on another host is told on Windows, but for a share that holds the session's folder and a drive in the long form", () => {
  for (const path of [
    "\\\\host\\share\\a",
    "//host/share/a",
    "\\\\?\\UNC\\host\\share\\a",
    "\\\\.\\UNC\\host\\share\\a",
    "//?/unc/host/share/a",
  ])
    assert.equal(fromWindows(path), true, path);
  for (const path of ["a", "..\\a", "/a", "D:\\a", "\\\\?\\C:\\a", "\\\\.\\c:\\a"])
    assert.equal(fromWindows(path), false, path);
  assert.equal(fromWindows("a.txt", "\\\\host\\share\\work"), false);
  assert.equal(fromWindows("//HOST/share/other", "\\\\host\\share\\work"), false);
  assert.equal(fromWindows("//host/other/a", "\\\\host\\share\\work"), true);
  // A share in its long form is the same one, and another host's in that form is not.
  const long = "\\\\?\\UNC\\host\\share\\work";
  assert.equal(fromWindows(`${long}\\a`, "\\\\host\\share\\work"), false);
  assert.equal(fromWindows("\\\\host\\share\\a", long), false);
  assert.equal(fromWindows("\\\\?\\UNC\\other\\share\\a", long), true);
  assert.equal(fromWindows("\\\\?\\UNC\\host", "C:\\work"), true);
  assert.equal(onAnotherHost("//host/share/a", "/work", "linux"), false);
});

test("a folder of a project, and one that does not exist yet in it, find the project's top", () => {
  const repository = projectWithOlderBranch();
  mkdirSync(join(repository, "src", "lib"), { recursive: true });
  assert.equal(findProjectRoot(join(repository, "src", "lib")), repository);
  assert.equal(findProjectRoot(join(repository, "src", "new", "deeper")), repository);
  assert.equal(findProjectRoot(repository), repository);
});

test("a folder in git's own folder is the project's, so that the edit guard can refuse it", () => {
  const repository = projectWithOlderBranch();
  assert.equal(findProjectRoot(join(repository, ".git", "hooks")), repository);
  assert.equal(findProjectRoot(join(repository, ".git")), repository);
});

test("a worktree inside a project's folder, on a branch that holds no profile, is no project", () => {
  const repository = projectWithOlderBranch();
  mustGit(repository, "worktree", "add", ".side", "side");
  mkdirSync(join(repository, ".side", "side"));
  assert.equal(findProjectRoot(join(repository, ".side", "side")), null);
  assert.equal(findProjectRoot(join(repository, ".side", "not-yet")), null);
  assert.equal(findProjectRoot(join(repository, ".side")), null);
});

test("a worktree inside a project's folder that holds a profile of its own is its own project", () => {
  const repository = projectWithOlderBranch();
  const worktree = join(repository, ".claude", "worktrees", "a-work");
  mustGit(repository, "worktree", "add", "-b", "work/0001-a-work", worktree);
  assert.equal(findProjectRoot(join(worktree, "src")), worktree);
});

test("a repository nested in a project's folder, which holds no profile, is no project", () => {
  const repository = projectWithOlderBranch();
  const nested = join(repository, "vendor", "other");
  mkdirSync(nested, { recursive: true });
  mustGit(nested, "init", "--initial-branch", "main");
  assert.equal(findProjectRoot(join(nested, "src")), null);
  assert.equal(findProjectRoot(join(repository, "vendor")), repository);
});

test("a folder in no repository finds the nearest profile at or above it, as before", () => {
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  mkdirSync(join(folder, "a", "b"), { recursive: true });
  assert.equal(findProjectRoot(join(folder, "a", "b")), folder);
  assert.equal(findProjectRoot(temporaryFolder()), null);
});

test("a profile that is a link is no profile: its folder has not joined, and the search goes on above it", () => {
  const folder = temporaryFolder();
  const outside = temporaryFolder();
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(outside, join(folder, "honsha.json"), "junction");
  assert.equal(holdsProfile(folder), false);
  assert.equal(findProjectRoot(folder), null);
  // A folder of that name is none either, and a folder that is not there holds none.
  mkdirSync(join(outside, "honsha.json"));
  assert.equal(holdsProfile(outside), false);
  assert.equal(holdsProfile(join(outside, "gone")), false);

  const project = temporaryFolder();
  writeFileSync(join(project, "honsha.json"), "{}\n");
  mkdirSync(join(project, "a", "b"), { recursive: true });
  symlinkSync(outside, join(project, "a", "honsha.json"), "junction");
  assert.equal(holdsProfile(project), true);
  assert.equal(findProjectRoot(join(project, "a", "b")), project);
});

test("a profile that is a link to a file, a profile of another folder or none, is no profile", (t) => {
  const repository = temporaryRepository();
  const other = temporaryFolder();
  writeFileSync(join(other, "honsha.json"), "{}\n");
  const broken = temporaryFolder();
  try {
    symlinkSync(join(other, "honsha.json"), join(repository, "honsha.json"), "file");
    symlinkSync(join(broken, "nowhere.json"), join(broken, "honsha.json"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(holdsProfile(repository), false);
  assert.equal(findProjectRoot(repository), null);
  assert.equal(findProjectRoot(join(repository, "src")), null);
  assert.equal(holdsProfile(broken), false);
  assert.equal(findProjectRoot(broken), null);
});
