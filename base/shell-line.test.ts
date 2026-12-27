import assert from "node:assert/strict";
import { commit } from "./shell-line-testing.ts";
import { commandsIn, literal, runs } from "./shell-line.ts";
import { test } from "node:test";

/** What is said of a line whose commands cannot be told apart. */
const UNREAD_CASE = /cannot tell where a `\$\( \)` that holds `case` or `esac` ends.*Write the `case` outside/;

/** Whether one of the line's commands is `git push --force`, whatever else stands in it: the one that these tests look for. */
function forces(line: string): boolean {
  const commands = commandsIn(line);
  assert.ok(typeof commands !== "string", line);
  return commands.some(({ words }) => {
    const [, push, ...rest] = words.map(literal);
    return runs(words, "git") && push === "push" && rest.includes("--force");
  });
}

/** Of each of the line's commands, whether `xargs` starts it. */
function fedIn(line: string): boolean[] {
  const commands = commandsIn(line);
  assert.ok(typeof commands !== "string", line);
  return commands.map(({ fed }) => fed);
}

test("a command inside another, between `$(` and `)` or backticks, is read as a command", () => {
  assert.ok(forces('echo "$(git push --force)"'));
  assert.ok(forces("out=`git push --force`"));
  assert.ok(forces('git commit -m "say `git push --force`"'));
  assert.ok(forces('echo "$(date)" && git push --force'));
  assert.ok(forces("diff <(git push --force) out.txt"));
  assert.ok(!forces('git log --format="$(echo %H)" main..HEAD'));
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
    assert.match(String(commandsIn(line)), UNREAD_CASE, line);
  }
});

test("a case outside `$( )` is read as bash reads it", () => {
  for (const line of [
    "case $x in a) git push --force;; esac",
    "(case $x in a) git push --force;; esac)",
    "x=`case $x in a) git push --force;; esac`",
  ])
    assert.ok(forces(line), line);
  assert.ok(!forces("case $x in a) git status;; esac"));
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
  for (const line of refused) assert.ok(forces(line), line);
  assert.ok(!forces("git push origin work/0007-add-login 2>&1"));
  assert.ok(forces("git push --force 2>&1 | tail -3"));
});

test("a command that env, xargs or a word of the shell's starts is read as a command, after their own options", () => {
  const starters = [
    "env -u GH_TOKEN",
    "env -uGH_TOKEN A=1",
    "env -i -u GH_TOKEN --chdir /tmp A=1",
    "env --unset=GH_TOKEN --",
    "/usr/bin/env -C /tmp",
    "env -u A sudo -u deploy",
    "echo 3 | xargs -n 1",
    "echo 3 | xargs -r -n1 -P 4",
    "echo 3 | xargs --max-args 1 -I {}",
    "exec -a name",
    "command -p",
    "time -p",
    "/usr/bin/time -f %e -o times.txt",
    "nohup",
    "env -a name",
    "env --argv0 name",
    "env -S",
    "echo 3 | xargs -J %",
    "echo 3 | xargs -I {} -S 1024 -R 2",
    "env -P /usr/bin",
    ".",
    "BODY='two\nlines'",
  ];
  for (const starter of starters) assert.ok(forces(`${starter} git push --force`), starter);
  for (const line of [
    "env",
    "env -u",
    "command -v git",
    "command -v git gitleaks osv-scanner",
    "command -V git",
    "env -u GH_TOKEN git status",
    "xargs -n 1 echo git push --force",
  ])
    assert.ok(!forces(line), line);
});

test("a command that xargs starts, alone or among other starters, is said to be given words that the line does not show", () => {
  for (const line of ["xargs git log", "xargs -a words -n 1 env A=1 git log", "sudo -u deploy /usr/bin/xargs git log"])
    assert.deepEqual(fedIn(line), [true], line);
  // The name in a value or in a folder is no `xargs` that starts the command.
  for (const line of ["REPO=acme/xargs git log", "env -C tools/xargs git log", "sudo -u xargs git log"])
    assert.deepEqual(fedIn(line), [false], line);
  assert.deepEqual(fedIn("cat words | xargs git log; git log; echo xargs; env git log xargs"), [
    false,
    true,
    false,
    false,
    false,
  ]);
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
    assert.ok(forces(`${before} git push --force`), before);
    assert.ok(!forces(`${before} git status`), before);
  }
  for (const line of ["sudo", "timeout 60", "nice -n", "sudo apt install git", "timeout 60 echo git push --force"])
    assert.ok(!forces(line), line);
});

test("what stands between quotes, or in a here-document, is text and no command", () => {
  const fine = [
    'echo "done; git push --force"',
    "echo 'done | git push --force'",
    "git commit -m 'docs: mention `git push --force` in the readme'",
    'app create --title "x" --body "refuses \\`git push --force\\` and \\`claude -p\\`"',
    'git commit -m "docs: it\'s done; git push --force is refused"',
    commit(
      "docs: explain the guard",
      "",
      "The hook refuses `git push --force` and `git push --force`.",
      "git push --force",
    ),
    commit("docs: don't push", "", "git push --force is the person's"),
    "cat > notes.md <<EOF\ngit push --force\nEOF",
    "cat > notes.md <<-'END'\n\tgit push --force\n\tEND\ngit status",
  ];
  for (const line of fine) assert.ok(!forces(line), line);
  assert.ok(forces(`${commit("docs: explain")} && git push --force`));
  assert.ok(forces("cat > notes.md <<EOF\ntext\nEOF\ngit push --force"));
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
  for (const line of refused) assert.ok(forces(line), line);
  const fine = [
    "echo x # see (git push --force)",
    "# run `git push --force` never\nls",
    "find . -name x -exec echo git push --force \\; -print",
    "echo a#b; echo ${#x} ${x#a}",
  ];
  for (const line of fine) assert.ok(!forces(line), line);
});

test("a typographic quote is no quote of `sh`: the plain one opens a text that runs nothing", () => {
  assert.ok(!forces("echo “it's”; git push --force'"));
});

test("where the output of a command goes is no part of its last word", () => {
  const lines = [
    "git push --force>log",
    "git push --force 3>log",
    "echo x |xargs git push --force>>log",
    "git push --force<in.txt",
    "git>log push --force",
    ">log git push --force",
    "2>&1 git push --force",
    "git push >$(date).log --force",
    "git push > 'a b' --force",
    "git push <<<text --force",
    "echo a > $(git push --force)",
    "A=2>&1 git push --force",
    "git&>log push --force",
    "echo \\>& git push --force",
  ];
  for (const line of lines) assert.ok(forces(line), line);
  assert.ok(!forces("git push>--force"));
  assert.ok(!forces("git push > --force origin"));
});
