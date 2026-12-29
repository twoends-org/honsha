import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { spawnSync } from "../../base/programs.ts";
import { temporaryFolder } from "../../base/testing.ts";
import { ADDED, writeAdded } from "./passed-over.ts";

test("what the patches add is written whole, however long a line or a patch is, and each file by its name", () => {
  const folder = temporaryFolder();
  const patches = join(folder, "patches");
  const lines = ["one", "x".repeat(3_000_000), ...Array.from({ length: 200_000 }, (_, at) => `line ${at}`)];
  const patch = (file: string): string =>
    `diff --git a b\n--- a\n+++ ${file}\n@@ -1 +1,${lines.length} @@\n-gone\n${lines.map((line) => `+${line}\n`).join("")}`;
  const first = [patch("b/a.js"), patch(String.raw`"b/a\tb\303\240/yarn.lock"`)].join("");
  const second = ["b/a b.svg\t", "b/venv/lib/a\u2028b/\u00e0 b.tf\t", "b/a.\u2028dll", "b/a.zip"].map(patch).join("");
  writeFileSync(patches, `commit abc\n\n${first}commit def\n\n${second}`);
  const { files, streams } = writeAdded(patches, folder, () => []);
  assert.deepEqual(files, [
    { file: "a\tb\u00e0/yarn.lock", commit: "abc" },
    { file: "a b.svg", commit: "def" },
    { file: "venv/lib/a\u2028b/\u00e0 b.tf", commit: "def" },
    { file: "a.\u2028dll", commit: "def" },
    { file: "a.zip", commit: "def" },
  ]);
  const text = lines.map((line) => `${line}\n`).join("");
  const names = ["1-yarn.lock", "2", "3-__b.tf", "4", "5"];
  assert.equal(streams.length, 1);
  const written = readFileSync(streams[0] ?? "", "utf8");
  const [, end] = /^data <<(.+)$/m.exec(written) ?? [];
  const texts = names.map((name) => `M 100644 inline ${name}\ndata <<${end}\n${text}${end}\n`).join("");
  const begun = `commit refs/heads/${ADDED}/0\ncommitter honsha <> 0 +0000\ndata 0\n`;
  assert.ok(written === `${begun}${texts}`);
});

function writeInLittleMemory(added: string, atOnce?: number): void {
  const folder = temporaryFolder();
  const header = "commit abc\n\ndiff --git a b\n--- a\n+++ b/a.svg\n@@ -0,0 +1 @@\n";
  writeFileSync(join(folder, "patches"), `${header}${added}`);
  const module = pathToFileURL(join(import.meta.dirname, "passed-over.ts")).href;
  const write = `import { writeAdded } from "${module}";\nwriteAdded("patches", ".", () => [], ${atOnce});`;
  const args = ["--max-old-space-size=64", "--input-type=module", "--eval", write];
  const { status, stderr } = spawnSync(process.execPath, args, { cwd: folder, encoding: "utf8", timeout: 60_000 });
  assert.equal(status, 0, stderr);
}

test("a text of millions of lines takes little memory", () => {
  writeInLittleMemory("+\n".repeat(3_000_000));
});

test("a line far longer than what is read at once takes little time", () => {
  writeInLittleMemory(`+${"x".repeat(16_000_000)}\n`, 128);
  writeInLittleMemory(`+${"aa\0".repeat(5_000_000)}\n`);
});
