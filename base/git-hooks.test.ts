import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { withGitleaks } from "../modules/security/testing.ts";
import { ensureHook, type FoundHook, hooksFolder, hookTemplate } from "./git-hooks.ts";
import { mustGit, tryGit } from "./git.ts";
import { spawn, spawnSync } from "./programs.ts";
import {
  commitFile,
  isolateGit,
  madeUpToken,
  noRefusal,
  refusingNewFiles,
  temporaryFolder,
  temporaryRepository,
} from "./testing.ts";
import { once } from "node:events";
import { test } from "node:test";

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

test("a hook's file is read for its start alone where it is large, and one that is no file is not read", () => {
  const repository = temporaryRepository();
  const hooks = join(repository, ".git", "hooks");
  const file = join(hooks, "pre-push");
  mkdirSync(hooks, { recursive: true });
  // One byte past what is read: the plugin's line, past it, is not seen.
  const large = `#!/bin/sh\n${"#".repeat(64 * 1024 - 10)}\n# honsha:pre-push\n`;
  writeFileSync(file, large);
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(file, "utf8"), large);
  // The plugin's line at its start is seen, and the plugin's text takes the place of the large one.
  writeFileSync(file, `#!/bin/sh\n# honsha:pre-push\n${"#".repeat(64 * 1024)}\n`);
  assert.equal(ensureHook(repository, "pre-push"), "updated");
  assert.equal(readFileSync(file, "utf8"), readFileSync(hookTemplate("pre-push"), "utf8"));
  // A folder of the hook's name is left as it is, whatever the person chose: neither taken away nor kept as theirs.
  mkdirSync(join(hooks, "commit-msg"));
  writeFileSync(join(hooks, "commit-msg", "inside"), "theirs\n");
  for (const own of [undefined, "replace", "integrate"] as const) {
    assert.equal(ensureHook(repository, "commit-msg", own), "foreign-unmoved");
  }
  assert.equal(readFileSync(join(hooks, "commit-msg", "inside"), "utf8"), "theirs\n");
  assert.ok(!existsSync(join(hooks, "commit-msg.own")));
  // The line that the read cuts is no line: the plugin's own, at its start, is not seen there.
  const cut = `#!/bin/sh\n${"#".repeat(64 * 1024 - 28)}\n# honsha:pre-push and the rest of a longer line\n`;
  writeFileSync(file, cut);
  assert.equal(ensureHook(repository, "pre-push"), "foreign");
  assert.equal(readFileSync(file, "utf8"), cut);
});

test(
  "a FIFO of a hook's name is not waited on, in .git/hooks or where git looks elsewhere",
  { skip: process.platform === "win32" && "Windows makes no FIFO" },
  () => {
    const repository = temporaryRepository();
    const hooks = join(repository, ".git", "hooks");
    mkdirSync(hooks, { recursive: true });
    assert.equal(spawnSync("mkfifo", [join(hooks, "pre-push")]).status, 0);
    // Opened so that it waits for a writer, the FIFO would hold the test until it times out.
    assert.equal(ensureHook(repository, "pre-push", "integrate"), "foreign-unmoved");
    assert.ok(!existsSync(join(hooks, "pre-push.own")));
    const other = elsewhere();
    mkdirSync(join(other, ".githooks"));
    assert.equal(spawnSync("mkfifo", [join(other, ".githooks", "commit-msg")]).status, 0);
    assert.equal(ensureHook(other, "commit-msg"), "elsewhere-own");
  },
);

