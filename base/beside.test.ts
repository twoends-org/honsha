import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type Beside, besideOf } from "./beside.ts";
import { spawner } from "./host.ts";
import { isThere } from "./programs.ts";
import { temporaryFolder } from "./testing.ts";
import { slashes } from "./text.ts";

const PLENTY = 20_000;

/** Node.js, which runs the script that it is given. */
const node = (env: NodeJS.ProcessEnv = {}): Beside =>
  besideOf({ command: [process.execPath, "-e"], cwd: process.cwd(), env: { ...process.env, ...env } });

function ended(beside: Beside, count: number): Map<number, { status: number | null; stdout: string }> {
  const all = new Map<number, { status: number | null; stdout: string }>();
  for (let at = 0; at < count; at++) {
    const next = beside.next(PLENTY) ?? assert.fail("none ended");
    all.set(next.id, next.ended);
  }
  return all;
}

test("two programs run at the same time, and each gives what it printed under its own number", () => {
  const beside = node({ TOLD: "told" });
  // Each ends only once the other listens, so that one after the other would never end.
  const meets = (own: string, other: string): string => `
    const { existsSync, writeFileSync } = require("node:fs");
    writeFileSync(${JSON.stringify(own)}, "");
    const looks = setInterval(() => {
      if (!existsSync(${JSON.stringify(other)})) return;
      clearInterval(looks);
      console.log(process.env.TOLD, ${JSON.stringify(own.at(-1))});
    }, 10);`;
  const [one, two] = [`${slashes(temporaryFolder())}/1`, `${slashes(temporaryFolder())}/2`];
  try {
    beside.start(7, [meets(one, two)], PLENTY);
    beside.start(8, [meets(two, one)], PLENTY);
    const all = ended(beside, 2);
    assert.deepEqual([all.get(7)?.stdout, all.get(8)?.stdout], ["told 1\n", "told 2\n"]);
  } finally {
    beside.close();
  }
});

test("a program that fails, one that prints an error and one that is not there are told as when each is waited for alone", () => {
  const scripts = [
    "process.exitCode = 3; console.log('out'); console.error('err')",
    "process.stdin.on('end', () => console.log('end')).resume()",
  ];
  const beside = node();
  const alone = spawner([process.execPath, "-e"], process.cwd());
  try {
    scripts.forEach((script, at) => beside.start(at, [script], PLENTY));
    const all = ended(beside, 2);
    for (const [at, script] of scripts.entries()) {
      const { status, stdout, stderr } = alone([script], PLENTY);
      assert.deepEqual(all.get(at), { status, stdout, stderr });
    }
  } finally {
    beside.close();
  }
  const missing = besideOf({ command: ["honsha-has-no-such-program"], cwd: process.cwd(), env: process.env });
  try {
    missing.start(0, [], PLENTY);
    const { error, status } = missing.next(PLENTY)?.ended ?? assert.fail("it was not told");
    assert.deepEqual([(error as NodeJS.ErrnoException).code, status], ["ENOENT", null]);
    assert.match(error?.message ?? "", /ENOENT/);
  } finally {
    missing.close();
  }
});

test("a program that takes longer than its limit is ended, and is said to be late", () => {
  const beside = node();
  const pidFile = `${slashes(temporaryFolder())}/pid`;
  const script = `require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`;
  try {
    beside.start(0, [script], 1500);
    assert.equal(beside.next(50), null);
    const late = beside.next(PLENTY) ?? assert.fail("it was not told");
    assert.equal((late.ended.error as NodeJS.ErrnoException).code, "ETIMEDOUT");
    assert.equal(isThere(Number(readFileSync(pidFile, "utf8"))), false);
  } finally {
    beside.close();
  }
});
