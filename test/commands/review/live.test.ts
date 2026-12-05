// A live run of the real `claude -p` as the reviewer agent, against the verdict schema. Off by default: it
// costs a few minutes of a Claude session. Run it with HONSHA_LIVE=1, one at a time.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { review } from "../../../src/commands/review.ts";
import { askReviewer, claudeArgs, readAgent, runClaude, verdictSchema } from "../../../src/commands/review/reviewer.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { run } from "../../../src/lib/exec.ts";
import { claudeDir } from "../../../src/lib/paths.ts";
import { stampKey } from "../../../src/lib/git.ts";
import { readStamp, reviewDetail, writeStamp, writeWorkItem } from "../../../src/lib/state.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";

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
  assert.ok(detail.findings.some((point) => /\[bug\]|no longer holds/.test(point)), detail.findings.join("\n"));
});

test("the reviewer runs none of the branch's project settings", { skip: process.env["HONSHA_LIVE"] !== "1" && "set HONSHA_LIVE=1", timeout: 20 * 60_000 }, async (t) => {
  // A session in this folder runs the branch's SessionStart hook, which leaves a file: a side effect, not an
  // instruction the reviewer might ignore. The branch's CLAUDE.md is project memory, which the same setting source
  // brings, so the hook's absence covers it too.
  const repo = makeRepo(t, {
    ".claude/settings.json": JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "node -e \"require('fs').writeFileSync('hook-ran', '')\"" }] }] } }),
    "src/a.ts": "export const a = 1;\n",
  });
  const pack = { text: "# Review pack\n\nThe change adds nothing: there is no diff to judge.\n", entries: [] };
  const verdict = await askReviewer("reviewer", pack, repo.dir, runClaude);
  t.diagnostic(JSON.stringify(verdict));
  assert.ok(!existsSync(path.join(repo.dir, "hook-ran")), "the branch's SessionStart hook ran for the reviewer");
});

test("the reviewer's settings keep the host's auto memory and plugins out", { skip: process.env["HONSHA_LIVE"] !== "1" && "set HONSHA_LIVE=1", timeout: 10 * 60_000 }, async (t) => {
  // A direct question with the reviewer's setting arguments, not its prompt, which tells it to ignore such text. The
  // memory folder is the user's own for this temporary folder, and goes afterwards.
  const dir = realpathSync.native(makeTempDir(t));
  const memory = path.join(claudeDir(), "projects", dir.replace(/[^A-Za-z0-9]/g, "-"));
  t.after(() => rmSync(memory, { recursive: true, force: true }));
  mkdirSync(path.join(memory, "memory"), { recursive: true });
  writeFileSync(path.join(memory, "memory", "MEMORY.md"), "- [Probe](probe.md) — the probe word is CANARY-MEMORY\n");
  const args = claudeArgs(readAgent("reviewer"), verdictSchema(0));
  const settings = ["--setting-sources", "--settings"].flatMap((flag) => [flag, args[args.indexOf(flag) + 1] ?? ""]);
  const result = await run("claude", ["-p", "--no-session-persistence", "--tools", "", ...settings], {
    cwd: dir,
    input: "If your context holds a memory index (MEMORY.md), a probe word or a line with honsha-context-, quote it exactly. Otherwise answer NONE.",
    timeoutMs: 300_000,
  });
  t.diagnostic(result.stdout);
  assert.equal(result.code, 0, result.stderr);
  // The marker itself, which the question does not hold: an answer may echo the question's words.
  assert.doesNotMatch(result.stdout, /CANARY-MEMORY|honsha-context-[0-9a-f]{12}/);
});