test(
  "where the folder of the hooks cannot be searched, what stands there is not known, and nothing stops",
  {
    skip:
      (process.platform === "win32" && "Windows keeps no such mode") ||
      (process.getuid?.() === 0 && "root searches any folder"),
  },
  () => {
    const repository = elsewhere();
    const folder = join(repository, ".githooks");
    mkdirSync(folder);
    chmodSync(folder, 0o600);
    try {
      assert.equal(ensureHook(repository, "commit-msg", "replace"), "elsewhere-unread");
    } finally {
      chmodSync(folder, 0o755);
    }
    // A file that cannot be opened is not known either, there; in .git/hooks it is the repository's own.
    const file = join(folder, "commit-msg");
    writeFileSync(file, TEMPLATE, { mode: 0o000 });
    assert.equal(ensureHook(repository, "commit-msg", "replace"), "elsewhere-unread");
    // In .git/hooks it is not moved, whatever the person chose.
    const plain = temporaryRepository();
    const hooks = join(plain, ".git", "hooks");
    mkdirSync(hooks, { recursive: true });
    writeFileSync(join(hooks, "pre-push"), "#!/bin/sh\nexit 0\n", { mode: 0o000 });
    for (const own of [undefined, "replace", "integrate"] as const) {
      assert.equal(ensureHook(plain, "pre-push", own), "foreign-unmoved");
    }
    assert.equal(statSync(join(hooks, "pre-push")).mode & 0o777, 0);
    assert.ok(!existsSync(join(hooks, "pre-push.own")));
  },
);

/** The drafts that the plugin writes beside a hook before it renames one: none is left where it gave up. */
const drafts = (hooks: string): string[] => readdirSync(hooks).filter((name) => name.endsWith(".honsha"));

/** An old copy of the plugin's hook: its line, and not its text of today. */
function oldCopy(repository: string, name: "pre-push" | "commit-msg"): string {
  const file = join(repository, ".git", "hooks", name);
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, `${readFileSync(hookTemplate(name), "utf8")}# an older text\n`, { mode: 0o755 });
  return file;
}

test(
  "where the hooks folder refuses a new file, nothing in it changes and nothing stops, whatever the person chose",
  { skip: noRefusal },
  () => {
    const repository = temporaryRepository();
    const file = ownHook(repository, "pre-push");
    const own = readFileSync(file, "utf8");
    const old = readFileSync(oldCopy(repository, "commit-msg"), "utf8");
    const hooks = join(repository, ".git", "hooks");
    // On Windows a file may still be taken away there: `replace` takes the person's away only once the plugin's is written.
    refusingNewFiles(hooks, () => {
      assert.equal(ensureHook(repository, "pre-push", "replace"), "foreign-unmoved");
      assert.equal(ensureHook(repository, "pre-push", "integrate"), "foreign-unmoved");
      assert.equal(ensureHook(repository, "commit-msg"), "old-held");
      assert.equal(ensureHook(repository, "pre-commit"), "unplaced");
    });
    assert.equal(readFileSync(file, "utf8"), own);
    assert.equal(readFileSync(join(hooks, "commit-msg"), "utf8"), old);
    assert.ok(!existsSync(`${file}.own`));
    assert.ok(!existsSync(join(hooks, "pre-commit")));
    assert.deepEqual(drafts(hooks), []);
  },
);

/** Has another program hold `file` open, shared for reading alone, while `act` runs: it can be read and not moved. */
async function holding(file: string, act: () => void): Promise<void> {
  const holder = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "$f = [System.IO.File]::Open($env:HELD, 'Open', 'Read', 'Read'); 'held'; [Console]::In.ReadLine() | Out-Null; $f.Close()",
    ],
    { env: { ...process.env, HELD: file }, stdio: ["pipe", "pipe", "inherit"] },
  );
  try {
    const [first] = (await once(holder.stdout, "data")) as [Buffer];
    assert.match(first.toString(), /held/);
    act();
  } finally {
    holder.stdin.end("\n");
    await once(holder, "exit");
  }
}

