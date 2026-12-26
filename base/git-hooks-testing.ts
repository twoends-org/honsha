// What the tests of git's hooks share: repositories with the plugin's hooks, or with ones of their own.

import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ensureHook, type FoundHook, hookTemplate } from "./git-hooks.ts";
import { mustGit } from "./git.ts";
import { commitFile, temporaryOrigin, temporaryRepository } from "./testing.ts";

/** A repository that has joined: the hooks act only where there is a profile. */
export function joinedRepository(): string {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), "{}\n");
  return repository;
}

/** A repository with the guard, one commit on `main`, and a remote that holds it. */
export function guardedClone(): string {
  const remote = temporaryOrigin();
  const clone = joinedRepository();
  mustGit(clone, "remote", "add", "origin", remote);
  assert.equal(ensureHook(clone, "pre-push"), "placed");
  commitFile(clone, "first.txt", "one\n");
  return clone;
}

/** The drafts that the plugin writes beside a hook before it renames one: none is left where it gave up. */
export const drafts = (hooks: string): string[] => readdirSync(hooks).filter((name) => name.endsWith(".honsha"));

/** An old copy of the plugin's hook: its line, and not its text of today. */
export function oldCopy(repository: string, name: "pre-push" | "commit-msg"): string {
  const file = join(repository, ".git", "hooks", name);
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, `${readFileSync(hookTemplate(name), "utf8")}# an older text\n`, { mode: 0o755 });
  return file;
}

/** A hook of the repository's own, which adds to `ran.txt` what git gave it and ends as it is told. */
export function ownHook(repository: string, name: string, ending = "exit 0"): string {
  const file = join(repository, ".git", "hooks", name);
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, `#!/bin/sh\n# the repository's own\n{ echo "given: $*"; cat; } >> ran.txt\n${ending}\n`, {
    mode: 0o755,
  });
  return file;
}

/** What the hooks of `ownHook` were given so far. */
export const ran = (repository: string): string =>
  existsSync(join(repository, "ran.txt")) ? readFileSync(join(repository, "ran.txt"), "utf8") : "";

/** A repository where git looks for the hooks in the folder that `value` names. */
export function elsewhere(value = ".githooks"): string {
  const repository = temporaryRepository();
  mustGit(repository, "config", "core.hooksPath", value);
  return repository;
}

/** Every file under a folder, with its text and mode: what the plugin must leave as it was. */
function filesOf(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    const what = lstatSync(path);
    return `${path} ${what.mode} ${what.isFile() ? readFileSync(path, "latin1") : ""}`;
  });
}

/** The state of the commit check, found and then with the person's choice given, which changes nothing there. */
export function foundElsewhere(repository: string): FoundHook {
  const folder = join(repository, ".githooks");
  const before = filesOf(folder);
  const found = ensureHook(repository, "commit-msg");
  assert.equal(ensureHook(repository, "commit-msg", "replace"), found);
  assert.equal(ensureHook(repository, "commit-msg", "integrate"), found);
  assert.deepEqual(filesOf(folder), before);
  assert.ok(!existsSync(join(repository, ".git", "hooks", "commit-msg")));
  return found;
}

export const TEMPLATE = readFileSync(hookTemplate("commit-msg"), "utf8");
