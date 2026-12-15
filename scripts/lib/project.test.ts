import assert from "node:assert/strict";
import { utimesSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { awaitWord, personWrote, readyAt, stateFolder, verifiedOn, workBase } from "./project.ts";
import { commitFile, isolateGit, mustGit, temporaryRepository } from "./testing.ts";

isolateGit();

/** Where the last fetch left origin's `main`: set by hand, so that no remote is needed. */
const ORIGIN = "refs/remotes/origin/main";

const commitOf = (repository: string, ref: string): string => mustGit(repository, "rev-parse", ref);

/** A repository whose `main` holds one commit, and a work's branch from it with one commit of its own. */
function withWork(): { repository: string; start: string } {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const start = commitOf(repository, "HEAD");
  mustGit(repository, "switch", "--quiet", "--create", "work/0001-a");
  commitFile(repository, "b.txt", "b\n");
  return { repository, start };
}

/** Makes a commit that adds a file on top of `from`, out of the work's way, and points `ref` at it. Gives the commit. */
function commitAside(repository: string, ref: string, from: string, file: string): string {
  mustGit(repository, "switch", "--quiet", "--detach", from);
  commitFile(repository, file, `${file}\n`);
  const commit = commitOf(repository, "HEAD");
  mustGit(repository, "update-ref", ref, commit);
  mustGit(repository, "switch", "--quiet", "work/0001-a");
  return commit;
}

const bringIn = (repository: string, commit: string): void => {
  mustGit(repository, "merge", "--quiet", "--no-edit", commit);
};

test("the base is taken on the local default branch where origin's is missing, is the same commit, or is behind", () => {
  const missing = withWork();
  assert.deepEqual(workBase(missing.repository, "main"), { commit: missing.start, branch: "main", line: null });

  const same = withWork();
  mustGit(same.repository, "update-ref", ORIGIN, "refs/heads/main");
  assert.deepEqual(workBase(same.repository, "main"), { commit: same.start, branch: "main", line: null });

  // The local branch went on since the last fetch, as it does when the person merges here.
  const behind = withWork();
  mustGit(behind.repository, "update-ref", ORIGIN, behind.start);
  const ahead = commitAside(behind.repository, "refs/heads/main", "main", "c.txt");
  bringIn(behind.repository, ahead);
  assert.deepEqual(workBase(behind.repository, "main"), { commit: ahead, branch: "main", line: null });
});

test("the base is taken on origin's branch where that holds the local one and is ahead, and a line says so", () => {
  const { repository } = withWork();
  const first = commitAside(repository, ORIGIN, "main", "c.txt");
  bringIn(repository, first);
  assert.deepEqual(workBase(repository, "main"), {
    commit: first,
    branch: "origin/main",
    line: "warning  main is 1 commit behind origin/main, as the last fetch left it: the change is read from origin/main",
  });

  const second = commitAside(repository, ORIGIN, ORIGIN, "d.txt");
  bringIn(repository, second);
  assert.deepEqual(workBase(repository, "main"), {
    commit: second,
    branch: "origin/main",
    line: "warning  main is 2 commits behind origin/main, as the last fetch left it: the change is read from origin/main",
  });
});

test("where the local branch and origin's have parted, the base is taken on the local one, and the person is told", () => {
  const { repository, start } = withWork();
  const host = commitAside(repository, ORIGIN, "main", "c.txt");
  commitAside(repository, "refs/heads/main", "main", "d.txt");
  bringIn(repository, host);
  assert.deepEqual(workBase(repository, "main"), {
    commit: start,
    branch: "main",
    line:
      "warning  main is 1 commit behind origin/main and cannot simply follow it, as the last fetch left them: the change " +
      "is read from main, and may hold as the work's own what origin/main brought in: tell the person, who brings the two together",
  });
});

test("where the default branch is no branch here, there is no base, whatever origin's holds", () => {
  const { repository } = withWork();
  mustGit(repository, "update-ref", ORIGIN, "refs/heads/main");
  mustGit(repository, "branch", "--quiet", "--delete", "--force", "main");
  assert.deepEqual(workBase(repository, "main"), { commit: null, branch: "main", line: null });
});

test("the person's word keeps the moment that the commit became ready for it, for this commit alone", () => {
  const { repository } = withWork();
  const head = commitOf(repository, "HEAD");
  assert.equal(readyAt(repository, head), null);
  awaitWord(repository, head, ["- verified"]);
  // The check passed long before the person wrote: their word is no later moment of the development.
  const ready = new Date(Date.UTC(2026, 11, 6, 9, 30));
  utimesSync(join(stateFolder(repository), "awaited-commit"), ready, ready);
  assert.equal(readyAt(repository, head), null);
  personWrote(repository);
  assert.equal(readyAt(repository, head), ready.getTime());
  assert.deepEqual(verifiedOn(repository, head), ["- verified"]);
  assert.equal(readyAt(repository, commitOf(repository, "main")), null);
});
