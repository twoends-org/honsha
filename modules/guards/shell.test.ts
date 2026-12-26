import assert from "node:assert/strict";
import { commit } from "./shell-testing.ts";
import { shellRefusal } from "./shell.ts";
import { test } from "node:test";

/** What the guard says of a shell's line, on a work's branch unless another is given. */
const shell = (line: string, branch = "work/0007-add-login"): string | null =>
  shellRefusal({ line, branch, defaultBranch: "main" });

/** What the guard says of a line whose commands it cannot tell apart. */
const UNREAD_CASE = /cannot tell where a `\$\( \)` that holds `case` or `esac` ends.*Write the `case` outside/;

const powershell = (line: string): string | null =>
  shellRefusal({ line, branch: "work/0007-add-login", defaultBranch: "main", powershell: true });

test("a shell's line that merges on the host, or into the default branch, is refused", () => {
  assert.match(shell("gh pr merge 12 --squash") ?? "", /The person merges: you never do/);
  assert.match(shell("cd app && gh pr merge") ?? "", /The person merges/);
  assert.match(shell("git merge work/0007-add-login", "main") ?? "", /The person merges into main/);
  assert.match(shell("git switch main && git merge --no-ff work/0007-add-login") ?? "", /merges into main/);
  assert.match(shell("git checkout main; git -C . merge work/0007-add-login") ?? "", /merges into main/);
});

