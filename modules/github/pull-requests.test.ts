import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer, Ask } from "../../base/host.ts";
import { failedChecksBy, pullRequestBy } from "./pull-requests.ts";

const BRANCH = "work/0007-add-login";
const COMMIT = "abcdef1".padEnd(40, "0");
const OTHER_FORM = { unknown: "it gave an answer in a form that the plugin does not read" };
const NOT_FOUND: Answer = { status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\n" };

const printed = (value: unknown): Answer => ({ status: 0, stdout: `${JSON.stringify(value)}\n`, stderr: "" });

const pull = (fields: object) =>
  pullRequestBy(
    () => printed([{ branch: BRANCH, base: "main", commit: COMMIT, own: true, ...fields }]),
    BRANCH,
    "main",
  );

test("the last pull request of the branch is open, merged or closed, with its last commit", () => {
  assert.deepEqual(pull({ state: "open", merged: false }), { state: "open", commit: COMMIT });
  assert.deepEqual(pull({ state: "closed", merged: false }), { state: "closed", commit: COMMIT });
  assert.deepEqual(pull({ state: "closed", merged: true }), { state: "merged", commit: COMMIT });
  const asked: string[][] = [];
  const ask: Ask = (args) => {
    asked.push(args);
    return printed([]);
  };
  assert.equal(pullRequestBy(ask, BRANCH, "main"), "none");
  assert.deepEqual(
    asked.map(([question]) => question),
    [
      "repos/{owner}/{repo}/pulls?state=all&sort=created&direction=desc&per_page=100&base=main&head={owner}:work%2F0007-add-login",
    ],
  );
  assert.match(asked[0]?.[2] ?? "", /own: \(\.head\.repo\.id == \.base\.repo\.id\)/);
});

test("a pull request whose branch is in a copy of the repository is passed over", () => {
  const each = { branch: BRANCH, base: "main", state: "closed", merged: false, commit: "f".repeat(40), own: false };
  const of = (list: object[]) => pullRequestBy(() => printed(list), BRANCH, "main");
  assert.deepEqual(of([each, { ...each, own: true, state: "open", commit: COMMIT }, { ...each, own: true }]), {
    state: "open",
    commit: COMMIT,
  });
  assert.equal(of([each]), "none");
  assert.deepEqual(of(Array.from({ length: 100 }, () => each)), {
    unknown: "the last 100 pull requests of a branch of this name are of copies of the repository",
  });
});

test("a pull request of another branch, an answer of another form and one that failed say nothing of it", () => {
  assert.deepEqual(pull({ state: "closed", merged: true, branch: "other" }), OTHER_FORM);
  assert.deepEqual(pull({ state: "closed", merged: false, base: "other" }), OTHER_FORM);
  assert.deepEqual(pull({ state: "asleep", merged: false }), OTHER_FORM);
  assert.deepEqual(pull({ state: "open", merged: false, commit: null }), OTHER_FORM);
  for (const other of [{}, false, null, [null]])
    assert.deepEqual(
      pullRequestBy(() => printed(other), BRANCH, "main"),
      OTHER_FORM,
    );
  assert.deepEqual(
    pullRequestBy(() => NOT_FOUND, BRANCH, "main"),
    { unknown: "`gh: Not Found (HTTP 404)`" },
  );
});

function checks(runs: object[], statuses: object[] = [], total = runs.length, begun: object[] = []) {
  const ask: Ask = ([question = ""]) =>
    question === `repos/{owner}/{repo}/commits/${COMMIT}/check-runs?per_page=100`
      ? printed({ total, list: runs })
      : question === `repos/{owner}/{repo}/commits/${COMMIT}/status?per_page=100`
        ? printed({ total: statuses.length, list: statuses })
        : question === `repos/{owner}/{repo}/actions/runs?head_sha=${COMMIT}&per_page=100`
          ? printed({ total: begun.length, list: begun })
          : assert.fail(question);
  return failedChecksBy(ask, COMMIT);
}

const run = (name: string, conclusion: string | null, status = "completed") => ({ name, status, conclusion });

test("the checks that failed are named once none runs, each once, and a commit with none has none", () => {
  assert.deepEqual(checks([]), []);
  assert.deepEqual(checks([run("a", "success"), run("b", "neutral"), run("c", "skipped")]), []);
  assert.deepEqual(
    checks([run("a", "failure"), run("a", "failure"), run("b", "timed_out"), run("c", "startup_failure")]),
    ["a", "b", "c"],
  );
  assert.equal(checks([run("a", "failure"), run("b", null, "in_progress")]), "running");
  assert.equal(checks([run("a", "failure"), run("b", null, "queued")]), "running");
});

const ofActions = (suite: number, name: string, status = "completed") => ({
  ...run(name, "failure", status),
  app: "github-actions",
  suite,
});

test("of GitHub Actions only what the repository's own branches began counts, whether it failed or still runs", () => {
  const begun = [
    { suite: 1, own: true },
    { suite: 2, own: false },
  ];
  assert.deepEqual(checks([ofActions(1, "a"), ofActions(2, "b"), ofActions(3, "c")], [], 3, begun), ["a"]);
  assert.deepEqual(checks([ofActions(1, "a"), ofActions(2, "b", "queued")], [], 2, begun), ["a"]);
  assert.equal(checks([ofActions(1, "a", "queued")], [], 1, begun), "running");
});

test("a check that somebody stopped, or that waits for a person, did not fail", () => {
  assert.deepEqual(checks([run("a", "cancelled"), run("b", "action_required"), run("c", "stale")]), []);
});

const status = (name: string, state: string) => ({ name, state });

test("a status in the older way counts as a check does", () => {
  assert.deepEqual(checks([], [status("a", "failure"), status("b", "error"), status("c", "success")]), ["a", "b"]);
  assert.equal(checks([run("a", "failure")], [status("b", "pending")]), "running");
});

const failsAt =
  (part: string): Ask =>
  (args) =>
    args[0]?.includes(part) === true
      ? NOT_FOUND
      : printed({ total: 1, list: [{ ...run("a", "failure"), app: "github-actions", suite: 1, own: true }] });

test("checks that did not come, or not all of them, are not known", () => {
  assert.match((checks([run("a", "success")], [], 101) as { unknown: string }).unknown, /more than 100 of them/);
  for (const part of ["/check-runs", "/actions/runs", "/status"])
    assert.deepEqual(failedChecksBy(failsAt(part), COMMIT), { unknown: "`gh: Not Found (HTTP 404)`" });
});
