import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { keepChecks } from "./slow.ts";

isolateGit();

const MINUTE = 60_000;

/** A project, with what a run of its checks says there. */
function project() {
  const repository = joinedProject();
  const run = { key: "verify" as const, commands: ["pnpm test"], passed: true, reused: false };
  return {
    file: join(repository, ".git", "honsha", "times.jsonl"),
    ran(took: number, more: Partial<typeof run> = {}): string[] {
      const lines: string[] = [];
      keepChecks(repository, { ...run, took, ...more }, (line) => lines.push(line));
      return lines;
    },
  };
}

test("checks that take more than three minutes are said to be slow, and to stop nothing", () => {
  const { ran } = project();
  assert.deepEqual(ran(3 * MINUTE), []);
  const [slow = "", ...more] = ran(3 * MINUTE + 1000);
  assert.deepEqual(more, []);
  assert.match(
    slow,
    /^slow {5}`verify` took 3m 1s, more than 3 minutes\. Look for the cause, and at the end of this work/,
  );
  assert.match(slow, /It stops nothing, and nothing is changed for it without their yes\.$/);
  // One that failed took its time too; what passed before took none now.
  assert.equal(ran(4 * MINUTE, { passed: false }).length, 1);
  assert.deepEqual(ran(4 * MINUTE, { reused: true }), []);
});

test("checks that take more than twice their usual time are said to be slow, once three runs say what is usual", () => {
  const { ran, file } = project();
  ran(20_000);
  // On another system, by other commands, failed or taken from before: none says what is usual here.
  writeFileSync(file, readFileSync(file, "utf8").replace(/"platform":"[^"]*"/, '"platform":"plan9 mips"'));
  ran(20_000, { commands: ["pnpm lint"] });
  ran(20_000, { passed: false });
  ran(20_000, { reused: true });
  ran(20_000);
  ran(22_000);
  assert.deepEqual(ran(100_000), []);
  // The usual is the one in the middle, which a slow run does not move.
  assert.deepEqual(ran(44_000), []);
  assert.match(ran(75_000).join("\n"), /^slow {5}`verify` took 1m 15s, more than twice the 22s that is usual\./);
});

test("what takes ten seconds at most is slow for nobody, whatever is usual", () => {
  const { ran } = project();
  for (const took of [1000, 1000, 1000]) ran(took);
  assert.deepEqual(ran(10_000), []);
  assert.equal(ran(10_001).length, 1);
});

test("checks whose time cannot be kept are said to be slow all the same", () => {
  const { ran, file } = project();
  ran(1);
  rmSync(file);
  mkdirSync(file);
  assert.match(ran(4 * MINUTE).join("\n"), /^warning .*\nslow /);
});
