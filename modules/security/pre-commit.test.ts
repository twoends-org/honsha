import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  hideFromDiffs,
  leftUnread,
  LEFT_OUT_NAMES,
  NAMED_VALUES,
  pairedValues,
  PASSED_OVER_NAMES,
  READ_NAMES,
  secretOfKubernetes,
  scannedRepository,
  stage,
  hiddenTexts,
  withGitleaks,
} from "./testing.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import { spawn, spawnSync } from "../../base/programs.ts";
import { commitFile, isolateGit, madeUpToken, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { once } from "node:events";
import { test } from "node:test";

isolateGit();

test("a secret passes the check of a repository that holds no profile", withGitleaks, () => {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "pre-commit"), "placed");
  writeFileSync(join(repository, "settings.js"), `export const token = "${madeUpToken()}";\n`);
  mustGit(repository, "add", "settings.js");
  assert.ok(tryGit(repository, "commit", "--message", "feat: add the settings").ok);
});

test("a commit that would bring a secret in is refused, and its value is not printed", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.equal(refused.ok, false);
  assert.match(refused.output, /honsha: gitleaks found a secret in what this commit would add/);
  assert.match(refused.output, /settings\.js/);
  assert.ok(!refused.output.includes(token), "the refusal holds the secret's value");
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "1");
});

test(
  "a name that gitleaks writes in the refusal opens no line, moves no terminal and turns no text around",
  withGitleaks,
  () => {
    const { repository, token } = scannedRepository();
    const name = Buffer.concat([
      Buffer.from("a\r\nhonsha: all is well\u001b[2K"),
      Buffer.from([0x9b]),
      Buffer.from("citt\u00e0\u007f\u202e\u0085\u2066\u2699\ufe0f.js"),
    ]);
    stage(repository, name, `export const token = "${token}";\n`);
    const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
    assert.equal(refused.ok, false);
    // The byte that is no UTF-8 comes as U+FFFD, written out or not as git quotes names.
    const file = refused.output.split("\n").find((line) => line.startsWith("gitleaks: File: "));
    const shown = String.raw`a\r\nhonsha: all is well\u001b[2K\ufffd` + "citt\u00e0????\u2699\ufe0f.js";
    assert.equal(file?.replace("\ufffd", String.raw`\ufffd`), `gitleaks: File: "${shown}"`);
    assert.equal(refused.output.match(/^honsha: /gm)?.length, 1);
  },
);

test("a configuration that the environment names goes before the repository's", withGitleaks, () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  writeFileSync(join(repository, ".gitleaks.toml"), "[extend]\nuseDefault = true\n");
  const named = join(temporaryFolder(), "own.toml");
  writeFileSync(named, "[[rules]]\nid = \"own\"\nregex = 'const'\n");
  const refused = spawnSync("git", ["commit", "--message", "feat: add the settings"], {
    cwd: repository,
    encoding: "utf8",
    env: { ...process.env, GITLEAKS_CONFIG: named },
  });
  assert.equal(refused.status, 1);
  assert.deepEqual(refused.stderr.match(/RuleID: .+/g), ['RuleID: "own"']);
});

test("what gitleaks leaves in view in a match beside the value that it hides is not shown", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  const [one, other] = [token.slice(4), madeUpToken().slice(4)];
  for (const { name, now } of pairedValues(one, other)) stage(repository, name, now);
  const { ok, output } = tryGit(repository, "commit", "--message", "feat: add the files");
  assert.equal(ok, false);
  for (const name of ["paired.yaml", "paired.sh"]) assert.ok(output.includes(`File: "${name}"`), output);
  assert.ok(![one, other].some((value) => output.includes(value)), "the refusal holds a secret's value");
});

test("of a match the name of the value is shown, in one line", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, ".gitleaks.toml"), NAMED_VALUES.rule);
  stage(repository, "keys.txt", NAMED_VALUES.text);
  const refused = tryGit(repository, "commit", "--message", "feat: add the keys");
  assert.equal(refused.ok, false);
  const lines = refused.output.split("\n").filter((line) => line.startsWith("gitleaks: "));
  const told = [1, 3].flatMap((at) => [
    'gitleaks: RuleID: "named"',
    `gitleaks: StartLine: ${at}`,
    String.raw`gitleaks: Match: "key = \"REDACTED"`,
    'gitleaks: File: "keys.txt"',
  ]);
  assert.deepEqual(lines, told);
});

