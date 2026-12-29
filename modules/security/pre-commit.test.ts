import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { scannedRepository, withGitleaks } from "./testing.ts";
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

/** Puts a text under a name in git's index alone, in bytes: no disk has to take the name. */
function stage(repository: string, name: Buffer, text: string): void {
  writeFileSync(join(repository, "text"), text);
  const blob = mustGit(repository, "hash-object", "-w", "--no-filters", "text");
  rmSync(join(repository, "text"));
  const input = Buffer.concat([Buffer.from(`100644 ${blob}\t`), name, Buffer.from("\0")]);
  const args = ["-c", "core.protectNTFS=false", "update-index", "-z", "--index-info"];
  assert.equal(spawnSync("git", args, { cwd: repository, input }).status, 0);
}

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

test("a match that spans lines ended by CRLF is shown on one line, with no sign of its own", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, ".gitleaks.toml"), `[[rules]]\nid = "two-lines"\nregex = 'key =\\s+"([a-z]+)"'\n`);
  stage(repository, Buffer.from("keys.txt"), 'key =\r\n"letters"\r\nmore\r\n');
  const refused = tryGit(repository, "commit", "--message", "feat: add the keys");
  assert.equal(refused.ok, false);
  const lines = refused.output.split("\n").filter((line) => line.startsWith("gitleaks: "));
  assert.deepEqual(lines, [
    'gitleaks: RuleID: "two-lines"',
    "gitleaks: StartLine: 1",
    String.raw`gitleaks: Match: "key =\r\n\"REDACTED\""`,
    'gitleaks: File: "keys.txt"',
  ]);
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

test("a setting of git's that names the project's folder, or a file from there, hides no secret", withGitleaks, () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  mustGit(repository, "config", "core.worktree", repository);
  mustGit(repository, "config", "diff.relative", "true");
  mustGit(repository, "config", "diff.orderFile", "first.txt");
  for (const given of [[], ["-c", "diff.orderFile=first.txt"]]) {
    const args = [...given, "commit", "--message", "feat: add the settings"];
    const { stderr } = spawnSync("git", args, { cwd: repository, encoding: "utf8" });
    assert.match(stderr, /^honsha: gitleaks found a secret in what this commit would add/m);
  }
});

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

test("where git fails under gitleaks, which ends as if it had found nothing, the check says so", withGitleaks, () => {
  const { repository } = scannedRepository();
  mustGit(repository, "add", "settings.js");
  const blob = mustGit(repository, "rev-parse", ":settings.js");
  rmSync(join(repository, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
  // Git itself would refuse this commit after the hook.
  const hook = join(repository, ".git", "hooks", "pre-commit");
  const { status, stderr } = spawnSync("sh", [hook], { cwd: repository, encoding: "utf8" });
  assert.equal(status, 0, stderr);
  assert.match(stderr, /^honsha: gitleaks did not run to its end, so nothing read this commit for secrets\.$/m);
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

test(
  "where git is too old to pass over the attributes, the secret check says so and lets the commit through",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    writeFileSync(join(repository, "second.txt"), "two\n");
    mustGit(repository, "add", "second.txt");
    // For a hook git puts its own programs before the PATH's, so `sh` starts the hook here, with this git before them.
    // It knows no option of a later version.
    const programs = temporaryFolder();
    const real = mustGit(repository, "--exec-path").replaceAll("\\", "/");
    const old = `#!/bin/sh\ncase "$1" in --attr-source*) echo "unknown option: $1" >&2; exit 129 ;; esac\nexec "${real}/git" "$@"\n`;
    writeFileSync(join(programs, "git"), old, { mode: 0o755 });
    const hook = join(repository, ".git", "hooks", "pre-commit");
    const made = spawnSync("sh", ["-c", 'PATH="$(cd "$1" && pwd):$PATH" sh "$2"', "sh", programs, hook], {
      cwd: repository,
      encoding: "utf8",
    });
    assert.equal(made.status, 0, made.stderr);
    assert.equal(
      made.stderr,
      "honsha: git is older than 2.41, so a file that the repository's attributes keep out of a diff was not read for secrets.\n",
    );
  },
);