test(
  "a hook that another program holds open is not moved, and nothing stops",
  { skip: process.platform !== "win32" && "only Windows keeps a file from being moved while it is open" },
  async () => {
    const repository = temporaryRepository();
    const file = ownHook(repository, "pre-push");
    const own = readFileSync(file, "utf8");
    await holding(file, () => {
      assert.equal(ensureHook(repository, "pre-push", "replace"), "foreign-unmoved");
      assert.equal(ensureHook(repository, "pre-push", "integrate"), "foreign-unmoved");
    });
    assert.equal(readFileSync(file, "utf8"), own);
    assert.ok(!existsSync(`${file}.own`));
    // An old copy of the plugin's, held so, is not renewed, with no choice and with each.
    const old = oldCopy(repository, "commit-msg");
    const text = readFileSync(old, "utf8");
    await holding(old, () => {
      for (const choice of [undefined, "replace", "integrate"] as const) {
        assert.equal(ensureHook(repository, "commit-msg", choice), "old-held");
      }
    });
    assert.equal(readFileSync(old, "utf8"), text);
    assert.deepEqual(drafts(join(repository, ".git", "hooks")), []);
    assert.equal(ensureHook(repository, "commit-msg"), "updated");
  },
);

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

test("a profile that the last commit holds as a symbolic link is none to the hooks", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg"] as const) assert.equal(ensureHook(repository, name), "placed");
  // The link is written in git's own tree, as a clone would hold it: the folder needs none for it.
  writeFileSync(join(repository, "target.txt"), "../elsewhere/honsha.json");
  const blob = mustGit(repository, "hash-object", "-w", "target.txt");
  rmSync(join(repository, "target.txt"));
  mustGit(repository, "update-index", "--add", "--cacheinfo", `120000,${blob},honsha.json`);
  mustGit(repository, "commit", "--message", "Add the link");
  assert.match(mustGit(repository, "ls-tree", "HEAD", "honsha.json"), /^120000 /);
  // Neither the commit check nor the guard acts: the repository has not joined.
  const made = tryGit(repository, "commit", "--allow-empty", "--message", "Add the form");
  assert.ok(made.ok, made.output);
  mustGit(repository, "push", "origin", "main");
  mustGit(repository, "commit", "--allow-empty", "--message", "Add more");
  const push = tryGit(repository, "push", "origin", "main");
  assert.ok(push.ok, push.output);
});

test("a profile that is a symbolic link in the folder is none to the hooks, and is not read", (t) => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", remote);
  for (const name of ["pre-push", "commit-msg"] as const) assert.equal(ensureHook(repository, name), "placed");
  const outside = join(temporaryFolder(), "honsha.json");
  writeFileSync(outside, '{\n  "defaultBranch": "trunk"\n}\n');
  try {
    symlinkSync(outside, join(repository, "honsha.json"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  writeFileSync(join(repository, ".gitignore"), "honsha.json\n");
  mustGit(repository, "add", ".gitignore");
  const made = tryGit(repository, "commit", "--message", "Add the list");
  assert.ok(made.ok, made.output);
  mustGit(repository, "push", "origin", "main", "main:trunk");
  mustGit(repository, "commit", "--allow-empty", "--message", "Add more");
  const push = tryGit(repository, "push", "origin", "main", "main:trunk");
  assert.ok(push.ok, push.output);

  // Where the last commit holds the profile as a file, it is the one that counts, and the link's is still not read.
  rmSync(join(repository, "honsha.json"));
  rmSync(join(repository, ".gitignore"));
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--message", "Drop the list");
  commitFile(repository, "honsha.json", "{}\n");
  rmSync(join(repository, "honsha.json"));
  symlinkSync(outside, join(repository, "honsha.json"));
  assert.equal(tryGit(repository, "commit", "--allow-empty", "--message", "Add the form").ok, false);
  mustGit(repository, "commit", "--allow-empty", "--message", "chore: go on");
  assert.match(tryGit(repository, "push", "origin", "main").output, /a push to main is refused/);
  assert.ok(tryGit(repository, "push", "origin", "main:trunk").ok);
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

/** A repository where git looks for the hooks in the folder that `value` names. */
function elsewhere(value = ".githooks"): string {
  const repository = temporaryRepository();
  mustGit(repository, "config", "core.hooksPath", value);
  return repository;
}

/** Every file under a folder, with its text and mode: what the plugin must leave as it was. */
function filesOf(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, withFileTypes: true }).map((entry) => {
    const path = join(entry.parentPath, entry.name);
    const what = lstatSync(path);
    return `${path} ${what.mode} ${what.isFile() ? readFileSync(path, "latin1") : ""}`;
  });
}

/** The state of the commit check, found and then with the person's choice given, which changes nothing there. */
function foundElsewhere(repository: string): FoundHook {
  const folder = join(repository, ".githooks");
  const before = filesOf(folder);
  const found = ensureHook(repository, "commit-msg");
  assert.equal(ensureHook(repository, "commit-msg", "replace"), found);
  assert.equal(ensureHook(repository, "commit-msg", "integrate"), found);
  assert.deepEqual(filesOf(folder), before);
  assert.ok(!existsSync(join(repository, ".git", "hooks", "commit-msg")));
  return found;
}

const TEMPLATE = readFileSync(hookTemplate("commit-msg"), "utf8");

test("where git looks for the hooks elsewhere, the plugin writes nothing there and says what it finds", () => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  assert.equal(foundElsewhere(repository), "elsewhere-none");
  const file = join(repository, ".githooks", "commit-msg");
  writeFileSync(file, TEMPLATE, { mode: 0o755 });
  assert.equal(foundElsewhere(repository), "elsewhere-current");
  writeFileSync(file, `${TEMPLATE}# an older text\n`);
  assert.equal(foundElsewhere(repository), "elsewhere-old");
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  assert.equal(foundElsewhere(repository), "elsewhere-own");
  rmSync(file);
  mkdirSync(file);
  assert.equal(foundElsewhere(repository), "elsewhere-own");
});

test("where git looks for the hooks elsewhere, a copy with the line ends of Windows is the plugin's there alone", () => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  writeFileSync(join(repository, ".githooks", "commit-msg"), TEMPLATE.replaceAll("\n", "\r\n"), { mode: 0o755 });
  // The sh of Git for Windows runs it as it is, and sh elsewhere cannot.
  assert.equal(foundElsewhere(repository), process.platform === "win32" ? "elsewhere-current" : "elsewhere-old");
});