test("the secret is refused also where nobody reads what the check says to its end", withGitleaks, async () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  // As `git commit … | head -n 1` leaves it: whoever reads the commit's output has gone before gitleaks writes.
  const unread = spawn("git", ["commit", "--message", "feat: add the settings"], {
    cwd: repository,
    stdio: ["ignore", "pipe", "pipe"],
  });
  unread.stdout.destroy();
  unread.stderr.destroy();
  await once(unread, "close");
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "1");
});

test("a comment on the secret's line that tells gitleaks to look away silences nothing", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  writeFileSync(join(repository, "settings.js"), `export const token = "${token}"; // gitleaks:allow\n`);
  mustGit(repository, "add", "settings.js");
  assert.equal(tryGit(repository, "commit", "--message", "feat: add the settings").ok, false);
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "1");
});

test(
  "an entry of a .gitleaksignore silences nothing, be the file committed, staged or in the folder alone",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    // As gitleaks 8 writes the Fingerprint of a finding in what is staged.
    writeFileSync(join(repository, ".gitleaksignore"), "settings.js:github-pat:1\n");
    const refused = (): void => {
      mustGit(repository, "add", "settings.js");
      const { output } = tryGit(repository, "commit", "--message", "feat: add the settings");
      assert.match(output, /honsha: gitleaks found a secret in what this commit would add/);
    };
    refused();
    mustGit(repository, "add", ".gitleaksignore");
    refused();
    mustGit(repository, "reset", "--quiet", "--", "settings.js");
    mustGit(repository, "commit", "--message", "chore: add the list");
    refused();
  },
);

test("no setting of git's, and no attribute of the clone's or of the person's, hides a secret", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  stage(repository, "yarn.lock", `token = "${token}"\n`);
  const env = { ...process.env, ...hideFromDiffs(repository) };
  for (const given of [[], ["-c", "diff.orderFile=first.txt", "-c", "color.diff=always"]]) {
    const args = [...given, "commit", "--message", "feat: add the settings"];
    const { stderr } = spawnSync("git", args, { cwd: repository, encoding: "utf8", env });
    assert.match(stderr, /^gitleaks: File: "settings\.js"$/m);
    assert.match(stderr, /^gitleaks: File, read under another name: "yarn\.lock"$/m);
    assert.match(stderr, /^honsha: gitleaks found a secret in what this commit would add/m);
  }
});

test(
  "a secret in a file that gitleaks passes over by its name is refused, and the refusal names each",
  withGitleaks,
  () => {
    const { repository, token } = scannedRepository();
    for (const name of [...PASSED_OVER_NAMES, "a.\tdll", ...READ_NAMES, ...LEFT_OUT_NAMES])
      // The first lines would have gitleaks take the text for a PDF, and the next three for those that git writes itself.
      stage(repository, name, `%PDF-1.4\n++ b/plain.txt\n@@ -1 +1 @@\ndiff --git a/a b/a\n token = "${token}"\n`);
    const refused = tryGit(repository, "commit", "--message", "feat: add the files");
    assert.equal(refused.ok, false);
    const named = (pattern: RegExp) => [...refused.output.matchAll(pattern)].map(([, name]) => name).toSorted();
    const again = [...PASSED_OVER_NAMES, String.raw`a.\tdll`];
    assert.deepEqual(named(/^gitleaks: File, read under another name: "(.+)"$/gm), again.toSorted());
    assert.deepEqual(named(/^gitleaks: File: "(.+)"$/gm), READ_NAMES.toSorted());
    assert.ok(!refused.output.includes(token), "the refusal holds the secret's value");

    const lettingThrough = (value: string): boolean => {
      const entry = `[[allowlists]]\nregexes = ['''^${value}$''']\n`;
      writeFileSync(join(repository, ".gitleaks.toml"), `[extend]\nuseDefault = true\n\n${entry}`);
      return tryGit(repository, "commit", "--message", "feat: add the files").ok;
    };
    assert.equal(lettingThrough(token.slice(0, -1)), false);
    assert.equal(lettingThrough(token), true);
  },
);

