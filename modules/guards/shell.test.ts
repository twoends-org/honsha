import assert from "node:assert/strict";
import { commit } from "../../base/shell-line-testing.ts";
import { shellRefusal } from "./shell-testing.ts";
import { test } from "node:test";

const shell = (line: string, branch = "work/0007-add-login"): string | null =>
  shellRefusal({ line, branch, defaultBranch: "main" });

test("a line that merges into the default branch is refused", () => {
  assert.match(shell("git merge work/0007-add-login", "main") ?? "", /The person merges into main/);
  assert.match(shell("git switch main && git merge --no-ff work/0007-add-login") ?? "", /merges into main/);
  assert.match(shell("git checkout main; git -C . merge work/0007-add-login") ?? "", /merges into main/);
});

test("a push to the default branch, a forced one and one past the guard are refused", () => {
  assert.match(shell("git push origin main") ?? "", /Only the person moves main/);
  assert.match(shell("git push origin work/0007-add-login:main") ?? "", /Only the person moves main/);
  assert.match(shell("git push origin HEAD:refs/heads/main") ?? "", /Only the person moves main/);
  assert.match(shell("git push", "main") ?? "", /Only the person moves main/);
  assert.match(shell("git switch main && git push origin") ?? "", /Only the person moves main/);
  // `HEAD` and `@` name the branch that the folder is on: on the default one, the push is to it.
  for (const current of ["HEAD", "@", "-u origin HEAD", "origin HEAD:main"]) {
    const line = `git push ${current.includes("origin") ? current : `origin ${current}`}`;
    assert.match(shell(line, "main") ?? "", /Only the person moves main/, line);
  }
  assert.match(shell("git switch main && git push origin HEAD") ?? "", /Only the person moves main/);
  assert.equal(shell("git push origin HEAD"), null);
  assert.equal(shell("git push origin HEAD:work/0007-add-login", "main"), null);
  assert.equal(shell("git push origin @:refs/heads/work/0007-add-login", "main"), null);
  for (const forced of ["--force", "-f", "--force-with-lease", "-uf origin x", "origin +work/0007-add-login"])
    assert.match(shell(`git push ${forced}`) ?? "", /never rewrites what the remote holds/, forced);
  assert.match(shell("git push --no-verify origin work/0007-add-login") ?? "", /never skips the pre-push guard/);
  assert.match(shell("git -c core.hooksPath=/dev/null push origin x") ?? "", /never skips the pre-push guard/);
  // Bash runs a path of Windows between quotes alone: without them it takes the backslashes away.
  for (const path of ['"C:\\Git\\cmd\\git.exe"', "'C:\\Git\\cmd\\git.exe'", "C:/Git/cmd/git.exe"])
    assert.match(shell(`${path} push --force`) ?? "", /never rewrites/, path);
});

test("git's own options, and the values that they take, do not hide the subcommand", () => {
  const lines = [
    "git --git-dir .git push --force",
    "git --work-tree . push --force",
    "git --namespace team push --force",
    "git --config-env user.name=NAME push --force",
    "git --super-prefix sub/ push --force",
    "git --attr-source HEAD push --force",
    "git -c user.name=x push --force",
    "git -C app push --force",
    "git --git-dir=.git --no-pager push --force",
  ];
  for (const line of lines) assert.match(shell(line) ?? "", /never rewrites/, line);
  assert.match(shell("git --work-tree . merge work/0007-add-login", "main") ?? "", /merges into main/);
});

test("a commit, a merge or a push that skips the plugin's git hooks is refused, with what to do instead", () => {
  const commits = [
    'git commit --no-verify -m "feat: x"',
    'git commit --no-veri -m "feat: x"',
    'git commit --no-verif -m "feat: x"',
    'git commit -n -m "feat: x"',
    "git commit -nm x",
    "git commit -anm x",
    `${commit("feat: add the form")} --no-verify`,
    `${commit("feat: add the form")} -n`,
    "git commit --mess -- --no-verify",
  ];
  for (const line of commits) assert.match(shell(line) ?? "", /A commit never skips .*: commit without/, line);
  assert.match(shell("git merge --no-verify work/0012-main-menu") ?? "", /A merge never skips .*: merge without/);
  for (const option of ["--no-verify", "--no-veri", "--no-verif"]) {
    const line = `git push ${option} origin work/0007-add-login`;
    assert.match(shell(line) ?? "", /A push never skips the pre-push guard: push without/, line);
  }
});

test("a commit, a merge or a push that moves git to another folder of hooks is refused", () => {
  for (const command of ["commit -m x", "merge work/0012-main-menu", "push origin work/0007-add-login"]) {
    const lines = [
      `git -c core.hooksPath=/dev/null ${command}`,
      `git -c CORE.HOOKSPATH=/dev/null ${command}`,
      `git --config-env=core.hooksPath=HOOKS ${command}`,
      `git --config-env core.hooksPath=HOOKS ${command}`,
      `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git ${command}`,
      `export GIT_CONFIG_PARAMETERS="'core.hookspath'='/dev/null'" && git ${command}`,
      `$env:GIT_CONFIG_COUNT = 1; git ${command}`,
    ];
    for (const line of lines) assert.match(shell(line) ?? "", /never skips/, line);
  }
});

