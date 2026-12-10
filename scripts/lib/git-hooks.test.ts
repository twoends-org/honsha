import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { test } from "node:test";
import { ensureHook, hookTemplate } from "./git-hooks.ts";
import {
  commitFile,
  isolateGit,
  madeUpToken,
  mustGit,
  temporaryFolder,
  temporaryRepository,
  tryGit,
  withGitleaks,
} from "./testing.ts";

isolateGit();

/** A repository that has joined: the hooks act only where there is a profile. */
function joinedRepository(): string {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), "{}\n");
  return repository;
}

/** A repository with the guard, one commit on `main`, and a remote that holds it. */
function guardedClone(): string {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const clone = joinedRepository();
  mustGit(clone, "remote", "add", "origin", remote);
  assert.equal(ensureHook(clone, "pre-push"), "placed");
  commitFile(clone, "first.txt", "one\n");
  return clone;
}

test("the first push of the default branch, which creates it, passes", () => {
  const clone = guardedClone();
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
});

test("a later push to the default branch is refused", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to main is refused/);
});

test("the default branch is the profile's", () => {
  const clone = guardedClone();
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "push", "origin", "main:trunk");
  commitFile(clone, "second.txt", "two\n");
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
  assert.match(tryGit(clone, "push", "origin", "main:trunk").output, /a push to trunk is refused/);
});

test("the branch that the remote names as its default is refused too, under a profile that names another", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "remote", "set-head", "origin", "main");
  writeFileSync(join(clone, "honsha.json"), '{\n  "defaultBranch": "trunk"\n}\n');
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to main is refused/);
  assert.ok(tryGit(clone, "push", "origin", "main:work/0001-add-login").ok);
});

test("a work branch is pushed, and pushed again", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  mustGit(clone, "switch", "--create", "work");
  commitFile(clone, "second.txt", "two\n");
  assert.ok(tryGit(clone, "push", "origin", "work").ok);
  commitFile(clone, "third.txt", "three\n");
  assert.ok(tryGit(clone, "push", "origin", "work").ok);
});

test("a force push of a work branch is refused, and its deletion passes", () => {
  const clone = guardedClone();
  mustGit(clone, "switch", "--create", "work");
  commitFile(clone, "second.txt", "two\n");
  mustGit(clone, "push", "origin", "work");
  mustGit(clone, "commit", "--amend", "--message", "rewritten");
  const push = tryGit(clone, "push", "--force", "origin", "work");
  assert.equal(push.ok, false);
  assert.match(push.output, /not a fast-forward is refused/);
  assert.ok(tryGit(clone, "push", "origin", "--delete", "work").ok);
});

test("the guard is placed once, and rewritten when its text is old", () => {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "pre-push"), "placed");
  assert.equal(ensureHook(repository, "pre-push"), "current");
  const file = join(repository, ".git", "hooks", "pre-push");
  writeFileSync(file, `${readFileSync(file, "utf8")}# an older text\n`);
  assert.equal(ensureHook(repository, "pre-push"), "updated");
  assert.equal(ensureHook(repository, "pre-push"), "current");
});

test("a hook that is not the plugin's is left as it is", () => {
  const repository = temporaryRepository();
  const file = join(repository, ".git", "hooks", "pre-push");
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\nexit 0\n");
});

/** A hook of the repository's own, which adds to `ran.txt` what git gave it and ends as it is told. */
function ownHook(repository: string, name: string, ending = "exit 0"): string {
  const file = join(repository, ".git", "hooks", name);
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, `#!/bin/sh\n# the repository's own\n{ echo "given: $*"; cat; } >> ran.txt\n${ending}\n`, {
    mode: 0o755,
  });
  return file;
}

const ran = (repository: string): string =>
  existsSync(join(repository, "ran.txt")) ? readFileSync(join(repository, "ran.txt"), "utf8") : "";

