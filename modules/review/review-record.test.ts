import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { projectAt } from "../../base/project.ts";
import { isolateGit, temporaryFolder } from "../../base/testing.ts";
import { workCheck } from "../flow/close.ts";
import { closeOnYes } from "../flow/testing.ts";
import { parseWork } from "../flow/work-file.ts";
import { capture, editWork, head, NOW, record, runReview, workWithChange, roundFile, NAME } from "./review-testing.ts";
import { leftOpen } from "./left-open.ts";
import { reviewKeep, reviewRecord } from "./rounds.ts";
import { readRounds } from "./state.ts";
import { recordReport } from "./testing.ts";
import { test } from "node:test";

isolateGit();

/** A report of the commit that passes and answers the first criterion with these words. */
const passWith = (repository: string, answer: string): string =>
  `pass ${head(repository).slice(0, 10)}\n\n## Criteria\n\n1. ${answer}\n\n## Findings\n\nnone\n`;

/** A work of three criteria whose last round passed and verified the first alone, and what its record said. */
function partlyVerified(): { repository: string; recorded: string } {
  const repository = workWithChange();
  editWork(repository, (text) =>
    text.replace("1. It is done.", "1. It is done.\n2. The Outcome gives\n   the seconds.\n3. It runs on Linux."),
  );
  runReview(repository);
  const root = repository.replaceAll("\\", "/");
  const answer = `pass ${head(repository).slice(0, 10)}\n\n## Criteria\n\n1. met — src.txt:1\n2. not verifiable from the code — the Outcome is not mine to read,\n   and ${root}/src.txt:1 says nothing\n\n## Findings\n\nnone\n`;
  return { repository, recorded: capture((log) => recordReport(repository, "reviewer", answer, log)) };
}

const UNVERIFIED = `The last round did not verify 2 of the 3 acceptance criteria, so nothing here says that they are met:
  2. The Outcome gives the seconds.
     the reviewer: not verifiable from the code — the Outcome is not mine to read, and src.txt:1 says nothing
  3. It runs on Linux.
     the report gives no answer
Tell the person each one, with the reason and the proof that you have of it, or that it is missing: they decide.`;

/** A work in a worktree of its own, with its first round built, and the path of the round's pack. */
function inWorktree(): { tree: string; pack: string } {
  const main = workWithChange();
  mustGit(main, "switch", "--quiet", "--detach");
  const tree = join(temporaryFolder(), "tree");
  mustGit(main, "worktree", "add", "--quiet", tree, `work/${NAME}`);
  const pack = /Pack: (.*)$/m.exec(runReview(tree))?.[1] ?? "";
  assert.ok(pack.includes("/.git/worktrees/"), pack);
  return { tree, pack };
}

test("a report is recorded for its round's reviewer and commit alone, once", () => {
  const repository = workWithChange();
  assert.throws(() => record(repository, "reviewer", "pass"), /no round is open/);
  runReview(repository);
  // The answer of a reviewer that the round does not wait for is not kept, so there is none to record.
  assert.throws(
    () => record(repository, "security-reviewer", "pass"),
    /^Error: no answer is kept for round 1: start honsha:reviewer with the prompt/,
  );
  assert.ok(!existsSync(roundFile(repository, 1, "security-reviewer.answer")));
  assert.throws(() => recordReport(repository, "reviewer", "Looks good to me!", () => {}), /a report opens with/);
  assert.throws(
    () => recordReport(repository, "reviewer", "pass 0000000\n", () => {}),
    /^Error: Your report names commit 0000000, and the pack names [0-9a-f]{7}\. Answer again/,
  );
  assert.ok(!existsSync(roundFile(repository, 1, "reviewer.answer")));
  assert.match(
    record(repository, "reviewer", "pass", "1. [low] src.txt:1 — a name"),
    /recorded reviewer: pass \(1 low\)\n\nRound 1 passed/,
  );
  assert.throws(() => record(repository, "reviewer", "pass"), /round 1 is recorded already/);
});