test("a line that sets core.hooksPath with git config is refused, and one that reads or unsets it goes on", () => {
  const sets = [
    "git config core.hooksPath /dev/null",
    "git config --local core.hooksPath .hooks",
    "git config --global core.hookspath ~/hooks",
    "git config set core.hooksPath .hooks",
    'git config core.hooksPath "$(pwd)/hooks"',
    "git config --comment --unset core.hooksPath /dev/null",
    "git config set --comment --get core.hooksPath /dev/null",
    "git config --file .git/config core.hooksPath /dev/null",
    "git config -f --unset core.hooksPath /dev/null",
    "git config --comm --unset core.hooksPath /dev/null",
    "git config --typ --get core.hooksPath /dev/null",
    "git config set --defa --unset-all core.hooksPath /dev/null",
  ];
  for (const line of sets) assert.match(shell(line) ?? "", /`core.hooksPath` is never set from here/, line);
  const fine = [
    "git config core.hooksPath",
    "git config --get core.hooksPath",
    "git config get core.hooksPath",
    "git config --show-origin --get core.hooksPath",
    "git config --file .git/config --get core.hooksPath",
    "git config --unset core.hooksPath",
    "git config unset core.hooksPath",
    "git config --type path --unset-all core.hooksPath",
    "git config --list",
    "git config user.name x",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
});

test("a line that writes the person's word on the branch that they merge into is refused, and one that reads it goes on", () => {
  const sets = [
    "git config honsha.defaultBranch develop",
    "git config --local HONSHA.defaultbranch develop",
    "git config set honsha.defaultBranch develop",
    "git config --add honsha.defaultBranch develop",
    "git -C . config --replace-all honsha.defaultBranch develop",
    'git fetch origin && git config honsha.defaultBranch "$(git branch --show-current)"',
  ];
  for (const line of sets)
    assert.match(shell(line) ?? "", /^`honsha\.defaultBranch` is never set from here: it is the person's word/, line);
  const fine = [
    "git config honsha.defaultBranch",
    "git config --local --get honsha.defaultBranch",
    "git config get honsha.defaultBranch",
    'git commit -m "docs: say who runs git config honsha.defaultBranch develop"',
    "git config init.defaultBranch develop",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
});

test("a commit, a merge and a push that keep the plugin's git hooks go on", () => {
  const fine = [
    'git commit -m "feat: x"',
    'git commit -am "feat: x"',
    "git commit -mnothing",
    "git commit -F message.txt",
    "git commit -F - < message.txt",
    "git commit --amend",
    "git commit --amend --no-edit",
    "git commit --fixup HEAD",
    "git commit --verify -m x",
    "git commit -uno -m x",
    "git commit -m -n",
    "git commit -m --no-verify",
    "git commit --message --no-verify",
    "git commit --mess -n",
    'git commit -m "docs: say that -n and --no-verify are refused"',
    'git commit -m "docs: never set core.hooksPath"',
    "git commit -m x -- -n",
    commit("docs: explain the guard", "", "It refuses --no-verify, -n and -c core.hooksPath=x on a commit."),
    "git push -n origin work/0007-add-login",
    "git merge -n work/0012-main-menu",
    "git merge --no-verify-signatures work/0012-main-menu",
    "git -c core.hooksPath=/dev/null status",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
});

test("what a work needs of git goes on, and no other program is judged", () => {
  const fine = [
    "git status --short",
    "git push --set-upstream origin work/0007-add-login",
    "git push origin work/0012-main-menu",
    "git merge main",
    "git log --oneline main..HEAD | head -5",
    "git diff main -- src/push.ts",
    "git switch main && git pull --ff-only && git switch work/0007-add-login && git merge main",
    "git merge --abort",
    'echo "git push --force"',
    "FORCE=1 pnpm test",
    "gh pr merge 12",
    "honsha host apply",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
  assert.equal(shell("git fetch origin && git log origin/main", "main"), null);
});

test("a command goes on after a command inside it, which stands as one of its words", () => {
  assert.match(shell('git push origin "$(git branch --show-current)"', "main") ?? "", /Only the person moves main/);
  assert.match(shell('git push "$(git remote | head -1)" --force') ?? "", /never rewrites/);
  assert.match(shell("git push `git remote` --force") ?? "", /never rewrites/);
  assert.match(shell('git push "$(git remote)" HEAD:main') ?? "", /Only the person moves main/);
  assert.match(shell('git push "origin$(echo)" work/0007-add-login:main') ?? "", /Only the person moves main/);
  assert.equal(shell('git push "$(git remote)" work/0007-add-login'), null);
  assert.match(shell('git push "$(echo origin)"', "main") ?? "", /Only the person moves main/);
  assert.match(shell('git push --force "$(git remote') ?? "", /never rewrites/);
  // A word whose destination is written out names a branch, whatever gives its source.
  assert.match(shell('git push origin "$(git branch --show-current):main"') ?? "", /Only the person moves main/);
  assert.equal(shell('git push origin "$(git rev-parse HEAD):work/0007-add-login"', "main"), null);
});

test("a word is read as it is written, without what a command inside it gives, which can be anything", () => {
  for (const line of [
    "git push --no-verify$(true) -f$(true) origin main$(true)",
    "git push --no-verify`true` origin x",
  ])
    assert.match(shell(line) ?? "", /never skips the pre-push guard/, line);
  for (const line of [
    "git push -f$(true) origin x",
    "git push origin +$(git branch --show-current)",
    "git$(true) push --force",
  ])
    assert.match(shell(line) ?? "", /never rewrites/, line);
  assert.match(shell("git push origin main$(true)") ?? "", /Only the person moves main/);
  assert.match(shell("git commit -n$(true) -m x") ?? "", /A commit never skips/);
  assert.match(shell("git -c core.hooksPath$(true)=/dev/null commit -m x") ?? "", /A commit never skips/);
  assert.match(shell("git config core.hooksPath`true` /dev/null") ?? "", /is never set from here/);
  assert.match(shell("git switch main$(true) && git merge work/0007-add-login") ?? "", /merges into main/);
});

test("an option that holds more than its name, a command inside it included, carries its value: the next word is read", () => {
  const commits = [
    'git commit -m"$(cat msg)" --no-verify',
    'git commit -m"$(cat msg)" -n',
    'git commit -am"$(cat msg)" --no-verify',
    "git commit -F$(git rev-parse --git-dir)/MSG --no-verify",
    "git commit --message$(printf =x) --no-verify",
  ];
  for (const line of commits) assert.match(shell(line) ?? "", /A commit never skips/, line);
  const config = "git config -f$(git rev-parse --git-dir)/config core.hooksPath /dev/null";
  assert.match(shell(config) ?? "", /is never set from here/);
  assert.match(shell("git --git-dir$(printf =.git) push --force") ?? "", /never rewrites/);
});

test("a word with nothing between its quotes is a word, which an option may take as its value", () => {
  assert.match(shell("git commit -m '' --no-verify") ?? "", /A commit never skips/);
  assert.match(shell('git commit -m "" -n') ?? "", /A commit never skips/);
  assert.match(shell("git -C '' push --force") ?? "", /never rewrites/);
  assert.match(shell('"" git push --force') ?? "", /never rewrites/);
  assert.equal(shell("git commit --allow-empty-message -m ''"), null);
  assert.match(shell("git push -o '' origin", "main") ?? "", /Only the person moves main/);
});

test("a command inside the line that stands alone before a command's name is not taken for the name", () => {
  assert.match(shell("env $(cat .env | xargs) git push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell("env `cat .env` git push --force") ?? "", /never rewrites/);
  assert.match(shell("git $(true) push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell('git -C . "$(true)" push --force') ?? "", /never rewrites/);
});

const onMain = (line: string): string | null => shellRefusal({ line, branch: "main", defaultBranch: "main" });

test("on the default branch a line has left it only by a plain switch, and a push is read without redirections", () => {
  const refused = [
    "git diff --name-only -z | xargs -0 git checkout -- && git merge y",
    "echo x | xargs -n 1 git switch; git merge y",
    "git checkout -- a.txt; git merge y",
    "git checkout; git merge y",
    "git checkout --quiet; git merge y",
    "git checkout x -- a.txt; git merge y",
    "git -C ../other switch x; git merge y",
    "git --git-dir=../other/.git switch x; git merge y",
    "git push origin 2>&1 | tail -3",
    "git push origin > push.log",
    "git push origin >push.log 2> err.log",
    "git push origin >& push.log",
    "git push origin &> push.log",
    "git push origin *> push.log",
    "git push origin >> push.log < in.txt",
    "git push origin main>push.log",
    "git push origin main&>push.log",
    "git push origin>push.log",
    "git checkout . && git merge y",
    "git checkout ./a.txt; git merge y",
    "git checkout docs/; git merge y",
    "git checkout HEAD a.txt; git merge y",
    "git $(cat options) switch x; git merge y",
    "git switch main && git checkout . && git push origin",
    'git push origin v1.2.0 "HEAD:refs/heads/$(git branch --show-current)"',
    'git push origin "refs/heads/$(git branch --show-current)" v1.2.0',
  ];
  for (const line of refused) assert.match(onMain(line) ?? "", /The person merges into main|moves main/, line);
  for (const line of [
    "git switch x && git merge y",
    "git checkout -b work/x && git push -u origin work/x > push.log",
    "git -c a.b=c switch x; git merge y",
    "git switch - && git merge y",
    "git checkout work/x && git merge y",
    "git checkout -b work/x origin/main && git merge y",
    "git push origin v1.2.0>push.log",
    "git push origin v1.2.0 2>&1",
  ])
    assert.equal(onMain(line), null, line);
});

test("a sign of the shell's between quotes, or after a backslash, is a text like any other", () => {
  assert.match(shell('git commit -m ">" --no-verify') ?? "", /never skips/);
  assert.match(shell("git commit -m \\> --no-verify") ?? "", /never skips/);
  assert.match(shell('git commit -m "2">log --no-verify') ?? "", /never skips/);
});