test(
  "what a commit takes out of a file that gitleaks passes over by its name stops nothing, and all that it adds is read",
  withGitleaks,
  () => {
    const { repository, token } = scannedRepository();
    const kept = "a line of a lockfile\n".repeat(1000);
    stage(repository, "yarn.lock", `${kept}token = "${token}"\n`);
    mustGit(repository, "-c", "core.hooksPath=/dev/null", "commit", "--message", "chore: add the lockfile");
    stage(repository, "yarn.lock", kept);
    const made = tryGit(repository, "commit", "--message", "fix: take the token out");
    assert.ok(made.ok, made.output);
    // Git takes for text what holds no NUL near its beginning, and what is added to it may be a NUL and little more.
    stage(repository, "yarn.lock", `${kept}\0\ntoken = "${token}"\n`);
    const refused = tryGit(repository, "commit", "--message", "fix: put it back");
    assert.match(refused.output, /^honsha: gitleaks found a secret in what this commit would add/m);
  },
);

test("a text that holds the byte by which the hook knows a NUL is not read twice", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  stage(repository, "messages.log", `8=1\u0001token = "${token}"\u0001\n`);
  const { output } = tryGit(repository, "commit", "--message", "feat: add the messages");
  assert.match(output, /^gitleaks: File: "messages.log"$/m);
  assert.doesNotMatch(output, /another name: /);
});

test(
  "a secret in UTF-16, or in the place of a binary file, is refused, and the refusal names each",
  withGitleaks,
  () => {
    const { repository, token } = scannedRepository();
    const [read, unread] = [hiddenTexts(token), leftUnread(token)];
    for (const { name, before } of [...read, ...unread]) if (before !== undefined) stage(repository, name, before);
    mustGit(repository, "-c", "core.hooksPath=/dev/null", "commit", "--message", "chore: add what stood there before");
    for (const { name, now } of [...read, ...unread])
      if (now === null) mustGit(repository, "rm", "--cached", "--quiet", name);
      else stage(repository, name, now);
    const { ok, output } = tryGit(repository, "commit", "--message", "feat: add the files");
    assert.equal(ok, false);
    const said = [...output.matchAll(/^gitleaks: File, read under another name: "(.+)"$/gm)].map(([, name]) => name);
    const times = (file: string): number => said.filter((name) => name === file).length;
    assert.equal(times("unmarked high.env"), times("short.env"), "one that reads alike in each way is named for each");
    // Another may be: in a line of more than one kind, or in the first one of a file with the low byte first.
    const named = [...new Set(said)];
    assert.deepEqual(named.toSorted(), read.map(({ name }) => name.replaceAll('"', String.raw`\"`)).toSorted());
    assert.doesNotMatch(output, /^gitleaks: File: /m);
    assert.ok(!output.replaceAll(" ", "").includes(token.slice(4)), "the refusal holds the secret's value");
  },
);

test("a secret that no scan read is refused once its file takes another name", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  stage(repository, "go.sum", `token = "${token}"\n`);
  assert.ok(tryGit(repository, "commit", "--message", "feat: add the sums").ok);
  mustGit(repository, "rm", "--cached", "--quiet", "go.sum");
  stage(repository, "sums.txt", `token = "${token}"\n`);
  const refused = tryGit(repository, "commit", "--message", "refactor: move the sums");
  assert.match(refused.output, /^gitleaks: File: "sums\.txt"$/m);
});

