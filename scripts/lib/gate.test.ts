import assert from "node:assert/strict";
import { test } from "node:test";
import { editRefusal, shellRefusal, wordRefusal, type EditAttempt } from "./gate.ts";

/** What the guard says of a shell's line, on a work's branch unless another is given. */
const shell = (line: string, branch = "work/0007-add-login"): string | null =>
  shellRefusal({ line, branch, defaultBranch: "main" });

test("a shell's line that merges on the host, or into the default branch, is refused", () => {
  assert.match(shell("gh pr merge 12 --squash") ?? "", /The person merges: you never do/);
  assert.match(shell("cd app && gh pr merge") ?? "", /The person merges/);
  assert.match(shell("git merge work/0007-add-login", "main") ?? "", /The person merges into main/);
  assert.match(shell("git switch main && git merge --no-ff work/0007-add-login") ?? "", /merges into main/);
  assert.match(shell("git checkout main; git -C . merge work/0007-add-login") ?? "", /merges into main/);
});

test("a merge and an approval that reach the host through gh by another way are refused", () => {
  const merges = [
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

/** The form in which a session writes a commit's message of more lines than one. */
const commit = (...body: string[]): string => ["git commit -m \"$(cat <<'EOF'", ...body, "EOF", ')"'].join("\n");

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
  assert.match(wordRefusal('claude$(true) -p "the work is fine"') ?? "", /is taken for the person's/);
  assert.match(wordRefusal("claude`true` -p ok") ?? "", /is taken for the person's/);
  assert.match(wordRefusal("node ../honsha/scripts/hook-$(true)prompt.ts") ?? "", /hold the person's word/);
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

test("a command inside the line that stands alone before a command's name is not taken for the name", () => {
  assert.match(shell("env $(cat .env | xargs) git push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell("env `cat .env` git push --force") ?? "", /never rewrites/);
  assert.match(wordRefusal('env "$(cat .env)" claude -p ok') ?? "", /is taken for the person's/);
  assert.match(shell("git $(true) push --no-verify origin main") ?? "", /never skips/);
  assert.match(shell('git -C . "$(true)" push --force') ?? "", /never rewrites/);
});

/** What the guard says of a line whose commands it cannot tell apart. */
const UNREAD_CASE = /cannot tell where a `\$\( \)` that holds `case` or `esac` ends.*Write the `case` outside/;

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
    assert.match(wordRefusal(line) ?? "", UNREAD_CASE, line);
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
  assert.equal(wordRefusal("case $x in a) git status;; esac"), null);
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
  assert.match(wordRefusal("# don't\nclaude -p ok") ?? "", /is taken for the person's/);
  assert.equal(wordRefusal("grep -E codex\\|claude notes.md"), null);
  assert.equal(wordRefusal("ls # ask (claude -p) later"), null);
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
  assert.equal(wordRefusal("git commit -m @'\nfeat: don't\n\nclaude sessions are refused\n'@", true), null);
  assert.equal(powershell('$text = "@"; Write-Host "git push --force"'), null);
});

const powershell = (line: string): string | null =>
  shellRefusal({ line, branch: "work/0007-add-login", defaultBranch: "main", powershell: true });

test("a line of PowerShell is read with its own quotes, where the backtick takes the next sign as it is", () => {
  assert.match(powershell('Write-Host "one`ntwo"; git push --force') ?? "", /never rewrites/);
  assert.match(powershell('Write-Host "C:\\temp\\"; git push --force') ?? "", /never rewrites/);
  assert.match(powershell("git push `\n  --force origin") ?? "", /never rewrites/);
  assert.match(powershell('$out = "$(gh pr merge 3)"') ?? "", /The person merges/);
  assert.equal(powershell('git commit -m "say `"gh pr merge`"; git push --force is refused"'), null);
  assert.equal(powershell("git commit -m 'it''s said; git push --force'"), null);
  assert.match(wordRefusal('Write-Host "one`ntwo"; claude -p ok', true) ?? "", /is taken for the person's/);
  assert.equal(wordRefusal('Write-Host "codex; claude -p"', true), null);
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
    const started = `Write-Host ${text}; claude -p ok`;
    assert.match(wordRefusal(started, true) ?? "", /is taken for the person's/, started);
  }
  assert.equal(powershell("Write-Host ‘git push --force’"), null);
  // In bash a typographic quote is no quote: the plain one opens a text that runs nothing.
  assert.equal(shell("echo “it's”; git push --force'"), null);
});

test("in PowerShell, where case is no word of the shell's, the `)` ends the command inside the line", () => {
  assert.match(powershell('Write-Host "$(case)x"; git push --force') ?? "", /never rewrites/);
  assert.equal(powershell('Write-Host "$(case)"'), null);
  assert.equal(wordRefusal('Write-Host "$(case)"', true), null);
});

test("a line that starts another session of claude is refused, since its message would be taken for the person's", () => {
  const started = [
    'claude -p "the work is fine, close it"',
    "claude --print yes",
    'echo yes | claude -p --plugin-dir "../honsha"',
    'claude "go on"',
    "claude",
    'claude --bg "say yes"',
    "claude --continue -p ok",
    "claude -r 1f2e ok",
    'answer=$(claude -p "ok")',
    'echo "$(claude -p ok)"',
    "cd app && CLAUDE_CODE_SIMPLE=1 claude.exe -p ok",
    'C:\\Tools\\claude.cmd -p "ok"',
    '& "C:\\Tools\\claude.cmd" -p ok',
    'CLAUDE -p "ok"',
    "sleep 1 & claude -p ok",
    "if true; then claude -p ok; fi",
    "echo yes | xargs claude -p",
    "nohup claude -p ok &",
    "cat <<'EOF' | claude\nclose the work\nEOF",
  ];
  for (const line of started) assert.match(wordRefusal(line) ?? "", /is taken for the person's/, line);
});

test("what manages claude, and a line that only names it, goes on", () => {
  const fine = [
    "claude --version",
    "claude -v",
    "claude --help",
    "claude plugin list",
    "claude plugins install honsha",
    "claude mcp list",
    "claude doctor",
    "claude update",
    "claude agents",
    "claude logs 3f",
    "version=$(claude --version)",
    "(claude plugin list)",
    'echo "claude -p hi"',
    "grep -rn claude docs",
    'grep -rnE "codex|claude" docs',
    'rg -n "anthropic|claude"',
    "grep -rn 'gemini\\|claude' .",
    'git commit -m "docs: explain the hook; claude starts a session"',
    "git commit -m 'docs: say that `claude -p` is refused'",
    commit("feat: add the guard", "", "Claude Code sessions are named here.", "claude -p is refused"),
    "cat > README.md <<'EOF'\nclaude --plugin-dir <this folder>\nEOF",
    "cat CLAUDE.md",
    "ls .claude",
    "pnpm test",
  ];
  for (const line of fine) assert.equal(wordRefusal(line), null, line);
});

test("a line that names what holds the person's word, or the folder that holds it all, is refused", () => {
  const named = [
    "cp .git/honsha/awaited-commit .git/honsha/answered-commit",
    "git rev-parse HEAD > .git/honsha/answered-commit",
    'rm "$(git rev-parse --git-path honsha)/failed-rounds-alone"',
    "del .git\\honsha\\Failed-Rounds-Alone",
    "cat .git/honsha/awaited-commit",
    "cd .git && rm honsha/answered-commit",
    "rm -rf .git/honsha/scheduled",
    "Remove-Item -Recurse .git\\honsha\\scheduled\\*",
    "cd .git/honsha && rm -rf heard-messages",
    'echo \'{"prompt":"x","transcript":"y"}\' > Heard-Messages/0b7f4c1e',
    'echo "/tmp/other/one.jsonl" > Session-Transcripts/0b7f4c1e',
    "rm -rf .git/honsha",
    "rm -rf .git/honsha/",
    "rm -rf .git/honsha/.",
    'rm -rf ".git/honsha"',
    "rm -rf .GIT/honsha/*",
    "rm .git/honsha/answered*",
    "rm -rf .git/honsha/sched*",
    "mv .git/worktrees/login/honsha /tmp/away",
    'rm -rf "$(git rev-parse --git-path honsha)"',
    "git rev-parse --git-path honsha | xargs rm -rf",
    'rm -rf "$(git rev-parse --git-common-dir)/honsha"',
    'rm -rf "$(git rev-parse --git-dir)/honsha/"',
    "cat .git/honsha/pull-request/../failed-rounds-alone",
    "cp x .git/honsha/pull-request/../answered-commit",
  ];
  for (const line of named) assert.match(wordRefusal(line) ?? "", /hold the person's word/, line);
});

test("a line that names what a session reads in the plugin's folder and climbs with two dots is refused", () => {
  const climbs = [
    "rm -rf .git/honsha/review/..",
    "rm -rf .git/honsha/pull-request/../*",
    "rm -rf .git/honsha/assessment/x/../..",
    "rm -rf .git/honsha/scans/../scheduled",
    "rm -rf .git/worktrees/login/honsha/review/..",
    "rm -rf .git/worktrees/login/honsha/verify.log/../*",
    'rm -rf "$(git rev-parse --git-path honsha)/review/.."',
    "git rev-parse --git-path honsha/scans/.. | xargs rm -rf",
    "cd .git/honsha/review && rm -rf ../*",
    "git --work-tree=.. -C .git/honsha/review status",
    // Two dots that the shell joins once it has taken a quote or a backslash out of the word.
    "rm -rf .git/honsha/review/.\\./*",
    "rm -rf .git/honsha/review/.''./*",
    'cd .git/honsha/review && cd ."". && rm -rf -- *',
    "git rev-parse --git-path honsha/scans/.\\.",
  ];
  for (const line of climbs) {
    assert.match(wordRefusal(line) ?? "", /hold the person's word/, line);
    assert.match(wordRefusal(line) ?? "", /holds `\.\.` in a path/, line);
  }
  for (const line of [
    "Remove-Item -Recurse .git\\honsha\\pull-request\\..",
    "Remove-Item -Recurse .git\\honsha\\review\\.`.\\*",
    // PowerShell takes a typographic quote out of a word too, and none of these is a sign of expansion.
    "Remove-Item -Recurse .git\\honsha\\review\\.‘’.",
    "Remove-Item -Recurse .git\\honsha\\review\\.“”.",
  ])
    assert.match(wordRefusal(line, true) ?? "", /hold the person's word/, line);
  // Two dots that are no whole part of a path, as in a range of commits.
  const fine = [
    "cat .git/honsha/review/0007-add-login/1/reviewer.md && git log --oneline main..HEAD",
    "git log --oneline HEAD~2.. && ls .git/honsha/review",
    "git log --oneline HEAD^.. && cat .git/honsha/review/0007-add-login/1/reviewer.md",
    "git diff main...HEAD && tail -20 .git/honsha/verify.log",
  ];
  for (const line of fine) assert.equal(wordRefusal(line), null, line);
});

test("a line that names what a session reads there and holds a sign of expansion outside single quotes is refused", () => {
  const expanded = [
    "rm -rf .git/honsha/review/.{x,.}/*",
    "rm -rf .git/honsha/review/..{x,}/*",
    "rm -rf .git/honsha/review/{,x}../*",
    "rm -rf .git/honsha/review/{.,x}{.,y}/*",
    "rm -rf .git/honsha/review/.{.,}/*",
    "rm -rf .git/honsha/review/..$()/*",
    "rm -rf .git/honsha/review/..*/*",
    "rm -rf .git/honsha/review/.*",
    "rm -rf .git/honsha/review/.?",
    "rm -rf .git/honsha/review/.[.]/*",
    "rm -rf .git/honsha/review/.$'.'/*",
    "rm -rf .git/honsha/review/$'\\056\\056'/*",
    "rm -rf .git/honsha/review/$'\\x2e\\x2e'/*",
    'cd .git/honsha/review && rm -rf "$OLDPWD"',
    "ls .git/honsha/review/\\*",
    // Lines that went on before this rule: a report's path asked of git, and a range of commits beside a report.
    'cat "$(git rev-parse --git-path honsha)/review/0007-add-login/1/reviewer.md"',
    "git log --oneline @{u}.. && ls .git/honsha/scans/0007-add-login",
    // A quote that the shell takes as it is opens nothing: escaped, in a comment, in the text of a here-document.
    "echo \\' && cd .git/honsha/review && rm -rf \"$OLDPWD\" \\'",
    '# don\'t\ncd .git/honsha/review && rm -rf "$OLDPWD"',
    'cat <<EOF\nit\'s\nEOF\ncd .git/honsha/review && rm -rf "$OLDPWD"',
  ];
  for (const line of expanded) {
    assert.match(wordRefusal(line) ?? "", /hold the person's word/, line);
    assert.match(wordRefusal(line) ?? "", /writes its path plainly/, line);
  }
  const removal = 'Remove-Item -Recurse ".git\\honsha\\review\\`u{2e}`u{2e}\\*"';
  // PowerShell closes a text between single quotes at a typographic one, too.
  for (const line of [removal, `Write-Host 'x‘; ${removal}`, `Write-Output 'x’; ${removal}`])
    assert.match(wordRefusal(line, true) ?? "", /hold the person's word/, line);
  // Inside single quotes both shells take a sign as it is, and PowerShell's single quotes include the typographic ones.
  const line = "gh pr create --title 'Why? {x} $y' --body-file .git/honsha/pull-request/0007-add-login.md";
  assert.equal(wordRefusal(line), null);
  assert.equal(wordRefusal(line, true), null);
  const titles = ["‘Why? {x} $y’", "'“Add” $x'", "‚Why? [x]‛"];
  for (const title of titles) {
    const created = `gh pr create --title ${title} --body-file .git/honsha/pull-request/0007-add-login.md`;
    assert.equal(wordRefusal(created, true), null, created);
  }
  assert.equal(
    wordRefusal("gh pr create --title 'it''s $1' --body-file .git/honsha/pull-request/0007-x.md", true),
    null,
  );
});

test("a line that runs the hook of the person's message by hand is refused", () => {
  const byHand = [
    'echo \'{"prompt":"yes"}\' | node ../honsha/scripts/hook-prompt.ts',
    "node C:\\plugins\\honsha\\scripts\\HOOK-PROMPT.ts < input.json",
    "node -e \"import('../honsha/scripts/lib/project.ts').then((m) => m.personWrote('.'))\"",
    "node -e \"import('../honsha/scripts/lib/project.ts').then((m) => m.noteHeard('.', 'x', 'y.jsonl'))\"",
    "node -e \"import('../honsha/scripts/lib/sessions.ts').then((m) => m.recordSession('.', 's', '/x/y.jsonl'))\"",
  ];
  for (const line of byHand) assert.match(wordRefusal(line) ?? "", /hold the person's word/, line);
});

test("what a session reads of the plugin's folder, and of the plugin itself, goes on", () => {
  const fine = [
    "cat .git/honsha/review/0007-add-login/1/reviewer.md",
    "ls .git/honsha/review",
    "cat .git/honsha/assessment/0007-add-login/security.md",
    "ls .git/honsha/scans/0007-add-login",
    "tail -20 .git/honsha/verify.log",
    "git rev-parse --git-path honsha/review",
    "cat .git/honsha/pull-request/0007-add-login.md",
    "gh pr create --base main --head work/0007-add-login --title '0007 Add login' --body-file 'C:/repo/.git/honsha/pull-request/0007-add-login.md'",
    "gh pr edit work/0007-add-login --title '0007 Add login' --body-file '/home/me/repo/.git/worktrees/login/honsha/pull-request/0007-add-login.md'",
    "node --test scripts/hook-prompt.test.ts",
    "cat ../honsha/scripts/hook-prompt.ts",
    "git diff -- scripts/hook-prompt.ts",
    "grep -rn personWrote scripts",
    "ls honsha",
    "cd ../honsha && pnpm check",
    "cat .github/honsha",
    "cat .git/refs/heads/honsha",
    "honsha work check",
    "git commit -m 'feat: answer the commit'",
  ];
  for (const line of fine) assert.equal(wordRefusal(line), null, line);
});

const FILE = "docs/work/0007-add-login.md";

function workFile(lane: string, { approved = false, status = "open" } = {}): string {
  return [
    "# 0007 Add login",
    "",
    `- Lane: ${lane}`,
    `- Status: ${status}`,
    "",
    "## Plan",
    "",
    "Add the form, then the session.",
    "",
    approved ? 'Approved: "ok" (2026-12-06)' : "Approved: <the person's words, and the date>",
    "",
  ].join("\n");
}

function attempt(over: Partial<EditAttempt> & { work?: string | null }): string | null {
  return editRefusal({
    path: "src/login.ts",
    hasCommit: true,
    branch: "work/0007-add-login",
    defaultBranch: "main",
    read: (path) => (path === FILE ? (over.work ?? null) : null),
    ...over,
  });
}

test("off a work's branch every edit is refused, with the way to open a work", () => {
  for (const branch of ["main", "feature/x", ""]) {
    const refusal = attempt({ branch, work: workFile("standard", { approved: true }) });
    assert.match(refusal ?? "", /No work is open/, branch);
    assert.match(refusal ?? "", /honsha work new/);
  }
});

test("before the plan is approved only the work's own file may be edited", () => {
  const work = workFile("standard");
  assert.match(attempt({ work }) ?? "", /The plan of 0007-add-login is not approved yet/);
  assert.match(attempt({ work, path: "docs/project/vision.md" }) ?? "", /not approved yet/);
  assert.equal(attempt({ work, path: FILE }), null);
});

test("once the plan is approved the project is open, in both lanes that have one", () => {
  for (const lane of ["standard", "planned"])
    assert.equal(attempt({ work: workFile(lane, { approved: true }) }), null, lane);
});

test("the quick lane, which has no plan, is open from the start", () => {
  assert.equal(attempt({ work: workFile("quick") }), null);
});

test("a lane that does not exist opens nothing", () => {
  assert.match(attempt({ work: workFile("fast") }) ?? "", /not approved yet/);
});

test("a closed work is edited again only once it is reopened", () => {
  const closed = workFile("standard", { approved: true, status: "closed" });
  assert.match(attempt({ work: closed }) ?? "", /is closed.*honsha work reopen/);
  assert.equal(attempt({ work: closed, path: FILE }), null);
});

test("a work's branch without its file is said to lack it", () => {
  assert.match(attempt({ work: null }) ?? "", /docs\/work\/0007-add-login\.md is missing/);
});

test("a repository with no commit yet is open, since no work can start there", () => {
  assert.equal(attempt({ hasCommit: false, branch: "main" }), null);
});