test("a hook of the repository's own is replaced on the person's choice, and not before", () => {
  const repository = temporaryRepository();
  const file = ownHook(repository, "pre-push");
  const own = readFileSync(file, "utf8");
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(file, "utf8"), own);
  assert.equal(ensureHook(repository, "pre-push", "replace"), "replaced");
  assert.equal(readFileSync(file, "utf8"), readFileSync(hookTemplate("pre-push"), "utf8"));
  assert.ok(!existsSync(`${file}.own`));
  assert.equal(ensureHook(repository, "pre-push", "replace"), "current");
});

test("integrated, the repository's own hook is kept beside the guard and runs after it, with what git gave", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const clone = joinedRepository();
  mustGit(clone, "remote", "add", "origin", remote);
  const file = ownHook(clone, "pre-push");
  const own = readFileSync(file, "utf8");
  assert.equal(ensureHook(clone, "pre-push", "integrate"), "integrated");
  assert.equal(readFileSync(`${file}.own`, "utf8"), own);
  assert.equal(ensureHook(clone, "pre-push"), "current");
  assert.equal(ensureHook(clone, "pre-push", "integrate"), "current");

  commitFile(clone, "first.txt", "one\n");
  assert.ok(tryGit(clone, "push", "origin", "main").ok);
  assert.match(ran(clone), /^given: origin .+\nrefs\/heads\/main [0-9a-f]{40} refs\/heads\/main 0{40}\n$/);

  // Where the guard refuses, the repository's own hook does not run.
  commitFile(clone, "second.txt", "two\n");
  const before = ran(clone);
  assert.equal(tryGit(clone, "push", "origin", "main").ok, false);
  assert.equal(ran(clone), before);

  // And where its own hook refuses, the push is refused.
  writeFileSync(`${file}.own`, own.replace("exit 0", "exit 1"), { mode: 0o755 });
  mustGit(clone, "switch", "--create", "work");
  assert.equal(tryGit(clone, "push", "origin", "work").ok, false);
  assert.match(ran(clone).slice(before.length), /refs\/heads\/work/);
});

test("the commit check and the secret check run the repository's own hooks after themselves too", () => {
  const repository = joinedRepository();
  ownHook(repository, "commit-msg");
  ownHook(repository, "pre-commit");
  assert.equal(ensureHook(repository, "commit-msg", "integrate"), "integrated");
  assert.equal(ensureHook(repository, "pre-commit", "integrate"), "integrated");
  writeFileSync(join(repository, ".gitignore"), "ran.txt\n");
  mustGit(repository, "add", ".gitignore");

  assert.equal(tryGit(repository, "commit", "--message", "add the list").ok, false);
  assert.doesNotMatch(ran(repository), /COMMIT_EDITMSG/);
  assert.ok(tryGit(repository, "commit", "--message", "chore: add the list").ok);
  assert.match(ran(repository), /^given: \n/);
  assert.match(ran(repository), /given: .*COMMIT_EDITMSG\n/);
});

test("where the repository holds no profile the three hooks refuse nothing, and its own hooks still run", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  // As the default branch is before the work that joins is merged, and as a repository is after it left.
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg", "pre-commit"] as const) {
    ownHook(repository, name);
    assert.equal(ensureHook(repository, name, "integrate"), "integrated");
  }
  writeFileSync(join(repository, ".gitignore"), "ran.txt\n");
  mustGit(repository, "add", ".gitignore");
  assert.ok(tryGit(repository, "commit", "--message", "Add the list").ok);
  mustGit(repository, "push", "origin", "main");
  commitFile(repository, "second.txt", "two\n");
  const push = tryGit(repository, "push", "origin", "main");
  assert.ok(push.ok, push.output);
  assert.match(ran(repository), /given: .*COMMIT_EDITMSG\n/);
  assert.match(ran(repository), /given: origin .+\nrefs\/heads\/main [0-9a-f]{40} refs\/heads\/main [0-9a-f]{40}\n/);

  // A profile that the last commit holds counts where the folder has lost it: taking the file away opens nothing.
  commitFile(repository, "honsha.json", "{}\n");
  rmSync(join(repository, "honsha.json"));
  assert.equal(tryGit(repository, "commit", "--allow-empty", "--message", "Add the form").ok, false);
  assert.match(tryGit(repository, "push", "origin", "main").output, /a push to main is refused/);
  // And the branch that it names is still the one that only the person moves.
  commitFile(repository, "honsha.json", '{\n  "defaultBranch": "trunk"\n}\n');
  mustGit(repository, "push", "origin", "main:trunk");
  rmSync(join(repository, "honsha.json"));
  commitFile(repository, "third.txt", "three\n");
  assert.match(tryGit(repository, "push", "origin", "main:trunk").output, /a push to trunk is refused/);
});

