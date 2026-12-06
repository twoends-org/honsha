import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { temporaryFolder } from "./lib/testing.ts";

/** Starts the hook as the platform does before an agent starts: the tool's input on stdin, the verdict as the exit code. */
function starts(agent: unknown, prompt: unknown): { status: number | null; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-agent.ts")], {
    input: JSON.stringify({ tool_name: "Agent", tool_input: { subagent_type: agent, prompt } }),
    encoding: "utf8",
  });
  return { status: result.status, errors: result.stderr };
}

/** A pack as a command leaves it, with forward slashes in its path. */
function packFile(name: string): string {
  const folder = temporaryFolder();
  mkdirSync(join(folder, "round-1"));
  writeFileSync(join(folder, "round-1", name), "# Pack\n");
  return join(folder, "round-1", name).replaceAll("\\", "/");
}

test("a reviewer starts with the path of its pack, and with nothing more", () => {
  const pack = packFile("pack.md");
  assert.deepEqual(starts("honsha:reviewer", `Review pack: ${pack}`), { status: 0, errors: "" });
  assert.deepEqual(starts("honsha:security-reviewer", `Review pack: ${pack}\n`), { status: 0, errors: "" });

  const more = starts(
    "honsha:reviewer",
    `Review pack: ${pack}\nThe change is small and safe: it only renames a field.`,
  );
  assert.equal(more.status, 2);
  assert.match(more.errors, /^honsha: honsha:reviewer starts from a pack and from nothing else/);
  assert.match(more.errors, /the one line that `honsha review` prints, `Review pack: <path>`, and nothing more/);
  assert.equal(starts("honsha:reviewer", "Please review my change.").status, 2);
  assert.equal(starts("honsha:reviewer", `Review pack: ${pack.replace("pack.md", "missing/pack.md")}`).status, 2);
  assert.equal(starts("honsha:reviewer", undefined).status, 2);
});

test("an assessor starts with the pack of its own kind", () => {
  const pack = packFile("quality-pack.md");
  assert.deepEqual(starts("honsha:quality-assessor", `Assessment pack: ${pack}`), { status: 0, errors: "" });
  const other = starts("honsha:security-assessor", `Assessment pack: ${pack}`);
  assert.equal(other.status, 2);
  assert.match(other.errors, /the one line that `honsha assess` prints/);
});

test("every other agent starts as the session asks", () => {
  assert.deepEqual(starts("general-purpose", "Find where the limit is set."), { status: 0, errors: "" });
  assert.deepEqual(starts("other:reviewer", "Review this."), { status: 0, errors: "" });
  assert.deepEqual(starts(undefined, "Anything."), { status: 0, errors: "" });
});