test("an answer that a hand left where the kept ones are is recorded only where it is a report of the round's commit", () => {
  const repository = workWithChange();
  runReview(repository);
  const answer = roundFile(repository, 1, "reviewer.answer");
  const recordKept = (): string => capture((log) => reviewRecord(repository, log));
  writeFileSync(answer, "Looks good to me!");
  assert.throws(recordKept, /a report opens with/);
  writeFileSync(answer, "pass 0000000\n\n## Findings\n\nnone\n");
  assert.throws(
    recordKept,
    /^Error: the report is of commit 0000000, and round 1 is of [0-9a-f]{7}: it is not this round's$/,
  );
  // Neither was recorded, and the round still waits for its reviewer.
  assert.ok(!existsSync(roundFile(repository, 1, "reviewer.md")));
  assert.deepEqual(readRounds(repository, NAME)[0]?.reports, {});
});

test("a round that passes ends the review: what it left is corrected only where the person asks", () => {
  const repository = workWithChange();
  runReview(repository);
  const told = record(repository, "reviewer", "pass", "1. [low] src.txt:1 — a name");
  // Each sentence is matched whole, so that it stands on one line of what the session reads.
  assert.match(
    told,
    /^Tell the person what the review left open, and correct that only where they ask: whatever is changed now is read in another round\.$/m,
  );
  assert.doesNotMatch(told, /worth it/);
});

test("with two reviewers the round waits for both reports", () => {
  const repository = workWithChange("auth.js");
  assert.match(
    runReview(repository),
    /Start these agents together, each with this prompt and nothing more:\n {2}honsha:reviewer /,
  );
  assert.match(
    record(repository, "reviewer", "pass"),
    /Round 1 waits for security-reviewer\. Where the agent is not running, start it with the line that `honsha review` prints/,
  );
  assert.match(
    runReview(repository),
    /Start this agent, with this prompt and nothing more:\n {2}honsha:security-reviewer /,
  );
  assert.match(record(repository, "security-reviewer", "pass"), /Round 1 passed/);
  assert.match(runReview(repository), /The review passed already on this change, in round 1/);
});

test("a grave hole that was there before is told to the person at once", () => {
  const repository = workWithChange("auth.js");
  runReview(repository);
  const shown = record(repository, "security-reviewer", "pass", "1. [high, pre-existing] auth.js:1 — anyone logs in");
  assert.match(shown, /was there before this change: tell the person now/);
});

test("what the security reviewer names as there before is counted at its record and at the check, with where the report is", () => {
  const repository = workWithChange("auth.js");
  runReview(repository);
  record(repository, "reviewer", "pass");
  const answer = `pass ${head(repository).slice(0, 10)}\n\n## Findings\n\nnone\n\n## There before\n\n- auth.js:1 — no bound\n- auth.js:2 — a loose compare\n`;
  const recorded = capture((log) => recordReport(repository, "security-reviewer", answer, log));
  assert.match(
    recorded,
    /^Under "There before" it names what this change did not bring in \(2 lines\): correct none of it here, and write none of it in a committed file\.$/m,
  );
  const checked = capture((log) => workCheck(repository, log));
  const report = roundFile(repository, 1, "security-reviewer.md").replaceAll("\\", "/");
  assert.ok(
    checked.includes(
      `The security-reviewer's last report holds 2 lines under "There before": what was there before this change, and no finding of it.\nTell the person how many, in the session alone, and that the report holds them: ${report}, which is kept.\n\nThe work can be closed: `,
    ),
    checked,
  );

  // A report that names nothing there adds no line, to the record or to the check.
  const plain = workWithChange("auth.js");
  runReview(plain);
  record(plain, "reviewer", "pass");
  assert.doesNotMatch(record(plain, "security-reviewer", "pass"), /There before/);
  assert.doesNotMatch(
    capture((log) => workCheck(plain, log)),
    /There before/,
  );
});

