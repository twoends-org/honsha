import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { join } from "node:path";
import { test } from "node:test";
import { drafts, elsewhere, foundElsewhere, guardedClone, oldCopy, ownHook, TEMPLATE } from "./git-hooks-testing.ts";
import { ensureHook } from "./git-hooks.ts";
import { mustGit, tryGit } from "./git.ts";
import { spawn } from "./programs.ts";
import { commitFile, isolateGit, noRefusal, refusingNewFiles, temporaryRepository } from "./testing.ts";

isolateGit();

test("a later push to the default branch is refused", () => {
  const clone = guardedClone();
  mustGit(clone, "push", "origin", "main");
  commitFile(clone, "second.txt", "two\n");
  const push = tryGit(clone, "push", "origin", "main");
  assert.equal(push.ok, false);
  assert.match(push.output, /a push to main is refused/);
});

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

test("where git looks for the hooks elsewhere, a copy with the line ends of Windows is the plugin's there alone", () => {
  const repository = elsewhere();
  mkdirSync(join(repository, ".githooks"));
  writeFileSync(join(repository, ".githooks", "commit-msg"), TEMPLATE.replaceAll("\n", "\r\n"), { mode: 0o755 });
  // The sh of Git for Windows runs it as it is, and sh elsewhere cannot.
  assert.equal(foundElsewhere(repository), process.platform === "win32" ? "elsewhere-current" : "elsewhere-own");
});
