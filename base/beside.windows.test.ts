import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { type Beside, besideOf } from "./beside.ts";
import { spawner } from "./host.ts";
import { isThere, pause } from "./programs.ts";
import { temporaryFolder } from "./testing.ts";
import { slashes } from "./text.ts";

const PLENTY = 20_000;

/** Node.js, which runs the script that it is given. */
const node = (env: NodeJS.ProcessEnv = {}): Beside =>
  besideOf({ command: [process.execPath, "-e"], cwd: process.cwd(), env: { ...process.env, ...env } });

const codeOf = (error: Error | undefined): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

function allOf(beside: Beside, count: number): Map<number, { status: number | null; stdout: string }> {
  const all = new Map<number, { status: number | null; stdout: string }>();
  for (let at = 0; at < count; at++) {
    const next = beside.next(PLENTY) ?? assert.fail("none ended");
    all.set(next.id, next.ended);
  }
  return all;
}

/** Each ends only once the other runs, so that one after the other would never end. */
const meets = (own: string, other: string): string => `
  const { existsSync, writeFileSync } = require("node:fs");
  writeFileSync(${JSON.stringify(own)}, "");
  const looks = setInterval(() => {
    if (!existsSync(${JSON.stringify(other)})) return;
    clearInterval(looks);
    console.log(process.env.TOLD, ${JSON.stringify(own.at(-1))});
  }, 10);`;

test("two programs run at the same time, and each gives what it printed under its own number", () => {
  const beside = node({ TOLD: "told" });
  const [one, two] = [`${slashes(temporaryFolder())}/1`, `${slashes(temporaryFolder())}/2`];
  try {
    beside.start(7, [meets(one, two)], PLENTY);
    beside.start(8, [meets(two, one)], PLENTY);
    const all = allOf(beside, 2);
    assert.deepEqual([all.get(7)?.stdout, all.get(8)?.stdout], ["told 1\n", "told 2\n"]);
  } finally {
    beside.close();
  }
});

test("a program that fails, one that reads, one that another ends and one that is not there are told as when each is waited for alone", () => {
  const scripts = [
    "process.exitCode = 3; console.log('out'); console.error('err')",
    "process.stdin.on('end', () => console.log('end')).resume()",
    "require('node:fs').writeSync(1, 'cut'); process.kill(process.pid, 'SIGKILL')",
  ];
  const beside = node();
  const alone = spawner([process.execPath, "-e"], process.cwd());
  try {
    scripts.forEach((script, at) => beside.start(at, [script], PLENTY));
    const all = allOf(beside, scripts.length);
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

/** A program that never ends, and writes in `file` which process it is. */
const endless = (file: string): string =>
  `require("node:fs").writeFileSync(${JSON.stringify(file)}, String(process.pid)); setInterval(() => {}, 1000)`;

/** Which process wrote `file`, once it did. */
function pidIn(file: string): number {
  const read = (): number => (existsSync(file) ? Number(readFileSync(file, "utf8")) : 0);
  for (let tries = 0; tries < 200 && read() === 0; tries++) pause(50);
  return read() || assert.fail("the program did not begin");
}

test("a program that takes longer than its limit is ended, and is said to be late", () => {
  const beside = node();
  const file = `${slashes(temporaryFolder())}/pid`;
  try {
    beside.start(0, [endless(file)], 4000);
    assert.equal(beside.next(50), null);
    const late = beside.next(PLENTY) ?? assert.fail("it was not told");
    assert.equal((late.ended.error as NodeJS.ErrnoException).code, "ETIMEDOUT");
    assert.equal(isThere(pidIn(file)), false);
  } finally {
    beside.close();
  }
});

test("a program that still runs when nobody waits any more is ended, and one whose time is past is not started", () => {
  const beside = node();
  const [open, past] = [`${slashes(temporaryFolder())}/open`, `${slashes(temporaryFolder())}/past`];
  try {
    beside.start(0, [endless(open)], PLENTY);
    beside.start(1, [endless(past)], 0);
    const { id, ended } = beside.next(PLENTY) ?? assert.fail("it was not told");
    assert.deepEqual([id, (ended.error as NodeJS.ErrnoException).code], [1, "ETIMEDOUT"]);
    assert.equal(isThere(pidIn(open)), true);
  } finally {
    beside.close();
  }
  assert.equal(isThere(pidIn(open)), false);
  assert.equal(existsSync(past), false);
});

test("a program that the system refuses to start is told at once, whichever way Node.js tells of it", () => {
  // Longer than any system takes. Node.js throws this refusal, where it tells of a program that is not there.
  const long = "x".repeat(200_000);
  const alone = spawner([process.execPath, "-e"], process.cwd())([long], PLENTY);
  const beside = node();
  try {
    beside.start(0, [long], PLENTY);
    const { ended } = beside.next(PLENTY) ?? assert.fail("it was not told");
    assert.notEqual(codeOf(alone.error), undefined);
    assert.deepEqual([ended.status, codeOf(ended.error)], [null, codeOf(alone.error)]);
  } finally {
    beside.close();
  }
});