test("each criterion that the last round did not verify is said as the round passes, and by the check, which passes", () => {
  const { repository, recorded } = partlyVerified();
  assert.ok(recorded.endsWith(`\n\n${UNVERIFIED}`), recorded);
  const checked = capture((log) => workCheck(repository, log));
  // Before what changed since the approval, which the close's lines have the session show as it is.
  assert.ok(checked.includes(`\n\n${UNVERIFIED}\n\nWhat the work asks has changed since`), checked);
  assert.match(checked, /^The work can be closed: /m);

  // Where every criterion is met, neither says a word of it.
  const whole = workWithChange();
  runReview(whole);
  assert.doesNotMatch(record(whole, "reviewer", "pass"), /did not verify/);
  assert.doesNotMatch(
    capture((log) => workCheck(whole, log)),
    /did not verify/,
  );
});

test("the close writes each criterion that was not verified under Verification, and their count on the round's line", () => {
  const { repository } = partlyVerified();
  closeOnYes(repository, NOW, () => {});
  const text = readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8");
  const { sections } = parseWork(text);
  assert.match(sections.get("Outcome/Review")?.join("\n") ?? "", /: reviewer pass, 2 criteria not verified$/m);
  const verification = sections.get("Outcome/Verification") ?? [];
  assert.deepEqual(
    verification.filter((line) => line.includes("criterion")),
    [
      "- criterion 2, not verified by the review: not verifiable from the code — the Outcome is not mine to read, and src.txt:1 says nothing",
      "- criterion 3, not verified by the review: the report gives no answer",
    ],
  );
  // The person has decided on them: a review of the upkeep reads no finding there.
  assert.deepEqual(leftOpen(projectAt(repository), sections.get("Outcome/Review") ?? []), { findings: [], held: null });
});

test("where `honsha review` records the answer that passes a round, it names the criteria that were not verified", () => {
  const repository = workWithChange();
  runReview(repository);
  assert.equal(
    reviewKeep(projectAt(repository), "reviewer", passWith(repository, "not verifiable from the code — a run")),
    null,
  );
  const shown = runReview(repository);
  assert.match(shown, /The review passed already on this change, in round 1/);
  assert.match(
    shown,
    /^The last round did not verify the one acceptance criterion, so nothing here says that it is met:\n {2}1\. It is done\.\n {5}the reviewer: not verifiable from the code — a run$/m,
  );
});

test("in a worktree the reason of a criterion names neither the main folder nor the person's home", () => {
  const { tree, pack } = inWorktree();
  const answer = passWith(tree, `not verifiable from the code — ${pack} and ${join(homedir(), "notes.md")}`);
  const recorded = capture((log) => recordReport(tree, "reviewer", answer, log));
  assert.match(
    recorded,
    /the reviewer: not verifiable from the code — \.git\/worktrees\/\S+\/pack\.md and notes\.md$/m,
  );
});

test("in a worktree what a reviewer left open is written with neither the main folder nor the person's home", () => {
  const { tree, pack } = inWorktree();
  const file = join(tree, "src.txt").replaceAll("\\", "/");
  record(tree, "reviewer", "pass", `1. [low] ${file}:1 — see ${pack} and ${join(homedir(), "notes.md")}`);
  closeOnYes(tree, NOW, () => {});
  const section = parseWork(readFileSync(join(tree, "docs", "work", `${NAME}.md`), "utf8")).sections.get(
    "Outcome/Review",
  );
  assert.match(
    section?.join("\n") ?? "",
    /^> 1\. \[low\] src\.txt:1 — see \.git\/worktrees\/\S+\/pack\.md and notes\.md$/m,
  );
});

test("a report that passes a criterion that is not met fails its round, and the record says why", () => {
  const repository = workWithChange();
  runReview(repository);
  const answer = passWith(repository, "not met — src.txt:1");
  const recorded = capture((log) => recordReport(repository, "reviewer", answer, log));
  assert.match(
    recorded,
    /^Its verdict was `pass`, and it answers a criterion with `not met`: the criterion counts, so the round fails\.$/m,
  );
  assert.match(recorded, /Round 1 failed/);
});

