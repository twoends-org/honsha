import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, mustGit } from "./git.ts";
import { projectAt, stateFolder } from "./project.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

isolateGit();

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