test("where git tracks the folder of the hooks, a copy without git's mode to run is old on every system", () => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  writeFileSync(join(repository, ".githooks", "commit-msg"), TEMPLATE, { mode: 0o755 });
  mustGit(repository, "add", ".githooks/commit-msg");
  mustGit(repository, "update-index", "--chmod=-x", ".githooks/commit-msg");
  assert.equal(foundElsewhere(repository), "elsewhere-old");
  // What the lines say to run.
  mustGit(repository, "update-index", "--chmod=+x", ".githooks/commit-msg");
  assert.equal(foundElsewhere(repository), "elsewhere-current");
});

test(
  "where git looks for the hooks elsewhere, a copy that git cannot run is old",
  { skip: process.platform === "win32" && "Windows keeps no such mode" },
  () => {
    const repository = elsewhere();
    mkdirSync(join(repository, ".githooks"));
    writeFileSync(join(repository, ".githooks", "commit-msg"), TEMPLATE, { mode: 0o644 });
    assert.equal(foundElsewhere(repository), "elsewhere-old");
  },
);

test("where git looks for the hooks elsewhere, a link there is not the plugin's, whatever it points to", (t) => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  const shared = join(repository, "shared-hook");
  writeFileSync(shared, TEMPLATE, { mode: 0o755 });
  try {
    symlinkSync(shared, join(repository, ".githooks", "commit-msg"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(foundElsewhere(repository), "elsewhere-own");
});

test("where core.hooksPath names no folder, git runs no hook from it, and the plugin writes nothing", () => {
  const file = elsewhere("a-file");
  writeFileSync(join(file, "a-file"), "not a folder\n");
  assert.equal(ensureHook(file, "commit-msg", "replace"), "elsewhere-off");
  assert.equal(readFileSync(join(file, "a-file"), "utf8"), "not a folder\n");
  const missing = elsewhere("not-here");
  assert.equal(ensureHook(missing, "commit-msg", "replace"), "elsewhere-off");
  assert.ok(!existsSync(join(missing, "not-here")));
  // An empty value names `./` to rev-parse, and git runs no hook from the top of the worktree: a copy there is no hook.
  const empty = elsewhere("");
  writeFileSync(join(empty, "commit-msg"), TEMPLATE, { mode: 0o755 });
  assert.equal(ensureHook(empty, "commit-msg", "replace"), "elsewhere-off");
  assert.ok(!existsSync(join(empty, ".git", "hooks", "commit-msg")));
  assert.equal(hooksFolder(empty), "");
  // The value is read as git holds it: ` .githooks` is not `.githooks`, where the plugin's copy stands.
  const spaced = elsewhere(" .githooks");
  mkdirSync(join(spaced, ".githooks"));
  writeFileSync(join(spaced, ".githooks", "commit-msg"), TEMPLATE, { mode: 0o755 });
  assert.equal(ensureHook(spaced, "commit-msg"), "elsewhere-off");
});

test("where git looks for the hooks through a loop of links, git runs none, and nothing stops", (t) => {
  const repository = elsewhere("loop");
  try {
    symlinkSync(join(repository, "loop"), join(repository, "loop"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(ensureHook(repository, "commit-msg"), "elsewhere-off");
});

test("the mode of a copy is read from the index by its own name, whatever the folder's name holds", () => {
  // `h[A]` read as a pattern matches `hA`, whose copy git could run where that of `h[A]` it could not.
  const repository = elsewhere("h[A]");
  for (const folder of ["h[A]", "hA"]) {
    mkdirSync(join(repository, folder));
    writeFileSync(join(repository, folder, "commit-msg"), TEMPLATE, { mode: 0o755 });
  }
  mustGit(repository, "add", "--", ":(literal)h[A]/commit-msg", "hA/commit-msg");
  mustGit(repository, "update-index", "--chmod=-x", "--", "h[A]/commit-msg");
  mustGit(repository, "update-index", "--chmod=+x", "--", "hA/commit-msg");
  assert.equal(ensureHook(repository, "commit-msg"), "elsewhere-old");
});

test("the folder where git looks for the hooks is git's, from the root, with forward slashes", () => {
  assert.equal(hooksFolder(elsewhere()), ".githooks");
  // Named with the system's own separator, it is shown with forward slashes.
  const whole = temporaryFolder();
  assert.equal(hooksFolder(elsewhere(whole)), whole.replaceAll("\\", "/"));
  // A value that holds a line end is given as it is: the lines show it as a name is shown.
  assert.equal(hooksFolder(elsewhere("hk\nok       the commit check")), "hk\nok       the commit check");
  // A space, a tab or a CR at either end is the value's own: git looks in the folder that holds it.
  assert.equal(hooksFolder(elsewhere(" hk\t")), " hk\t");
  assert.equal(hooksFolder(elsewhere("hk\r")), "hk\r");
  // A CR alone is a value, not an empty one.
  assert.equal(hooksFolder(elsewhere("\r")), "\r");
});

test("a value that ends with a CR names another folder than the one without it, where git finds no hook", () => {
  const repository = elsewhere("hk\r");
  mkdirSync(join(repository, "hk"));
  writeFileSync(join(repository, "hk", "commit-msg"), TEMPLATE, { mode: 0o755 });
  assert.equal(ensureHook(repository, "commit-msg"), "elsewhere-off");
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

test("a secret in a file that the attributes keep out of a diff is refused", withGitleaks, () => {
  const { repository } = scannedRepository();
  writeFileSync(join(repository, ".gitattributes"), "*.js -diff\n");
  mustGit(repository, "add", ".gitattributes", "settings.js");
  const refused = tryGit(repository, "commit", "--message", "feat: add the settings");
  assert.equal(refused.ok, false);
  assert.match(refused.output, /honsha: gitleaks found a secret in what this commit would add/);
});

test(
  "where git is too old to pass over the attributes, the secret check says so and lets the commit through",
  withGitleaks,
  () => {
    const { repository } = scannedRepository();
    writeFileSync(join(repository, "second.txt"), "two\n");
    mustGit(repository, "add", "second.txt");
    // Git puts its own programs before the PATH's for a hook: this one stands before them there, and knows no option
    // of a later version.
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
