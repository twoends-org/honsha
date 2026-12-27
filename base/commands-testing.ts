// What the tests of a command that hangs share: a program that does, and how long to wait for what it is to do.

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setInterval as every } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { PLUGIN_ROOT } from "./paths.ts";
import { temporaryFolder } from "./testing.ts";

/** The address of `programs.ts`, quoted, for the scripts that these tests write. */
export const PROGRAMS = JSON.stringify(pathToFileURL(join(PLUGIN_ROOT, "base", "programs.ts")).href);

/** The program hangs in another that it starts, which writes its process id in `file`. */
export function hanging(): { command: string; file: string } {
  const folder = temporaryFolder();
  const program = join(folder, "hang.mjs").replaceAll("\\", "/");
  const file = join(folder, "pid");
  writeFileSync(
    program,
    `import { spawnSync } from ${PROGRAMS};
import { renameSync, writeFileSync } from "node:fs";
if (process.argv[2] === "in") {
  writeFileSync(${JSON.stringify(`${file}.new`)}, String(process.pid));
  renameSync(${JSON.stringify(`${file}.new`)}, ${JSON.stringify(file)});
  setInterval(() => {}, 1000);
} else spawnSync(process.execPath, [import.meta.filename, "in"]);
`,
  );
  return { command: `node "${program}"`, file };
}

/** The limit leaves time to a slow machine. */
export async function until(isSo: () => boolean, what: string): Promise<void> {
  const began = Date.now();
  for await (const _ of every(100)) {
    if (isSo()) return;
    assert.ok(Date.now() - began < 20_000, what);
  }
}
