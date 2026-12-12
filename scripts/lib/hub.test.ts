import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HUB_FILE, isFolder, parseHub, readHub, writeHub } from "./hub.ts";
import { temporaryFolder } from "./testing.ts";

test("the file names one folder by its whole path, and nothing else", () => {
  const folder = temporaryFolder();
  assert.equal(parseHub(JSON.stringify({ folder })), folder);
  assert.throws(() => parseHub(`folder = ${folder}`), /hub\.json is not JSON/);
  assert.throws(
    () => parseHub(JSON.stringify([folder])),
    /hub\.json must hold one JSON object, with the hub's `folder`/,
  );
  assert.throws(
    () => parseHub(JSON.stringify({ folder, lessons: "lessons" })),
    /hub\.json holds "lessons", and it holds `folder` alone/,
  );
  // A key beside the folder is repeated only as a plain word of 40 signs at most, as the profile names one.
  assert.throws(() => parseHub(JSON.stringify({ folder, ["k".repeat(41)]: 1 })), {
    message: "hub.json holds a key whose name is no plain word, and it holds `folder` alone",
  });
  assert.throws(() => parseHub(JSON.stringify({ folder, "push\nnow": 1 })), {
    message: "hub.json holds a key whose name is no plain word, and it holds `folder` alone",
  });
  assert.throws(() => parseHub(JSON.stringify({ folder, ["k".repeat(40)]: 1 })), {
    message: `hub.json holds "${"k".repeat(40)}", and it holds \`folder\` alone`,
  });
  // On Windows a path that names no drive is read from the drive of where a command runs.
  const driveless = process.platform === "win32" ? [{ folder: "/hub" }, { folder: "\\hub" }] : [];
  const wrongs = [{}, { folder: "" }, { folder: 5 }, { folder: null }, { folder: "hub" }, { folder: "./hub" }];
  for (const wrong of [...wrongs, ...driveless]) {
    assert.throws(
      () => parseHub(JSON.stringify(wrong)),
      /hub\.json: `folder` must be the whole path of a folder/,
      JSON.stringify(wrong),
    );
  }
});

test("what is written is read back, in a folder that is made, and a home without the file names no hub", () => {
  const home = join(temporaryFolder(), ".honsha");
  const folder = temporaryFolder();
  assert.equal(readHub(home), null);
  assert.ok(!existsSync(home), "reading wrote something");

  writeHub(home, folder);
  assert.deepEqual(JSON.parse(readFileSync(join(home, HUB_FILE), "utf8")), { folder });
  assert.equal(readHub(home), folder);

  const other = temporaryFolder();
  writeHub(home, other);
  assert.equal(readHub(home), other);
});

test("a folder is what is there and is a folder: a file and what is nowhere are not", () => {
  const folder = temporaryFolder();
  const file = join(folder, "hub");
  writeFileSync(file, "");
  assert.ok(isFolder(folder));
  assert.ok(!isFolder(file));
  assert.ok(!isFolder(join(file, "below")));
  assert.ok(!isFolder(join(folder, "nowhere")));
});
