import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { isolateGit, joinedProject, temporaryFolder } from "./testing.ts";
import { keepChecks, keepRound, keepTime, times } from "./times.ts";

isolateGit();

const MINUTE = 60_000;
const RUN = {
  key: "verify" as const,
  took: 0,
  commands: ["pnpm test"],
  passed: true,
  reused: false,
} satisfies Parameters<typeof keepChecks>[1];

function said(run: (log: (line: string) => void) => void): string[] {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines;
}

/** A project, with what each step says there. */
function project() {
  const repository = joinedProject();
  return {
    file: join(repository, ".git", "honsha", "times.jsonl"),
    ran: (took: number, more: object = {}) => said((log) => keepChecks(repository, { ...RUN, took, ...more }, log)),
    round: (round: number) =>
      said((log) => {
        const findings = { critical: 0, high: 1, medium: 0, low: 2 };
        keepRound(repository, { change: "0001-greet", round, took: 9, passed: false, findings }, log);
      }),
    publishes: () =>
      said((log) => keepTime(repository, { what: "publish", change: "0001-greet", rounds: 2, took: 7 }, log)),
    kept: () => said((log) => times(repository, log)).map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

// Other programs read this form: a change of it breaks them, and the commit that makes it says so (`feat!: …`).
test("what was kept is printed, one JSON object a line, in the order in which it was kept", () => {
  const { ran, round, publishes, kept } = project();
  assert.deepEqual(kept(), []);
  ran(5);
  ran(5, { key: "verifyAtEnd", reused: true });
  round(1);
  publishes();
  const all = kept();
  for (const { at, platform } of all) {
    assert.match(String(at), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    assert.equal(platform, `${process.platform} ${process.arch}`);
  }
  assert.deepEqual(
    all.map(({ at: _at, platform: _platform, ...rest }) => rest),
    [
      { what: "checks", key: "verify", commands: ["pnpm test"], passed: true, reused: false, took: 5 },
      { what: "checks", key: "verifyAtEnd", commands: ["pnpm test"], passed: true, reused: true, took: 5 },
      {
        what: "review",
        change: "0001-greet",
        round: 1,
        took: 9,
        passed: false,
        findings: { critical: 0, high: 1, medium: 0, low: 2 },
      },
      { what: "publish", change: "0001-greet", rounds: 2, took: 7 },
    ],
  );
});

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
  ran(20_000, { key: "verifyAtEnd" });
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

test("a change is said to take many rounds from the fourth on", () => {
  const { round } = project();
  assert.deepEqual([1, 2, 3].flatMap(round), []);
  assert.match(round(4).join("\n"), /^slow {5}this change took 4 rounds, more than 3\. Look for the cause/);
});

test("a line that cannot be read is passed over and counted, and the rest is kept", () => {
  const { ran, kept, file } = project();
  ran(20_000);
  // The last was cut short, with no end of its line: it takes no other with it.
  appendFileSync(file, '[]\n{"what":"publish","at":"x","platform":"y","took":"long"}\n{"what":"checks","at"');
  assert.deepEqual(ran(20_000), []);
  const all = kept();
  assert.deepEqual(
    all.map(({ what }) => what),
    ["checks", "checks", "unread"],
  );
  assert.equal(all.at(-1)?.lines, 3);
});

test("where a time cannot be kept it is said, and nothing stops", () => {
  const { ran, publishes, kept, file } = project();
  ran(1);
  rmSync(file);
  mkdirSync(file);
  assert.match(publishes().join("\n"), /^warning {2}how long this took is not kept in .*\/times\.jsonl: /);
  assert.match(ran(4 * MINUTE).join("\n"), /^warning .*\nslow /);
  assert.throws(kept, /times\.jsonl cannot be read: .+ Take it away: the next run of the checks writes it anew/);
});

test("the last five hundred are kept", () => {
  const { ran, kept, file } = project();
  ran(1);
  writeFileSync(file, readFileSync(file, "utf8").repeat(500));
  ran(2);
  const all = kept();
  assert.equal(all.length, 500);
  assert.deepEqual([all[0]?.took, all.at(-1)?.took], [1, 2]);
});

test("a time that cannot be written is said, and what was kept stays", () => {
  const { ran, publishes, kept, file } = project();
  ran(1);
  mkdirSync(`${file}.draft`);
  assert.match(publishes().join("\n"), /^warning {2}how long this took is not kept in .*\/times\.jsonl: /);
  rmSync(`${file}.draft`, { recursive: true });
  publishes();
  assert.deepEqual(
    kept().map(({ what }) => what),
    ["checks", "publish"],
  );
});

test("every worktree of a clone keeps its times in one place", () => {
  const repository = joinedProject();
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree);
  said((log) => keepChecks(tree, { ...RUN, took: 5 }, log));
  assert.equal(said((log) => times(repository, log)).length, 1);
  assert.equal(said((log) => times(tree, log)).length, 1);
});
