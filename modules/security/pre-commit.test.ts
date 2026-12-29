import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { joinedRepository } from "../../base/git-hooks-testing.ts";
import { withGitleaks } from "./testing.ts";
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

function scannedRepository(): { repository: string; token: string } {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "pre-commit"), "placed");
  assert.equal(ensureHook(repository, "pre-commit"), "current");
  commitFile(repository, "first.txt", "one\n");
  const token = madeUpToken();
  writeFileSync(join(repository, "settings.js"), `export const token = "${token}";\n`);
  return { repository, token };
}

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

test("a name that gitleaks writes in the refusal moves no terminal and turns no text around", withGitleaks, () => {
  const { repository, token } = scannedRepository();
  // Windows, Linux and macOS all take these in a name.
  const name = "citt\u00e0\u007f\u202e\u0085\u2066\u2699\ufe0f.js";
  writeFileSync(join(repository, name), `export const token = "${token}";\n`);
  mustGit(repository, "add", name);
  const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.equal(refused.ok, false);
  assert.match(refused.output, /^File: +citt\u00e0\?{4}\u2699\ufe0f\.js$/m);
  assert.doesNotMatch(refused.output, /[\u007f\u202e\u0085\u2066]/);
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