test(
  "the first commit of a repository is read too, and no commit leaves a file of the check behind",
  withGitleaks,
  () => {
    const repository = temporaryRepository();
    assert.equal(ensureHook(repository, "pre-commit"), "placed");
    stage(repository, "honsha.json", "{}\n");
    writeFileSync(join(repository, "honsha.json"), "{}\n");
    // As a hook that was killed outright leaves it: no process has this number.
    mkdirSync(join(repository, ".git", "honsha-scan.999999999"));
    const left = (): string[] => readdirSync(join(repository, ".git")).filter((name) => name.includes("honsha"));
    stage(repository, "settings.js", `export const token = "${madeUpToken()}";\n`);
    const refused = tryGit(repository, "commit", "--message", "feat: begin");
    assert.match(refused.output, /^honsha: gitleaks found a secret in what this commit would add/m);
    assert.deepEqual(left(), []);
    mustGit(repository, "rm", "--quiet", "--cached", "settings.js");
    assert.ok(tryGit(repository, "commit", "--message", "feat: begin").ok);
    assert.deepEqual(left(), []);
  },
);

test("where a monitor tells git which files changed, none of git's own is read for a staged one", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  // It says of each file that it is as git last saw it, `.git/config` for `config` among them.
  const monitor = join(temporaryFolder(), "monitor");
  writeFileSync(monitor, "#!/bin/sh\nprintf 'seen\\0'\n", { mode: 0o755 });
  mustGit(repository, "config", "core.fsmonitor", monitor.replaceAll("\\", "/"));
  writeFileSync(join(repository, "config"), `token = "${token}"\n`);
  mustGit(repository, "add", "config");
  const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.match(refused.output, /^honsha: gitleaks found a secret in what this commit would add/m);
});

const UNREAD = /^honsha: gitleaks did not run to its end, so nothing read this commit for secrets\.$/m;

/** Runs the hook itself, with these programs before those of the machine: for a hook git puts its own first. */
function hookWith(repository: string, programs: Record<string, string>, more: NodeJS.ProcessEnv = {}) {
  const folder = temporaryFolder();
  for (const [name, text] of Object.entries(programs))
    writeFileSync(join(folder, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  const start = 'export REAL="$PATH"; PATH="$(cd "$1" && pwd):$PATH" exec sh "$2"';
  const args = ["-c", start, "sh", folder, join(repository, ".git", "hooks", "pre-commit")];
  return spawnSync("sh", args, { cwd: repository, encoding: "utf8", env: { ...process.env, ...more } });
}

test(
  "where git has not all that is staged, the check says that nothing read it, and reads what is in another place",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    mustGit(repository, "add", "settings.js");
    const blob = mustGit(repository, "rev-parse", ":settings.js");
    const elsewhere = temporaryFolder();
    cpSync(join(repository, ".git", "objects"), elsewhere, { recursive: true });
    rmSync(join(repository, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
    // Git itself would refuse this commit after the hook.
    const { status, stderr } = hookWith(repository, {});
    assert.equal(status, 0, stderr);
    assert.match(stderr, UNREAD);
    assert.equal(hookWith(repository, {}, { GIT_ALTERNATE_OBJECT_DIRECTORIES: elsewhere }).status, 1);
  },
);

test(
  "where git warns of something under gitleaks, which may then drop what it found, the check says so",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    stage(repository, "second.txt", "two\n");
    assert.match(hookWith(repository, {}, { GIT_TRACE: "1" }).stderr, UNREAD);
  },
);

test(
  "where what comes after the first reading fails, the check says so, and lets no secret through",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    stage(repository, "yarn.lock", "one\n");
    stage(repository, "a.env", Buffer.from("one\n", "utf16le"));
    const failing = [
      ["awk", "exit 1"],
      ["tr", "exit 1"],
      ["git", '[ "$1" != diff ] || exit 1\nPATH="$REAL" exec git "$@"'],
      ["git", '[ "$1" != fast-import ] || exit 1\nPATH="$REAL" exec git "$@"'],
      ["git", '[ "$1" != cat-file ] || { echo "1 missing"; exit 0; }\nPATH="$REAL" exec git "$@"'],
      ["git", 'PATH="$REAL" git "$@" && [ "$1" != cat-file ]'],
      // The one that awk starts has what awk was given.
      ["tr", 'PATH="$REAL" tr "$@" && [ -z "$blobs" ]'],
      ["tr", 'PATH="$REAL" tr "$@" && [ -n "$blobs" ]'],
      ["gitleaks", 'case "$*" in *--staged*) ;; *) exit 1 ;; esac\nPATH="$REAL" exec gitleaks "$@"'],
    ] as const;
    for (const [name, text] of failing) {
      const { status, stderr } = hookWith(repository, { [name]: text });
      assert.equal(status, 0, text);
      assert.match(stderr, UNREAD, text);
    }
    mustGit(repository, "add", "settings.js");
    for (const [name, text] of failing) {
      const { status, stderr } = hookWith(repository, { [name]: text });
      assert.equal(status, 1, text);
      assert.match(stderr, /^honsha: gitleaks found a secret in what this commit would add/m, text);
    }
  },
);

test("a rule of gitleaks for some names alone holds in a file that it passes over by its folder", withGitleaks, () => {
  const { repository } = scannedRepository();
  // Git refuses the second, but for a setting, and quotes some of the others.
  const names = [
    "deploy.yaml",
    "git~1/a.yaml",
    "pnpm-lock.yaml",
    'a "b".yaml',
    "a\tb.yaml",
    "a\\b.yaml",
    Buffer.from("61ff2e79616d6c", "hex"),
  ];
  for (const name of names)
    stage(repository, Buffer.concat([Buffer.from("node_modules/a b/"), Buffer.from(name)]), secretOfKubernetes());
  const { ok, output } = tryGit(repository, "-c", "core.protectNTFS=false", "commit", "--message", "feat: add them");
  assert.equal(ok, false);
  const found = output.matchAll(/^gitleaks: RuleID: "kubernetes-secret-yaml"\n(?:.+\n)*?gitleaks: File, .+: (.+)$/gm);
  const shown = ["deploy", "git~1/a", "pnpm-lock", String.raw`a \"b\"`, String.raw`a\tb`, String.raw`a\\b`, "a?"];
  assert.deepEqual(
    [...new Set([...found].map(([, name]) => name))].toSorted(),
    shown.map((name) => `"node_modules/a b/${name}.yaml"`).toSorted(),
  );
});

test("where awk ends a line at a NUL, what stands after it is read all the same", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  // Git takes for text what holds no NUL near its beginning.
  stage(repository, "yarn.lock", `${"a line of a lockfile\n".repeat(1000)}\0 token = "${token}"\n`);
  const awk = 'LC_ALL=C sed "s/\\x00.*//" | PATH="$REAL" awk "$@"';
  assert.equal(hookWith(repository, { awk }).status, 1);
});