test("a round that failed is not run again on the same change", () => {
  const repository = workWithChange();
  runReview(repository);
  assert.match(
    record(repository, "reviewer", "fail", "1. [high] src.txt:1 — wrong"),
    /Round 1 failed\. Correct in one go/,
  );
  assert.throws(
    () => runReview(repository),
    /round 1 failed, and neither the change nor what is asked of it is different/,
  );
});

test("what the person decides about a finding is written in the work's file, and the same change gets its next round", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — no limit");
  editWork(repository, (text) =>
    text.replace("- the rest", '- the rest\n- a limit, which the person takes: "not now"'),
  );
  assert.match(runReview(repository), /Round 2, on commit/);
  assert.match(readFileSync(roundFile(repository, 2, "pack.md"), "utf8"), /a limit, which the person takes/);
});

test("what the work asks and did not when its plan was approved is shown to the reviewers, to the person, and in the file", () => {
  const repository = workWithChange();
  runReview(repository);
  assert.doesNotMatch(readFileSync(roundFile(repository, 1, "pack.md"), "utf8"), /Changed since the plan/);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — the criterion is not met");
  const approved = mustGit(repository, "log", "--format=%h", "-1", "--", `docs/work/${NAME}.md`);
  // The author words the criterion to fit what was built: nothing refuses it, and nobody is left without seeing it.
  editWork(repository, (text) => text.replace("1. It is done.", "1. It is begun."));
  runReview(repository);
  assert.match(
    readFileSync(roundFile(repository, 2, "pack.md"), "utf8"),
    new RegExp(
      `### Changed since the plan was approved\\n\\nThe plan was first approved in commit ${approved}\\.[\\s\\S]*\`\`\`\\nAcceptance criteria:\\n  - 1\\. It is done\\.\\n  \\+ 1\\. It is begun\\.\\n\`\`\``,
    ),
  );
  record(repository, "reviewer", "pass");

  const checked = capture((log) => workCheck(repository, log));
  assert.match(
    checked,
    new RegExp(
      `has changed since its plan was approved, in commit ${approved}:\\nAcceptance criteria:\\n  - 1\\. It is done\\.\\n  \\+ 1\\. It is begun\\.\\n\\nThe work can be closed: [\\s\\S]*Show them the lines above as they are`,
    ),
  );
  closeOnYes(repository, NOW, () => {});
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8"));
  assert.match(
    work.sections.get("Outcome/Verification")?.join("\n") ?? "",
    new RegExp(`- changed since the plan was approved, in commit ${approved}: Acceptance criteria`),
  );
});

test("a work whose file asks what was approved says nothing of a change", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "pass");
  assert.doesNotMatch(
    capture((log) => workCheck(repository, log)),
    /since its plan was approved|lines above/,
  );
});

test("the lane is one of the three, alone on its line: words after it make no review lighter", () => {
  const repository = workWithChange("src.txt", "planned");
  editWork(repository, (text) => text.replace("- Lane: planned", "- Lane: planned (touches the login)"));
  assert.throws(() => runReview(repository), /"Lane" must be quick, standard, planned, alone on its line/);
});

test("a lane that is raised after a round takes the reviewer that it calls for", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "pass");
  editWork(repository, (text) => text.replace("- Lane: standard", "- Lane: planned"));
  const shown = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(shown, /round 1 was not read by the security-reviewer, which the change calls for now/);
  assert.match(runReview(repository), /Round 2, on commit[\s\S]*honsha:security-reviewer/);
});

test("a lane that is lowered after a round closes nothing", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  editWork(repository, (text) => text.replace("- Lane: standard", "- Lane: quick"));
  const shown = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(shown, /the change's review has begun, and the quick lane has no review: raise the lane/);
});