test("a merge and an approval that reach the host through gh by another way are refused", () => {
  const merges = [
    // --help takes no word after it, wherever it stands, and a later one takes it back.
    "gh pr --help merge 12 --help=false",
    "gh --help pr merge 12 --help=false",
    "gh pr --repo acme/app merge 12",
    "gh api repos/{owner}/{repo}/pulls/12/merge -X PUT",
    "gh api --method PUT /repos/acme/app/pulls/12/merge -f merge_method=squash",
    "gh api repos/acme/app/merges -f base=main -f head=work/0007-add-login",
    "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"PR_1\"}) { clientMutationId } }'",
  ];
  for (const line of merges) assert.match(shell(line) ?? "", /The person merges: you never do/, line);
  const approvals = [
    "gh pr review 12 --approve",
    "gh pr review -a -b fine",
    "gh api repos/acme/app/pulls/12/reviews -f event=APPROVE",
  ];
  for (const line of approvals) assert.match(shell(line) ?? "", /The person approves a pull request/, line);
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
  assert.match(shell("C:\\Git\\cmd\\git.exe push --force") ?? "", /never rewrites/);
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

test("what a work needs of git and gh goes on", () => {
  const fine = [
    "git status --short",
    "git push --set-upstream origin work/0007-add-login",
    "git push origin work/0012-main-menu",
    "git merge main",
    "git log --oneline main..HEAD | head -5",
    "git diff main -- src/push.ts",
    "git switch main && git pull --ff-only && git switch work/0007-add-login && git merge main",
    "git merge --abort",
    "gh pr create --base main --head work/0007-add-login",
    "gh pr view 12",
    "gh pr view 12 --json mergedAt,reviewDecision",
    "gh pr review 12 --comment -b 'see the note on the second file'",
    "gh api repos/{owner}/{repo}/pulls/12",
    "gh api repos/{owner}/{repo}/pulls/12/comments",
    'echo "git push --force"',
    "FORCE=1 pnpm test",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
  assert.equal(shell("git fetch origin && git log origin/main", "main"), null);
});

test("a command inside another, between `$(` and `)` or backticks, is read as a command", () => {
  assert.match(shell('echo "$(git push --force)"') ?? "", /never rewrites/);
  assert.match(shell("out=`gh pr merge 3`") ?? "", /The person merges/);
  assert.match(shell('git commit -m "say `gh pr merge 3`"') ?? "", /The person merges/);
  assert.match(shell('echo "$(date)" && git push --force') ?? "", /never rewrites/);
  assert.match(shell("diff <(git push --force) out.txt") ?? "", /never rewrites/);
  assert.match(shell('git push origin "$(git branch --show-current)"', "main") ?? "", /Only the person moves main/);
  assert.equal(shell('git log --format="$(echo %H)" main..HEAD'), null);
});

test("a command goes on after a command inside it, which stands as one of its words", () => {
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
  assert.match(shell("gh pr merge$(true) 3") ?? "", /The person merges/);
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
  assert.match(powershell("git commit -m '' --no-verify") ?? "", /A commit never skips/);
  assert.equal(shell("git commit --allow-empty-message -m ''"), null);
  assert.match(shell("git push -o '' origin", "main") ?? "", /Only the person moves main/);
});

test("a command inside the line that stands alone before a command's name is not taken for the name", () => {
  assert.match(shell("env $(cat .env | xargs) git push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell("env `cat .env` git push --force") ?? "", /never rewrites/);
  assert.match(shell("git $(true) push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell('git -C . "$(true)" push --force') ?? "", /never rewrites/);
});

test("in bash, a line that holds case or esac as a word inside `$( )` is refused, whatever else it holds", () => {
  const lines = [
    // Where bash takes the word as a keyword, and where it does not.
    "n=$(case $1 in a) echo 1;; esac)",
    'x=$("case" a in a) echo 1;; esac)',
    "x=$('case' a in a) echo 1;; esac)",
    'x=$(c"as"e a in a) echo 1;; esac)',
    "x=$(\\case a in a) echo 1;; esac)",
    'x="$(echo "esac")"',
    "x=$(env case a in a) echo 1;; esac)",
    "x=$(command case a in a) echo 1;; esac)",
    "x=$(A=1 case a in a) echo 1;; esac)",
    "x=$(time -p case a in a) echo 1;; esac)",
    "x=$(coproc case a in a) echo 1;; esac)",
    "x=$(function f case $1 in a) echo 1;; esac)",
    "x=$(case a in esac)",
    "x=$(case $1 in a) echo 1;; case) echo 2;; esac)",
    "x=$(echo $(case a in a) echo 1;; esac))",
    // What the guard read of a case inside a command until now.
    "echo $(case a in a) git push --force;; esac)",
    "echo $(case a in a) git push --no-verify origin main;; esac)",
    "echo $(case a in a) claude -p ok;; esac)",
    'git push "$(case a in a) echo origin;; esac)" --force',
    "x=$(case a in (a) echo $(echo b);; esac); git push --force",
    "x=$(case a in a) echo ok;; esac) && git push origin work/0007-add-login",
  ];
  for (const line of lines) {
    assert.match(shell(line) ?? "", UNREAD_CASE, line);
  }
});

test("a case outside `$( )` is read as bash reads it", () => {
  for (const line of [
    "case $x in a) git push --force;; esac",
    "(case $x in a) git push --force;; esac)",
    "x=`case $x in a) git push --force;; esac`",
  ])
    assert.match(shell(line) ?? "", /never rewrites/, line);
  assert.equal(shell("case $x in a) git status;; esac"), null);
});

test("a command that comes after a word of the shell's own, or after `&`, is read as a command", () => {
  const refused = [
    "if true; then git push --force; fi",
    "for each in 1 2; do git push --force; done",
    "sleep 1 & git push --force",
    '& "C:\\Git\\cmd\\git.exe" push --force',
    "env GIT_TRACE=1 git push --force",
    "time git push --force",
    "{ git push --force; }",
    "echo origin | xargs git push --force",
  ];
  for (const line of refused) assert.match(shell(line) ?? "", /never rewrites/, line);
  assert.equal(shell("git push origin work/0007-add-login 2>&1"), null);
  assert.match(shell("git push --force 2>&1 | tail -3") ?? "", /never rewrites/);
});

test("a command that sudo, timeout or nice starts is read as a command, after their own options", () => {
  for (const before of [
    "sudo",
    "sudo -E",
    "sudo -u deploy -H",
    "sudo -Eu deploy",
    "sudo -uroot",
    "sudo -u$(whoami)",
    "sudo -S -p ''",
    'sudo --prompt ""',
    "sudo --command-timeout 60 -h server",
    "sudo --user=deploy GIT_TRACE=1",
    "sudo --user deploy --",
    "/usr/bin/sudo",
    "timeout 60",
    "timeout -k 5 60",
    "timeout -k5 60",
    "timeout -sKILL 60",
    "timeout --signal KILL --foreground 60",
    'timeout "$(cat limit)"',
    "nice",
    "nice -n 10",
    "nice -10",
    "sudo timeout 60 nice env A=1",
    "time sudo",
    "BRANCH=fix/timeout",
    "FOR=x/sudo nice",
  ]) {
    assert.match(shell(`${before} git push --force`) ?? "", /never rewrites/, before);
    assert.match(shell(`${before} gh pr merge 3`) ?? "", /The person merges/, before);
    assert.match(shell(`${before} honsha host apply`) ?? "", /the person's alone to run/, before);
    assert.equal(shell(`${before} git status`), null, before);
  }
  for (const line of ["sudo", "timeout 60", "nice -n", "sudo apt install git", "timeout 60 echo git push --force"])
    assert.equal(shell(line), null, line);
});

test("what stands between quotes, or in a here-document, is text and no command", () => {
  const fine = [
    'echo "done; git push --force"',
    "echo 'done | gh pr merge 3'",
    "git commit -m 'docs: mention `gh pr merge` in the readme'",
    'gh pr create --title "x" --body "refuses \\`git push --force\\` and \\`claude -p\\`"',
    'git commit -m "docs: it\'s done; git push --force is refused"',
    commit("docs: explain the guard", "", "The hook refuses `git push --force` and `gh pr merge`.", "git push --force"),
    commit("docs: don't push", "", "git push --force is the person's"),
    "cat > notes.md <<EOF\ngh pr merge 3\nEOF",
    "cat > notes.md <<-'END'\n\tgit push --force\n\tEND\ngit status",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
  assert.match(shell(`${commit("docs: explain")} && git push --force`) ?? "", /never rewrites/);
  assert.match(shell("cat > notes.md <<EOF\ntext\nEOF\ngit push --force") ?? "", /never rewrites/);
});

test("a comment, a sign that a backslash takes as it is and a text that never ends hide no command", () => {
  const refused = [
    "# don't do this\ngit push --force",
    "ls # don't\ngit push --force",
    '# say "hi\ngit push --force',
    "git commit -m 'don'\\''t stop' && git push --force",
    "echo it\\'s && git push --force",
    'echo "C:\\\\dir\\\\"; git push --force',
    'echo "it\'s" && git push --force',
    'echo "$(echo "a b")"; git push --force',
    "git push \\\n  --force origin x",
    "tr a b <<< hello\ngit push --force",
    'grep x <<< "text"\ngit push --force',
    "x=$((1<<4))\ngit push --force",
    "cat <<EOF\nit's `x` $(y\nEOF\ngit push --force",
    "git commit -m \"$(cat <<'EOF'\nmsg\nEOF)\" && git push --force",
    "if git push --force; then echo ok; fi",
    "while ! git push --force; do sleep 1; done",
  ];
  for (const line of refused) assert.match(shell(line) ?? "", /never rewrites/, line);
  const fine = [
    "echo x # see (git push --force)",
    "# run `git push --force` never\nls",
    "find . -name x -exec echo git push --force \\; -print",
    "echo a#b; echo ${#x} ${x#a}",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
});

test("a text of PowerShell's between `@'` and `'@`, and a line that its backtick goes on with, hide no command", () => {
  const refused = [
    "git commit -m @'\nfix: don't crash\n'@; git push --force",
    "$m = @'\ndon't\n'@\ngit commit -m $m\ngit push --force",
    '$m = @"\na 5" nail\n"@\ngit commit -m $m; git push --force',
    "git push `\r\n  --force origin x",
    "# don't\ngit push --force",
  ];
  for (const line of refused) assert.match(powershell(line) ?? "", /never rewrites/, line);
  assert.equal(powershell('$text = "@"; Write-Host "git push --force"'), null);
});

test("a line of PowerShell is read with its own quotes, where the backtick takes the next sign as it is", () => {
  assert.match(powershell('Write-Host "one`ntwo"; git push --force') ?? "", /never rewrites/);
  assert.match(powershell('Write-Host "C:\\temp\\"; git push --force') ?? "", /never rewrites/);
  assert.match(powershell("git push `\n  --force origin") ?? "", /never rewrites/);
  assert.match(powershell('$out = "$(gh pr merge 3)"') ?? "", /The person merges/);
  assert.equal(powershell('git commit -m "say `"gh pr merge`"; git push --force is refused"'), null);
  assert.equal(powershell("git commit -m 'it''s said; git push --force'"), null);
});

test("a command of PowerShell whose output goes to a variable is read as any other", () => {
  const merges = [
    "$out = gh pr merge 3",
    "$out=gh pr merge 3",
    "$out= gh pr merge 3",
    "$out =gh pr merge 3",
    "$out += gh pr merge 3",
    "$a = $b = gh pr merge 3",
    "$a, $b = gh pr merge 3",
    "[string]$out = gh pr merge 3",
    "[string] $out = gh pr merge 3",
    '$out["a=b"] = gh pr merge 3',
    "${out} = gh pr merge 3",
    "$out = & gh pr merge 3",
    "[string[]]$out=gh pr merge 3",
    "$list[$i + 1] = gh pr merge 3",
    "$list[(Get-Next)] = gh pr merge 3",
    "$found.Get(1).out = gh pr merge 3",
    "if ($?) { $out = gh pr merge 3 }",
    "git push; if (-not $out) {$out=gh pr merge 3}",
    "foreach ($n in 3, 4) { $r = gh pr merge $n }",
    "$out = if ($?) { gh pr merge 3 }",
    "@{ merged = gh pr merge 3 }",
    "[pscustomobject]@{ a = 1; merged = gh pr merge 3 }",
  ];
  for (const line of merges) assert.match(powershell(line) ?? "", /The person merges/, line);
  for (const line of ["$log = git push --force", "if ($?) { $log = git push --force }"])
    assert.match(powershell(line) ?? "", /never rewrites/, line);
  // Only the `=` of a variable begins a command: after another, the options are still those of the same command.
  assert.match(powershell("$log = git push --push-option=x --force") ?? "", /never rewrites/);
  assert.match(powershell("@{ log = git push --push-option=x --force }") ?? "", /never rewrites/);
  for (const line of [
    "$env:GH_TOKEN = gh auth token --user someone; gh pr list",
    "if (-not $env:GH_TOKEN) { $env:GH_TOKEN = gh auth token --user someone }; gh pr list",
    "$token = gh auth status -t",
  ])
    assert.match(powershell(line) ?? "", /The person chooses the account/, line);
  for (const line of [
    "$text = 'gh pr merge 3'",
    '$text = "$name gh pr merge"',
    "$out = gh pr list --label merge",
    "$env:GH_TOKEN = gh auth token",
    "$count = 3",
    "$out =",
    "Write-Host $a = gh pr merge 3",
    "if ($?) { $out = gh pr list }",
    "@{ text = 'gh pr merge 3' }",
  ])
    assert.equal(powershell(line), null, line);
});

test("a command inside a block of PowerShell is read, and the one around it goes on after the block", () => {
  const merges = [
    "try { gh pr merge 3 } catch { }",
    "try { gh pr view 3 } catch { gh pr merge 3 }",
    "if ($?) {gh pr merge 3}",
    "if ($a) { gh pr view 3 } else { gh pr merge 3 }",
    "3, 4 | ForEach-Object { gh pr merge $_ }",
    "& { param($n) gh pr merge $n } 3",
    "function Merge { gh pr merge 3 }",
    "if ($?) { return gh pr merge 3 }",
    "if ($?) { if ($a) { gh pr merge 3 } }",
    "if ($a) { gh pr view 3 } gh pr merge 3",
  ];
  for (const line of merges) assert.match(powershell(line) ?? "", /The person merges/, line);
  assert.match(powershell("git push origin HEAD@{1}:x --force") ?? "", /never rewrites/);
  for (const line of [
    "if ($?) { gh pr list }",
    "if ($?) { git config core.hooksPath }",
    "Write-Host '{ gh pr merge 3 }'",
    "git stash drop stash@{0}",
  ])
    assert.equal(powershell(line), null, line);
});

test("a line of PowerShell is read with its typographic quotes, which PowerShell takes as quotes", () => {
  const refused = [
    "Write-Host “it's”; git push --force",
    "Write-Host „it's“; git push --force",
    "git commit -m @'\nfix: x\n’@; git push --force",
    "$m = @“\nfix: don't\n”@\ngit commit -m $m; git push --force",
  ];
  for (const line of refused) assert.match(powershell(line) ?? "", /never rewrites/, line);
  // A typographic single quote opens a text as the plain one does, and closes one that the plain one opened.
  for (const text of ["'x’", "‘x'", "‚x‛"]) {
    const pushed = `Write-Host ${text}; git push --force`;
    assert.match(powershell(pushed) ?? "", /never rewrites/, pushed);
  }
  assert.equal(powershell("Write-Host ‘git push --force’"), null);
  // In bash a typographic quote is no quote: the plain one opens a text that runs nothing.
  assert.equal(shell("echo “it's”; git push --force'"), null);
});

test("in PowerShell, where case is no word of the shell's, the `)` ends the command inside the line", () => {
  assert.match(powershell('Write-Host "$(case)x"; git push --force') ?? "", /never rewrites/);
  assert.equal(powershell('Write-Host "$(case)"'), null);
});

test("a command of the plugin that is the person's alone is refused, by each launcher and by the line that they are given", () => {
  const theirs = /^`honsha host apply` is the person's alone to run: you never do/;
  for (const line of [
    "honsha host apply",
    "cd app && honsha host apply",
    "/opt/honsha/bin/honsha host apply",
    "honsha.cmd host apply",
    'node "C:/x/honsha/base/start.mjs" cli host apply',
    "node --no-warnings base/start.mjs cli host apply",
  ])
    assert.match(shell(line) ?? "", theirs, line);
  assert.match(powershell('& "C:\\x\\bin\\honsha.ps1" host apply') ?? "", theirs);
  for (const line of [
    "honsha host",
    "honsha doctor",
    "honsha lesson find host apply",
    "node base/start.mjs cli host",
    "node dev/start.mjs host apply",
    "echo 'honsha host apply'",
  ])
    assert.equal(shell(line), null, line);
});