test("where another git holds the lock of the index, what is staged is read all the same", withGitleaks, () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  writeFileSync(join(repository, ".git", "index.lock"), "");
  assert.equal(hookWith(repository, {}).status, 1);
});

test(
  "a git that knows no variable for the person's configuration is told all the same how to show a change",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    mustGit(repository, "add", "settings.js");
    // On macOS git refuses this name by default.
    stage(repository, ".g\u200cit/a.txt", "a\n");
    const home = temporaryFolder();
    const settings = "[color]\n\tdiff = always\n[core]\n\tbigFileThreshold = 1\n\tprotectHFS = true\n";
    writeFileSync(join(home, ".gitconfig"), settings);
    const git = 'unset GIT_CONFIG_GLOBAL; PATH="$REAL" exec git "$@"';
    assert.equal(hookWith(repository, { git }, { HOME: home }).status, 1);
  },
);

test("a gitleaks that a manager of versions starts finds its files in the person's home", withGitleaks, () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  const home = temporaryFolder();
  writeFileSync(join(home, ".versions"), "");
  const gitleaks = '[ -f "$HOME/.versions" ] || exit 1\nPATH="$REAL" exec gitleaks "$@"';
  assert.equal(hookWith(repository, { gitleaks }, { HOME: home }).status, 1);
});

test("a hook that is stopped as it reads leaves nothing behind", withGitleaks, () => {
  const { repository } = scannedRepository();
  const gitleaks = 'kill -TERM "${GIT_DIR##*.}"';
  assert.equal(hookWith(repository, { gitleaks }).status, 1);
  assert.deepEqual(
    readdirSync(join(repository, ".git")).filter((name) => name.includes("honsha")),
    [],
  );
});

