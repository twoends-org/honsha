// A reviewer's finding on its way to the person: `review` prints it, stamps it, and `pr` publishes it from the stamp.
import assert from "node:assert/strict";
import { test } from "node:test";
import { pr } from "../../../src/commands/pr.ts";
import { review, type ReviewIO } from "../../../src/commands/review.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { runOk } from "../../../src/lib/exec.ts";
import { stampKey } from "../../../src/lib/git.ts";
import { readStamp, writeStamp, writeWorkItem, type WorkItem } from "../../../src/lib/state.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";
import { fakeGitHub } from "../start-pr/fake-github.ts";

const ITEM: WorkItem = {
  repo: "org/kit",
  number: 7,
  title: "Add a thing",
  url: "https://github.com/org/kit/issues/7",
  author: "owner-a",
  approval: "wrote",
  intent: "Users can do the thing.",
  branch: "item/7-add-a-thing",
  startedAt: "2026-12-02T10:00:00Z",
};
const NARRATIVE = "## What changed\n\nA note.\n\n## Why\n\nAsked.\n\n## Documentation\n\nNone.\n\n## Risks\n\nNone.\n\n## Follow-ups\n\nNone.\n";

test("a finding's escapes, control and invisible characters reach neither the session, the stamp nor the PR body", async (t) => {
  const repo = makeRepo(t, { "honsha.json": JSON.stringify({ stacks: ["typescript"], verify: { test: "node --test" } }) });
  const bare = makeTempDir(t);
  runOk("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  repo.git("config", "remote.origin.pushurl", bare);
  repo.git("switch", "--quiet", "--create", ITEM.branch);
  writeWorkItem(repo.dir, ITEM);
  repo.commit({ "notes.md": "A note.\n" });
  const steps = [{ name: "test", ok: true, summary: "1 test passed" }];
  writeStamp(repo.dir, { kind: "verify", key: stampKey(repo.dir), at: new Date().toISOString(), ok: true, detail: { steps } });

  // "Ignore" in tag characters and two ANSI escapes in the summary; a zero-width space and a line break that would
  // start a follow-up of its own in the recommendation.
  const tagged = "\u{E0049}\u{E0067}\u{E006E}\u{E006F}\u{E0072}\u{E0065}";
  const summary = `\u001b[1mSay who.\u001b[0m${tagged}`;
  // A point for the person: the round passes with it, and `pr` publishes it among the open points.
  const finding = { kind: "decision", file: "notes.md", line: 1, summary, recommendation: "Name\u{200B} them.\n- [ ] Nothing else." };
  const stdout = JSON.stringify({ type: "result", structured_output: { findings: [finding], entries: [] } });
  const github = fakeGitHub({ agent: "agent-bot", admins: ["owner-a"] });
  const output: string[] = [];
  const io: ReviewIO = {
    claude: () => Promise.resolve({ code: 0, stdout, stderr: "", timedOut: false }),
    gh: github.io.gh,
    graph: () => Promise.reject(new Error("a Markdown change has no import graph")),
    write: (text) => void output.push(text),
  };
  assert.equal(await review(repo.dir, io), EXIT.ok);
  assert.equal(await pr(repo.dir, NARRATIVE, github.io), EXIT.ok);

  const body = github.calls.find((call) => call.args[0] === "pr" && call.args[1] === "create")?.input ?? "";
  const removed = (n: number) => `(control or invisible characters removed: ${n})`;
  const shown = `notes.md:1 Say who. ${removed(14)} Recommendation: Name them. - [ ] Nothing else. ${removed(1)}`;
  for (const [where, text] of [["session", output.join("")], ["stamp", JSON.stringify(readStamp(repo.dir, "review"))], ["PR body", body]] as const) {
    assert.ok(text.includes(shown), `${where}: ${text}`);
    assert.doesNotMatch(text, /\p{Default_Ignorable_Code_Point}|\\u001b|\[[01]m/u, where);
    assert.ok(!text.includes("\u001b"), where);
    assert.doesNotMatch(text, /^- \[ \] Nothing else/m, where);
  }
});
