import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isFolder, kindIn } from "./files.ts";
import { temporaryFolder } from "./testing.ts";

test("a folder is what is there and is a folder: a file and what is nowhere are not", () => {
  const folder = temporaryFolder();
  const file = join(folder, "one");
  writeFileSync(file, "");
  assert.ok(isFolder(folder));
  assert.ok(!isFolder(file));
  assert.ok(!isFolder(join(file, "below")));
  assert.ok(!isFolder(join(folder, "nowhere")));
});

test("inside a folder a path is a file or a folder where no name on its way is a link, and nothing where it is not there or outside", () => {
  const folder = temporaryFolder();
  mkdirSync(join(folder, "docs", "lessons"), { recursive: true });
  writeFileSync(join(folder, "docs", "lessons", "git.md"), "");
  assert.equal(kindIn(folder, "docs/lessons/git.md"), "file");
  assert.equal(kindIn(folder, join("docs", "lessons", "git.md")), "file");
  // A whole path that lies in the folder is read as its way from the folder.
  assert.equal(kindIn(folder, join(folder, "docs", "lessons")), "folder");
  assert.equal(kindIn(folder, "docs"), "folder");
  assert.equal(kindIn(folder, "docs/lessons/none.md"), null);
  assert.equal(kindIn(folder, "docs/lessons/git.md/below"), null);
  // The folder itself, and what lies outside it, are no part of it.
  assert.equal(kindIn(folder, ""), null);
  assert.equal(kindIn(join(folder, "docs", "lessons"), ".."), null);
  assert.equal(kindIn(join(folder, "docs", "lessons"), "../../docs/lessons/git.md"), "file");
  assert.equal(kindIn(join(folder, "docs"), join(folder, "other")), null);
});

test("inside a folder a link, and what lies behind one, is a link: none is followed, wherever it leads", () => {
  const folder = temporaryFolder();
  const outside = temporaryFolder();
  mkdirSync(join(outside, "lessons"));
  writeFileSync(join(outside, "lessons", "git.md"), "");
  mkdirSync(join(folder, "docs"));
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(join(outside, "lessons"), join(folder, "docs", "lessons"), "junction");
  assert.equal(kindIn(folder, "docs/lessons"), "link");
  assert.equal(kindIn(folder, "docs/lessons/git.md"), "link");
  assert.equal(kindIn(folder, "docs/lessons/none.md"), "link");
  // One that leads back into the folder is not followed either.
  symlinkSync(join(folder, "docs"), join(folder, "inside"), "junction");
  assert.equal(kindIn(folder, "inside"), "link");
  // The folder itself may lie behind a link: it is the person's to place.
  symlinkSync(folder, join(outside, "project"), "junction");
  assert.equal(kindIn(join(outside, "project"), "docs"), "folder");
  assert.ok(isFolder(join(folder, "docs", "lessons")));
});

test("inside a folder a link to a file is a link, and one that leads nowhere too", (t) => {
  const folder = temporaryFolder();
  const outside = join(temporaryFolder(), "secret.md");
  writeFileSync(outside, "");
  try {
    symlinkSync(outside, join(folder, "assessment.md"), "file");
    symlinkSync(join(folder, "nowhere.md"), join(folder, "broken.md"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(kindIn(folder, "assessment.md"), "link");
  assert.equal(kindIn(folder, "broken.md"), "link");
});