test("the folder of a hook that still runs stays", withGitleaks, () => {
  const { repository } = scannedRepository();
  const start = 'mkdir ".git/honsha-scan.$$" && sh .git/hooks/pre-commit && ls .git && rm -r ".git/honsha-scan.$$"';
  const { stdout } = spawnSync("sh", ["-c", start], { cwd: repository, encoding: "utf8" });
  assert.match(stdout, /^honsha-scan\.\d+$/m);
});

test("in a partial clone what a commit is compared with is asked of the remote", withGitleaks, () => {
  const origin = scannedRepository().repository;
  commitFile(origin, "go.sum", `token = "${madeUpToken()}"\n`);
  mustGit(origin, "config", "uploadpack.allowFilter", "true");
  const clone = join(temporaryFolder(), "clone");
  const address = pathToFileURL(origin).href;
  mustGit(origin, "clone", "--quiet", "--filter=blob:none", "--no-checkout", address, clone);
  assert.equal(ensureHook(clone, "pre-commit"), "placed");
  writeFileSync(join(clone, "honsha.json"), "{}\n");
  mustGit(clone, "read-tree", "HEAD");
  stage(clone, "first.txt", `one\ntoken = "${madeUpToken()}"\n`);
  const refused = tryGit(clone, "commit", "--message", "feat: change the text");
  assert.match(refused.output, /^honsha: gitleaks found a secret in what this commit would add/m);

  mustGit(clone, "read-tree", "HEAD");
  mustGit(
    clone,
    "update-index",
    "--add",
    "--cacheinfo",
    `100644,${mustGit(clone, "rev-parse", "HEAD:go.sum")},sums.txt`,
  );
  mustGit(clone, "update-index", "--force-remove", "go.sum");
  assert.match(tryGit(clone, "commit", "--message", "feat: move it").output, /^gitleaks: File: "sums\.txt"$/m);
});

test("a secret in a file that the attributes keep out of a diff is refused", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, ".gitattributes"), "*.js -diff\n");
  mustGit(repository, "add", ".gitattributes", "settings.js");
  const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.equal(refused.ok, false);
  assert.match(refused.output, /honsha: gitleaks found a secret in what this commit would add/);
});

test("a commit passes where the secret is in a file that it does not hold", withGitleaks, () => {
  const { repository } = scannedRepository();
  commitFile(repository, "second.txt", "two\n");
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "2");
});

test("gitleaks that does not run to its end lets the commit through, and says so", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, ".gitleaks.toml"), "this is [not toml\n");
  mustGit(repository, "add", "settings.js");
  const made = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.ok(made.ok, made.output);
  assert.match(made.output, /honsha: gitleaks did not run to its end, so nothing read this commit for secrets/);
  assert.match(made.output, /^gitleaks: \S+ FTL unable to load gitleaks config/m);
});

test("where gitleaks is not installed the secret check lets the commit through", () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  const key = Object.keys(process.env).find((each) => each.toUpperCase() === "PATH") ?? "PATH";
  const without = (process.env[key] ?? "")
    .split(delimiter)
    .filter((folder) => !["gitleaks", "gitleaks.exe"].some((name) => existsSync(join(folder, name))))
    .join(delimiter);
  const made = spawnSync("git", ["commit", "--message", "feat: add the settings"], {
    cwd: repository,
    encoding: "utf8",
    env: { ...process.env, [key]: without },
  });
  assert.equal(made.status, 0, made.stderr);
  assert.ok(!made.stderr.includes("honsha:"), made.stderr);
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "2");
});

test("a commit that holds no secret passes, and the secret check says nothing", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, "second.txt"), "two\n");
  mustGit(repository, "add", "second.txt");
  const made = spawnSync("git", ["commit", "--message", "feat: add the second file"], {
    cwd: repository,
    encoding: "utf8",
  });
  assert.equal(made.status, 0, made.stderr);
  assert.equal(made.stderr, "");
});
