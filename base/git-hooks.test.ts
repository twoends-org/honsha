import assert from "node:assert/strict";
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
import { join } from "node:path";
import { TEMPLATE, elsewhere, foundElsewhere, joinedRepository, ownHook, ran } from "./git-hooks-testing.ts";
import { ensureHook, hooksFolder, hookTemplate } from "./git-hooks.ts";
import { mustGit, tryGit } from "./git.ts";
import { spawnSync } from "./programs.ts";
import { temporaryOrigin, commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

isolateGit();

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
      assert.equal(ensureHook(repository, "commit-msg", "replace"), "elsewhere-own");
    } finally {
      chmodSync(folder, 0o755);
    }
    // A file that cannot be opened is not known either, there; in .git/hooks it is the repository's own.
    const file = join(folder, "commit-msg");
    writeFileSync(file, TEMPLATE, { mode: 0o000 });
    assert.equal(ensureHook(repository, "commit-msg", "replace"), "elsewhere-own");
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
  const remote = temporaryOrigin();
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

test("where git looks for the hooks elsewhere, the plugin writes nothing there and says what it finds", () => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  assert.equal(foundElsewhere(repository), "elsewhere-none");
  const file = join(repository, ".githooks", "commit-msg");
  writeFileSync(file, TEMPLATE, { mode: 0o755 });
  assert.equal(foundElsewhere(repository), "elsewhere-current");
  writeFileSync(file, `${TEMPLATE}# an older text\n`);
  assert.equal(foundElsewhere(repository), "elsewhere-own");
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  assert.equal(foundElsewhere(repository), "elsewhere-own");
  rmSync(file);
  mkdirSync(file);
  assert.equal(foundElsewhere(repository), "elsewhere-own");
});

test(
  "where git looks for the hooks elsewhere, a copy that git cannot run is not taken for the plugin's",
  { skip: process.platform === "win32" && "Windows keeps no such mode" },
  () => {
    const repository = elsewhere();
    mkdirSync(join(repository, ".githooks"));
    writeFileSync(join(repository, ".githooks", "commit-msg"), TEMPLATE, { mode: 0o644 });
    assert.equal(foundElsewhere(repository), "elsewhere-own");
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
  assert.equal(ensureHook(file, "commit-msg", "replace"), "elsewhere-none");
  assert.equal(readFileSync(join(file, "a-file"), "utf8"), "not a folder\n");
  const missing = elsewhere("not-here");
  assert.equal(ensureHook(missing, "commit-msg", "replace"), "elsewhere-none");
  assert.ok(!existsSync(join(missing, "not-here")));
  // An empty value names `./` to rev-parse, and git runs no hook from the top of the worktree: a copy there is no hook.
  const empty = elsewhere("");
  writeFileSync(join(empty, "commit-msg"), TEMPLATE, { mode: 0o755 });
  assert.equal(ensureHook(empty, "commit-msg", "replace"), "elsewhere-none");
  assert.ok(!existsSync(join(empty, ".git", "hooks", "commit-msg")));
  assert.equal(hooksFolder(empty), "");
  // The value is read as git holds it: ` .githooks` is not `.githooks`, where the plugin's copy stands.
  const spaced = elsewhere(" .githooks");
  mkdirSync(join(spaced, ".githooks"));
  writeFileSync(join(spaced, ".githooks", "commit-msg"), TEMPLATE, { mode: 0o755 });
  assert.equal(ensureHook(spaced, "commit-msg"), "elsewhere-none");
});

test("where git looks for the hooks through a loop of links, git runs none, and nothing stops", (t) => {
  const repository = elsewhere("loop");
  try {
    symlinkSync(join(repository, "loop"), join(repository, "loop"));
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(ensureHook(repository, "commit-msg"), "elsewhere-none");
});

test("where git tracks a copy, it is the plugin's only where every clone can run it, by its own name in the index", () => {
  // `[A]` is a pattern to git, which `hA` matches: the index of the one folder says nothing of the other.
  const repository = elsewhere("h[A]");
  const other = join("hA", "commit-msg");
  const copy = join("h[A]", "commit-msg");
  for (const each of [copy, other]) {
    mkdirSync(join(repository, each, ".."));
    writeFileSync(join(repository, each), TEMPLATE, { mode: 0o755 });
  }
  mustGit(repository, "--literal-pathspecs", "add", "--", other);
  mustGit(repository, "update-index", "--chmod=-x", "--", "hA/commit-msg");
  assert.equal(foundElsewhere(repository), "elsewhere-current");
  mustGit(repository, "--literal-pathspecs", "add", "--", copy);
  mustGit(repository, "update-index", "--chmod=-x", "--", "h[A]/commit-msg");
  assert.equal(foundElsewhere(repository), "elsewhere-own");
  mustGit(repository, "update-index", "--chmod=+x", "--", "h[A]/commit-msg");
  assert.equal(foundElsewhere(repository), "elsewhere-current");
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
  assert.equal(ensureHook(repository, "commit-msg"), "elsewhere-none");
});

test("a folder that is no repository is said to be none", () => {
  assert.equal(ensureHook(temporaryFolder(), "pre-push"), "not-a-repository");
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