test("a secret passes the check of a repository that holds no profile", withGitleaks, () => {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "pre-commit"), "placed");
  writeFileSync(join(repository, "settings.js"), `export const token = "${madeUpToken()}";\n`);
  mustGit(repository, "add", "settings.js");
  assert.ok(tryGit(repository, "commit", "--message", "feat: add the settings").ok);
});

test("a hook that was kept beside the plugin's is not written over by another", () => {
  const repository = temporaryRepository();
  const file = ownHook(repository, "pre-push");
  ensureHook(repository, "pre-push", "integrate");
  const kept = readFileSync(`${file}.own`, "utf8");
  writeFileSync(file, "#!/bin/sh\n# a third one\nexit 0\n");
  assert.throws(() => ensureHook(repository, "pre-push", "integrate"), /pre-push\.own is there already/);
  assert.equal(readFileSync(`${file}.own`, "utf8"), kept);
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\n# a third one\nexit 0\n");
});

test("a hook that is a link is the repository's own, and what it points to is never written", (t) => {
  const repository = temporaryRepository();
  const hooks = join(repository, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  // It holds the line by which the plugin knows its own hooks, and is still not the plugin's file.
  const shared = join(repository, "shared-hook");
  const text = "#!/bin/sh\n# honsha:pre-push\nexit 0\n";
  writeFileSync(shared, text);
  try {
    symlinkSync(shared, join(hooks, "pre-push"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(shared, "utf8"), text);
  assert.equal(ensureHook(repository, "pre-push", "replace"), "replaced");
  assert.equal(readFileSync(shared, "utf8"), text);
  assert.ok(!lstatSync(join(hooks, "pre-push")).isSymbolicLink());
  assert.equal(readFileSync(join(hooks, "pre-push"), "utf8"), readFileSync(hookTemplate("pre-push"), "utf8"));

  // A link to a file that is not there, on this branch for instance, is a hook all the same: nothing is made for it.
  const missing = join(repository, "not-here");
  symlinkSync(missing, join(hooks, "commit-msg"));
  assert.equal(ensureHook(repository, "commit-msg"), "foreign");
  assert.ok(!existsSync(missing));
  assert.equal(ensureHook(repository, "commit-msg", "integrate"), "integrated");
  assert.ok(lstatSync(join(hooks, "commit-msg.own")).isSymbolicLink());
  assert.ok(!existsSync(missing));
});

test(
  "the plugin's hook is a file that git runs, also where it takes the place of one that git did not",
  { skip: process.platform === "win32" && "Windows keeps no such mode" },
  () => {
    const repository = temporaryRepository();
    const file = join(repository, ".git", "hooks", "pre-push");
    mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
    writeFileSync(file, "#!/bin/sh\nexit 0\n", { mode: 0o644 });
    assert.equal(ensureHook(repository, "pre-push", "replace"), "replaced");
    // The owner's bit: the others are the machine's to grant or withhold (its umask).
    assert.equal(statSync(file).mode & 0o100, 0o100);

    // And where an older text of the plugin's own lost its mode.
    writeFileSync(file, `${readFileSync(file, "utf8")}# an older text\n`);
    chmodSync(file, 0o644);
    assert.equal(ensureHook(repository, "pre-push"), "updated");
    // The owner's bit: the others are the machine's to grant or withhold (its umask).
    assert.equal(statSync(file).mode & 0o100, 0o100);

    // And where the text is the plugin's of today, and the mode is not: a copy of the folder can lose it.
    chmodSync(file, 0o644);
    assert.equal(ensureHook(repository, "pre-push"), "updated");
    // The owner's bit: the others are the machine's to grant or withhold (its umask).
    assert.equal(statSync(file).mode & 0o100, 0o100);
    assert.equal(ensureHook(repository, "pre-push"), "current");
  },
);

test("a repository that keeps its hooks elsewhere is left as it is", () => {
  const repository = temporaryRepository();
  mustGit(repository, "config", "core.hooksPath", ".husky");
  assert.equal(ensureHook(repository, "pre-push"), "hooks-path");
});

test("a folder that is no repository is said to be none", () => {
  assert.equal(ensureHook(temporaryFolder(), "pre-push"), "not-a-repository");
});

/** A repository with the commit check and one commit. */
function checkedRepository(): string {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  mustGit(repository, "commit", "--allow-empty", "--message", "chore: start");
  return repository;
}

function commit(repository: string, ...message: string[]): { ok: boolean; output: string } {
  return tryGit(repository, "commit", "--allow-empty", ...message.flatMap((part) => ["--message", part]));
}

test("a commit in the form of Conventional Commits passes", () => {
  const repository = checkedRepository();
  for (const subject of [
    "feat(login): add the form",
    "fix: read a profile that names no branch",
    "feat(api)!: drop the old route",
    "docs(work): close 0007-count-notes",
    "chore(deps): bump pnpm to 12.25.1",
    "fix: x",
  ]) {
    assert.ok(commit(repository, subject, "A body, With Anything in it.").ok, subject);
  }
});

test("a commit in another form is refused, with the form that is asked", () => {
  const repository = checkedRepository();
  for (const subject of [
    "add the form",
    "Feat: add the form",
    "feature: add the form",
    "feat(login) add the form",
    "feat(login):add the form",
    "feat(): add the form",
    "feat(login): Add the form",
    "feat(login): add the form.",
  ]) {
    const refused = commit(repository, subject);
    assert.equal(refused.ok, false, subject);
    assert.match(refused.output, /not in the form of Conventional Commits/);
    assert.ok(refused.output.includes(`  ${subject}\n`), subject);
  }
  assert.equal(mustGit(repository, "rev-list", "--count", "HEAD"), "1");
});

test("what git writes by itself passes: a merge, a revert, a fixup", () => {
  const repository = checkedRepository();
  mustGit(repository, "switch", "--create", "work");
  mustGit(repository, "commit", "--allow-empty", "--message", "feat: add a thing");
  mustGit(repository, "switch", "main");
  assert.ok(tryGit(repository, "merge", "--no-ff", "--no-edit", "work").ok);
  assert.match(mustGit(repository, "log", "-1", "--format=%s"), /^Merge branch 'work'/);
  commitFile(repository, "first.txt", "one\n");
  assert.ok(tryGit(repository, "revert", "--no-edit", "HEAD").ok);
  assert.ok(tryGit(repository, "commit", "--allow-empty", "--fixup", "HEAD").ok);
});

test("the commit check is placed beside the guard, each known by its own line", () => {
  const repository = temporaryRepository();
  assert.equal(ensureHook(repository, "pre-push"), "placed");
  assert.equal(ensureHook(repository, "commit-msg"), "placed");
  assert.equal(ensureHook(repository, "commit-msg"), "current");
  const file = join(repository, ".git", "hooks", "commit-msg");
  writeFileSync(file, readFileSync(join(repository, ".git", "hooks", "pre-push"), "utf8"));
  assert.equal(ensureHook(repository, "commit-msg"), "foreign");
});

/** A repository with the secret check, one commit, and a file that holds a made-up token and is not staged yet. */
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
  // The folders of the PATH but for those that hold gitleaks, under the name that the PATH has on this host.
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
