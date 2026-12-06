import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assess, assessRecordKept } from "./commands/assess.ts";
import { review, reviewRecordKept } from "./commands/review.ts";
import { workNew } from "./commands/work.ts";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { stateFolder } from "./lib/project.ts";
import { commitFile, fillWork, isolateGit, joinedProject, mustGit, temporaryFolder } from "./lib/testing.ts";

isolateGit();

const TODAY = "2026-12-06";

/** Starts the hook as the platform does when an agent ends: what the agent said last is in the input. */
function ends(folder: string, agent: string, answer: string, again = false): { status: number | null; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-agent-stop.ts")], {
    input: JSON.stringify({
      cwd: folder,
      agent_type: agent,
      last_assistant_message: answer,
      stop_hook_active: again,
    }),
    encoding: "utf8",
  });
  return { status: result.status, errors: result.stderr };
}

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** A work of the standard lane with one committed change, and the first round of its review begun. */
function inReview(file = "src.txt"): { repository: string; head: string; round: string } {
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "standard", today: TODAY }, () => {});
  fillWork(repository, "0001-add-login");
  commitFile(repository, file, "one\n");
  review(repository, () => {});
  const round = join(stateFolder(repository), "review", "0001-add-login", "round-1");
  return { repository, head: mustGit(repository, "rev-parse", "HEAD"), round };
}

const passes = (head: string): string => `pass ${head.slice(0, 10)}\n\n## Findings\n\nnone\n`;

test("a reviewer's answer is kept as its agent ends, and the command records it with nobody carrying it", () => {
  const { repository, head, round } = inReview();
  assert.deepEqual(ends(repository, "honsha:reviewer", passes(head)), { status: 0, errors: "" });
  assert.ok(existsSync(join(round, "reviewer.answer")));

  const shown = capture((log) => reviewRecordKept(repository, log));
  assert.match(shown, /^recorded reviewer: pass\n\nRound 1 passed\. Go on to finish the work\./);
  assert.ok(existsSync(join(round, "reviewer.md")));
  assert.ok(!existsSync(join(round, "reviewer.answer")));
  assert.throws(() => reviewRecordKept(repository, () => {}), /round 1 is recorded already/);
  // A reviewer that ends when no round waits for it leaves nothing.
  assert.deepEqual(ends(repository, "honsha:reviewer", passes(head)), { status: 0, errors: "" });
  assert.ok(!existsSync(join(round, "reviewer.answer")));
});

test("an answer that is no report of the round goes back to the agent once, and nothing is kept of it", () => {
  const { repository, round } = inReview();
  const loose = ends(repository, "honsha:reviewer", "Here is what I found: all good.");
  assert.equal(loose.status, 2);
  assert.match(loose.errors, /^honsha: .+ Answer again, in the form that your instructions give/);
  const other = ends(repository, "honsha:reviewer", passes("0".repeat(40)));
  assert.equal(other.status, 2);
  assert.match(other.errors, /Your report names commit 0000000000, and the pack names [0-9a-f]{7}\./);
  // The second time the agent ends as it is: the command then says that no answer is kept.
  assert.equal(ends(repository, "honsha:reviewer", "Still loose.", true).status, 0);
  assert.ok(!existsSync(join(round, "reviewer.answer")));
  assert.throws(
    () => reviewRecordKept(repository, () => {}),
    /no answer is kept for round 1: start honsha:reviewer with the prompt that `honsha review` prints and nothing more/,
  );
});

test("with two reviewers one run records what is kept, and says who is still to come", () => {
  const { repository, head } = inReview("auth.js");
  ends(repository, "honsha:reviewer", passes(head));
  assert.match(
    capture((log) => reviewRecordKept(repository, log)),
    /^recorded reviewer: pass\nStill to come in round 1: security-reviewer\. /,
  );
  ends(repository, "honsha:security-reviewer", passes(head));
  assert.match(
    capture((log) => reviewRecordKept(repository, log)),
    /^recorded security-reviewer: pass\n\nRound 1 passed/,
  );

  const both = inReview("auth.js");
  ends(both.repository, "honsha:security-reviewer", passes(both.head));
  ends(both.repository, "honsha:reviewer", passes(both.head));
  assert.match(
    capture((log) => reviewRecordKept(both.repository, log)),
    /^recorded reviewer: pass\nrecorded security-reviewer: pass\n\nRound 1 passed/,
  );
});

test("an assessor's answer is kept and recorded the same way", () => {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'] });
  commitFile(repository, "src.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  assess(repository, [], TODAY, () => {});
  const sections = (names: string[]): string =>
    [`assessment ${head.slice(0, 7)}`, ...names.flatMap((name) => ["", `## ${name}`, "", "none"]), ""].join("\n");

  const loose = ends(repository, "honsha:quality-assessor", sections(["Summary", "Findings"]));
  assert.equal(loose.status, 2);
  assert.match(loose.errors, /the quality assessment lacks "## Not read"/);
  assert.throws(() => assessRecordKept(repository, TODAY, () => {}), /no answer is kept for this assessment/);

  ends(repository, "honsha:quality-assessor", sections(["Summary", "Findings", "Not read"]));
  assert.match(
    capture((log) => assessRecordKept(repository, TODAY, log)),
    /^recorded quality: no finding\nStill to come: security\. /,
  );
  ends(repository, "honsha:security-assessor", sections(["Summary", "Findings", "Weak points", "Not read"]));
  const shown = capture((log) => assessRecordKept(repository, TODAY, log));
  assert.match(shown, /^recorded security: no finding\ncommitted docs\/security\/assessment\.md, /);
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
});

test("another agent, and any agent outside a project that has joined, is left alone", () => {
  const { repository, head, round } = inReview();
  assert.deepEqual(ends(repository, "general-purpose", passes(head)), { status: 0, errors: "" });
  assert.deepEqual(ends(repository, "other:reviewer", passes(head)), { status: 0, errors: "" });
  assert.ok(!existsSync(join(round, "reviewer.answer")));
  assert.deepEqual(ends(temporaryFolder(), "honsha:reviewer", "anything"), { status: 0, errors: "" });
});
