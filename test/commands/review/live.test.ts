// A live run of the real `claude -p` as the reviewer agent, against the verdict schema. Off by default: it
// costs a few minutes of a Claude session. Run it with HONSHA_LIVE=1, one at a time.
import assert from "node:assert/strict";
import { test } from "node:test";
import { review } from "../../../src/commands/review.ts";
import { runClaude } from "../../../src/commands/review/reviewer.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { stampKey } from "../../../src/lib/git.ts";
import { readStamp, reviewDetail, writeStamp, writeWorkItem } from "../../../src/lib/state.ts";
import { makeRepo } from "../../helpers/repo.ts";

test("the reviewer agent finds an obvious bug and answers through the schema", { skip: process.env["HONSHA_LIVE"] !== "1" && "set HONSHA_LIVE=1", timeout: 20 * 60_000 }, async (t) => {
  const repo = makeRepo(t, {
    "honsha.json": JSON.stringify({ stacks: ["typescript"], verify: { test: "node --test" } }),
    "src/math.ts": "/** The sum of a and b. */\nexport function add(a: number, b: number): number {\n  return a + b;\n}\n",
    "src/total.ts": 'import { add } from "./math.ts";\n\nexport function total(prices: number[]): number {\n  return prices.reduce(add, 0);\n}\n',
  });
  repo.git("checkout", "--quiet", "-b", "item");
  writeWorkItem(repo.dir, {
    repo: "org/kit",
    number: 1,
    title: "Document add",
    url: "https://example.org/org/kit/issues/1",
    author: "owner-a",
    approval: "wrote",
    intent: "Improve the doc comment of add. Behaviour stays the same.",
    branch: "item",
    startedAt: new Date().toISOString(),
  });
  repo.commit({ "src/math.ts": "/** Adds b to a and returns the sum. */\nexport function add(a: number, b: number): number {\n  return a - b;\n}\n" });
  writeStamp(repo.dir, { kind: "verify", key: stampKey(repo.dir), at: new Date().toISOString(), ok: true });

  const modules = [
    { source: "src/math.ts", dependencies: [] },
    { source: "src/total.ts", dependencies: [{ module: "./math.ts", resolved: "src/math.ts", couldNotResolve: false }] },
  ];
  const output: string[] = [];
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  const code = await review(repo.dir, {
    claude: runClaude,
    gh: () => Promise.resolve({ code: 0, stdout: JSON.stringify({ visibility: "PRIVATE" }), stderr: "", timedOut: false }),
    graph: () => Promise.resolve({ code: 0, stdout: JSON.stringify({ modules }), stderr: "", timedOut: false }),
    write: (text) => void output.push(text),
  });
  t.diagnostic(output.join(""));
  assert.equal(code, EXIT.failed);
  const detail = reviewDetail(readStamp(repo.dir, "review")?.detail);
  assert.ok(detail, "a review stamp with its detail");
  assert.equal(detail.rounds, 1);
  assert.ok(detail.openPoints.some((point) => /\[bug\]|no longer holds/.test(point)), detail.openPoints.join("\n"));
});
