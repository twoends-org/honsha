import assert from "node:assert/strict";
import { renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { currentWork } from "../modules/flow/current.ts";
import { baseOf } from "./change.ts";
import { git, mustGit } from "./git.ts";
import { projectAt, stateFolder } from "./project.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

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
  assert.deepEqual(baseOf(missing.repository, "main"), { commit: missing.start, branch: "main", line: null });

  const same = withWork();
  mustGit(same.repository, "update-ref", ORIGIN, "refs/heads/main");
  assert.deepEqual(baseOf(same.repository, "main"), { commit: same.start, branch: "main", line: null });

  // The local branch went on since the last fetch, as it does when the person merges here.
  const behind = withWork();
  mustGit(behind.repository, "update-ref", ORIGIN, behind.start);
  const ahead = commitAside(behind.repository, "refs/heads/main", "main", "c.txt");
  bringIn(behind.repository, ahead);
  assert.deepEqual(baseOf(behind.repository, "main"), { commit: ahead, branch: "main", line: null });
});

test("the base is taken on origin's branch where that holds the local one and is ahead, and a line says so", () => {
  const { repository } = withWork();
  const first = commitAside(repository, ORIGIN, "main", "c.txt");
  bringIn(repository, first);
  assert.deepEqual(baseOf(repository, "main"), {
    commit: first,
    branch: "origin/main",
    line: "warning  main is 1 commit behind origin/main, as the last fetch left it: the change is read from origin/main",
  });

  const second = commitAside(repository, ORIGIN, ORIGIN, "d.txt");
  bringIn(repository, second);
  assert.deepEqual(baseOf(repository, "main"), {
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
  assert.deepEqual(baseOf(repository, "main"), {
    commit: start,
    branch: "main",
    line:
      "warning  main is 1 commit behind origin/main and cannot simply follow it, as the last fetch left them: the change " +
      "is read from main, and may hold as its own what origin/main brought in: tell the person, who brings the two together",
  });
});

test("where the default branch is no branch here, there is no base, whatever origin's holds", () => {
  const { repository } = withWork();
  mustGit(repository, "update-ref", ORIGIN, "refs/heads/main");
  mustGit(repository, "branch", "--quiet", "--delete", "--force", "main");
  assert.deepEqual(baseOf(repository, "main"), { commit: null, branch: "main", line: null });
});

/** The folder of the state that git gives for a root, asked anew. */
const ofGit = (root: string): string => resolve(root, mustGit(root, "rev-parse", "--git-path", "honsha"));

test("the folder of the state is asked of git once for a root, and again once the root's .git is another", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  let asked = 0;
  const ask: typeof git = (folder, ...args) => {
    asked += 1;
    return git(folder, ...args);
  };

  assert.equal(stateFolder(repository, ask), join(repository, ".git", "honsha"));
  assert.equal(stateFolder(repository, ask), join(repository, ".git", "honsha"));
  assert.equal(asked, 1);

  const first = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", first);
  const before = stateFolder(first, ask);
  assert.equal(before, ofGit(first));
  assert.notEqual(before, stateFolder(repository, ask));
  assert.equal(stateFolder(first, ask), before);
  assert.equal(asked, 2);

  // Git gives a worktree that is added under the last name of one removed that one's folder, and the first, added
  // again at its own path, another: the first must not read the second's state.
  mustGit(repository, "worktree", "remove", "--force", first);
  const second = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", second);
  assert.equal(ofGit(second), before);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", first);
  const after = stateFolder(first, ask);
  assert.equal(asked, 3);
  assert.equal(after, ofGit(first));
  assert.notEqual(after, before);

  mustGit(repository, "worktree", "remove", "--force", first);
  assert.throws(() => stateFolder(first, ask), /git could not be started in/);
  assert.equal(asked, 4);
});

test("the work of a branch is read from its file, which is missing where it is not there and refused behind a link", () => {
  const { repository } = withWork();
  assert.throws(
    () => currentWork(repository),
    /^Error: docs\/work\/0001-a\.md is missing, and it is the file of this branch's work$/,
  );
  commitFile(repository, "docs/work/0001-a.md", "# 0001 A\n");
  assert.deepEqual(currentWork(repository), {
    name: "0001-a",
    branch: "work/0001-a",
    path: "docs/work/0001-a.md",
    text: "# 0001 A\n",
  });
  // The works' folder, moved out of the project and linked back: a junction, or elsewhere a link to a folder.
  const outside = join(temporaryFolder(), "work");
  renameSync(join(repository, "docs", "work"), outside);
  symlinkSync(outside, join(repository, "docs", "work"), "junction");
  assert.throws(
    () => currentWork(repository),
    /^Error: docs\/work\/0001-a\.md is a symbolic link, or lies behind one, and it is the file of this branch's work, which is read through none, since a link that a repository holds may lead out of it: stop and tell the person$/,
  );
});

test("a profile in a folder inside its repository is refused, in a worktree too, and one that no repository holds is not", () => {
  const repository = temporaryRepository();
  commitFile(repository, "app/honsha.json", "{}\n");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", ".side");
  for (const top of [repository, join(repository, ".side")])
    assert.throws(
      () => projectAt(join(top, "app")),
      ({ message }: Error) =>
        message.startsWith(`honsha.json is in ${join(top, "app")}, a folder inside the repository ${top}: `),
    );
  commitFile(repository, "honsha.json", "{}\n");
  assert.equal(projectAt(repository).root, repository);
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  assert.equal(projectAt(folder).root, folder);
});

const NO_PROFILE =
  /^Error: no honsha\.json at or above .+, up to the top of the repository or worktree that holds it: this repository has not joined the Honsha workflow, and the plugin does nothing in it\. Joining is the person's to ask for, with `\/honsha:join`: run no `honsha init` on your own$/;

test("where no profile is found, it says where it looked, up to the top of the repository or worktree", () => {
  assert.throws(() => projectAt(temporaryFolder()), NO_PROFILE);
  // A worktree of a branch without a profile, in a project's folder, is not that project.
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "side");
  commitFile(repository, "honsha.json", "{}\n");
  mustGit(repository, "worktree", "add", ".side", "side");
  assert.throws(() => projectAt(join(repository, ".side")), NO_PROFILE);
});
