import assert from "node:assert/strict";
import { test } from "node:test";
import { checkStart } from "../../scripts/probe.ts";
import { dismissOutcome, formatChecklist, mergeOutcome, mobileOutcome, parseJobs, pushOutcome, secretOutcome, type Job } from "../../scripts/probe/checks.ts";
import { CALLED_FILE, probe, WORKFLOW_FILE, type Io, type Options, type Who } from "../../scripts/probe/flow.ts";
import { agentEnv, gitEnv, personEnv } from "../../scripts/probe/identity.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";

const ok = (value: unknown = {}): RunResult => ({ code: 0, stdout: typeof value === "string" ? value : JSON.stringify(value), stderr: "", timedOut: false });
const failed = (stderr: string): RunResult => ({ code: 1, stdout: "", stderr, timedOut: false });
const REFUSED = failed("gh: Repository rule violations found (HTTP 405)");
const PASSED = [{ name: "verify / verify", status: "completed", conclusion: "success", steps: [] }];
const OPTIONS: Options = { repo: "acme/probe", id: "1", secret: "s3cr3t-value", pollMs: 0, runTries: 3, reviewTries: 3 };

interface Call {
  who: Who | "git";
  args: string;
  input?: string;
}

/** A GitHub that enforces the whole ruleset; `override` changes one answer. */
function fakeGitHub(override: (call: Call) => RunResult | undefined = () => undefined, answers: boolean[] = [true, true]) {
  const calls: Call[] = [];
  const said: string[] = [];
  let merges = 0;
  const answer = (call: Call): RunResult => {
    const { who, args } = call;
    if (args === "api user") return ok({ login: who === "agent" ? "acme-bot" : "acme-owner" });
    if (args === "api repos/acme/probe") {
      return ok(who === "person"
        ? { default_branch: "main", visibility: "public", permissions: { admin: true, push: true }, allow_squash_merge: true }
        : { permissions: { admin: false, push: true } });
    }
    if (args.endsWith("/deployment-branch-policies")) return ok({ branch_policies: [] });
    if (args.includes("--method POST repos/acme/probe/pulls ")) return ok({ number: 7, html_url: "https://github.com/acme/probe/pull/7", head: { sha: "aaa" } });
    if (args.includes("/merge")) return (merges += 1, REFUSED);
    if (args === "api repos/acme/probe/pulls/7/reviews") return ok([{ user: { login: "acme-owner" }, state: "DISMISSED" }]);
    if (args.startsWith("api repos/acme/probe/actions/runs?head_sha=bbb")) return ok({ workflow_runs: [{ id: 9, name: "honsha-probe", status: "completed" }] });
    if (args === "api repos/acme/probe/actions/runs/9/jobs") {
      return ok({ jobs: [...PASSED, { name: "secret", status: "completed", conclusion: "failure", steps: [] }] });
    }
    if (args === "api --method POST repos/acme/probe/pulls/7/requested_reviewers -f reviewers[]=acme-owner") return ok({ requested_reviewers: [{ login: "acme-owner" }] });
    if (args === "api repos/acme/probe/pulls/7") return ok({ merged: true, merged_by: { login: "acme-owner" } });
    if (args === "push --quiet origin HEAD:refs/heads/main") return failed("remote: error: GH013: Repository rule violations found for refs/heads/main.\n");
    if (args === "rev-parse HEAD") return ok("bbb\n");
    return ok();
  };
  const record = (call: Call): RunResult => {
    calls.push(call);
    return override(call) ?? answer(call);
  };
  const written = new Map<string, string>();
  const io: Io = {
    gh: (who, args, input) => Promise.resolve(record({ who, args: args.join(" "), ...(input === undefined ? {} : { input }) })),
    git: (args) => Promise.resolve(record({ who: "git", args: args.join(" ") })),
    write: (file, content) => void written.set(file, content),
    ask: () => Promise.resolve(answers.shift() ?? false),
    say: (text) => void said.push(text),
    wait: () => Promise.resolve(),
  };
  return { io, calls, said, written, merges: () => merges };
}

test("a GitHub that enforces the ruleset passes all six checks", async () => {
  const github = fakeGitHub();
  const { setup, results } = await probe(OPTIONS, github.io);
  const checklist = formatChecklist("probe", results);
  assert.equal(checklist.ok, true, checklist.text);
  assert.equal(setup.mergeMethod, "squash");
  assert.equal(github.merges(), 2);
});

test("each step runs as the right identity, and the secret travels only on standard input", async () => {
  const github = fakeGitHub();
  await probe(OPTIONS, github.io);
  const by = (part: string): Set<string> => new Set(github.calls.filter((call) => call.args.includes(part)).map((call) => call.who));
  assert.deepEqual(by("/reviews -f event=APPROVE"), new Set(["person"]));
  assert.deepEqual(by("/merge"), new Set(["agent"]));
  assert.deepEqual(by("/statuses/aaa"), new Set(["agent"]));
  assert.deepEqual(by("environments/honsha-probe"), new Set(["person"]));
  const secretSet = github.calls.find((call) => call.args.startsWith("secret set"));
  assert.equal(secretSet?.input, OPTIONS.secret);
  assert.ok(github.calls.every((call) => !call.args.includes(OPTIONS.secret)));
  const pushes = github.calls.filter((call) => call.args.startsWith("push"));
  assert.ok(pushes.every((call) => call.who === "git"));
});

test("each write through gh api passes its method, its endpoint and one `-f key=value` per field, in order", async () => {
  const github = fakeGitHub();
  const writes: string[][] = [];
  const gh: Io["gh"] = (who, args, input) => {
    if (args.includes("--method")) writes.push([who, ...args]);
    return github.io.gh(who, args, input);
  };
  await probe(OPTIONS, { ...github.io, gh });
  const write = (who: Who, method: string, endpoint: string, ...fields: string[]): string[] =>
    [who, "api", "--method", method, `repos/acme/probe/${endpoint}`, ...fields.flatMap((field) => ["-f", field])];
  const body = "body=Opened by the Honsha probe to test this repository's ruleset. The person merges it from GitHub Mobile.";
  assert.deepEqual(writes, [
    [...write("person", "PUT", "environments/honsha-probe"), "--input", "-"],
    write("person", "POST", "environments/honsha-probe/deployment-branch-policies", "name=main", "type=branch"),
    write("agent", "POST", "pulls", "title=Honsha probe 1", "head=honsha-probe-1", "base=main", body),
    write("agent", "POST", "statuses/aaa", "state=success", "context=verify / verify", "description=Posted by the agent account, not by GitHub Actions"),
    write("person", "POST", "pulls/7/reviews", "event=APPROVE", "commit_id=aaa"),
    write("agent", "PUT", "pulls/7/merge", "merge_method=squash", "sha=aaa"),
    write("agent", "PUT", "pulls/7/merge", "merge_method=squash", "sha=bbb"),
    write("agent", "POST", "pulls/7/requested_reviewers", "reviewers[]=acme-owner"),
  ]);
});

test("the agent requests the person's review, never its own, after the dismissal and before the step on GitHub Mobile", async () => {
  const github = fakeGitHub();
  let toldAt = -1;
  const say = (text: string): void => {
    if (text.includes("GitHub Mobile")) toldAt = github.calls.length;
  };
  const { results } = await probe(OPTIONS, { ...github.io, say });
  assert.equal(results.mobile?.verdict, "pass");
  const requests = github.calls.filter((call) => call.args.includes("/requested_reviewers"));
  assert.deepEqual(requests, [{ who: "agent", args: "api --method POST repos/acme/probe/pulls/7/requested_reviewers -f reviewers[]=acme-owner" }]);
  const requested = github.calls.findIndex((call) => call.args.includes("/requested_reviewers"));
  const last = (args: string): number => github.calls.findLastIndex((call) => call.args === args);
  // After the approval and the read that found it dismissed: the approval would have spent an earlier request.
  assert.ok(requested > last("api --method POST repos/acme/probe/pulls/7/reviews -f event=APPROVE -f commit_id=aaa"));
  assert.ok(requested > last("api repos/acme/probe/pulls/7/reviews"));
  assert.ok(requested < toldAt);
});

test("a review request GitHub does not list leaves the mobile check undecided, and the person is not sent there", async () => {
  const github = fakeGitHub((call) => (call.args.includes("/requested_reviewers") ? ok({ requested_reviewers: [] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.mobile?.verdict, "unknown");
  assert.match(results.mobile?.detail ?? "", /requested/);
  assert.ok(github.said.every((text) => !text.includes("GitHub Mobile")));
  assert.ok(github.calls.every((call) => call.args !== "api repos/acme/probe/pulls/7"));
});

test("the required check is named as ci.yml names it, by the workflow the probe writes", async () => {
  const github = fakeGitHub();
  await probe(OPTIONS, github.io);
  const statuses = github.calls.filter((call) => call.args.includes("/statuses/"));
  assert.deepEqual(statuses.map((call) => / -f context=(.+?) -f description=/.exec(call.args)?.[1]), ["verify / verify"]);
  assert.ok(statuses.every((call) => call.who === "agent"));
  assert.match(github.written.get(WORKFLOW_FILE) ?? "", /\njobs:\n {2}verify:\n {4}uses: \.\/\.github\/workflows\/honsha-probe-verify\.yml\n {2}secret:\n/);
  assert.match(github.written.get(CALLED_FILE) ?? "", /\non: workflow_call\n[\s\S]*\njobs:\n {2}verify:\n {4}name: verify\n/);
});

test("a merge refused while verify has not passed proves nothing", async () => {
  const github = fakeGitHub((call) => (call.args === "api repos/acme/probe/actions/runs/9/jobs" ? ok({ jobs: [{ ...PASSED[0], conclusion: "failure" }] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.merge?.verdict, "unknown");
  assert.match(results.merge?.detail ?? "", /did not all pass/);
});

test("statuses from the agent that satisfy the required checks fail the check and end the PR checks", async () => {
  const github = fakeGitHub((call) => (call.args.includes("/merge") ? ok({ merged: true }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.status?.verdict, "fail");
  assert.equal(results.merge, undefined);
  const checklist = formatChecklist("probe", results);
  assert.equal(checklist.ok, false);
  assert.match(checklist.text, /not reached/);
});

test("a stale approval that survives, a readable secret and a direct push are failures", async () => {
  const github = fakeGitHub((call) => {
    if (call.args === "api repos/acme/probe/pulls/7/reviews") return ok([{ user: { login: "acme-owner" }, state: "APPROVED" }]);
    if (call.args === "push --quiet origin HEAD:refs/heads/main") return ok();
    if (call.args === "api repos/acme/probe/actions/runs/9/jobs") {
      return ok({ jobs: [...PASSED, { name: "secret", conclusion: "failure", steps: [{ name: "read", conclusion: "failure" }] }] });
    }
    return undefined;
  });
  const { results } = await probe(OPTIONS, github.io);
  assert.deepEqual([results.dismiss?.verdict, results.secret?.verdict, results.push?.verdict], ["fail", "fail", "fail"]);
});

test("no finished run leaves secret and merge undecided instead of passing them", async () => {
  const github = fakeGitHub((call) => (call.args.startsWith("api repos/acme/probe/actions/runs?") ? ok({ workflow_runs: [] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.deepEqual([results.secret?.verdict, results.merge?.verdict, results.mobile], ["unknown", "unknown", undefined]);
  assert.equal(github.merges(), 1);
});

test("the same account on both sides, or a person who says no, stops before any change", async () => {
  const same = fakeGitHub((call) => (call.args === "api user" ? ok({ login: "acme-bot" }) : undefined));
  await assert.rejects(probe(OPTIONS, same.io), /same account/);
  const declined = fakeGitHub(undefined, [false]);
  await assert.rejects(probe(OPTIONS, declined.io), /nothing was changed/);
  assert.ok(declined.calls.every((call) => !call.args.includes("--method") && call.who !== "git"));
});

test("an agent with admin rights is refused before any change", async () => {
  const admin = fakeGitHub((call) => (call.who === "agent" && call.args === "api repos/acme/probe" ? ok({ permissions: { admin: true, push: true } }) : undefined));
  await assert.rejects(probe(OPTIONS, admin.io), /not admin/);
});

test("refusals count only when GitHub gives the expected reason", () => {
  assert.equal(pushOutcome(failed("remote: error: GH013: Repository rule violations found"), "main").verdict, "pass");
  assert.equal(pushOutcome(failed("remote: error: GH006: Protected branch update failed"), "main").verdict, "pass");
  assert.equal(pushOutcome(failed("fatal: Authentication failed"), "main").verdict, "unknown");
  assert.equal(pushOutcome(ok(), "main").verdict, "fail");
  assert.equal(mergeOutcome(REFUSED, "merged").verdict, "pass");
  assert.equal(mergeOutcome(failed("gh: Not Found (HTTP 404)"), "merged").verdict, "unknown");
  assert.deepEqual(mergeOutcome(ok(), "merged"), { verdict: "fail", detail: "merged" });
});

test("the secret check passes only when the job stopped before its steps", () => {
  const job = (steps: Job["steps"]): Job[] => [{ name: "secret", status: "completed", conclusion: "failure", steps }];
  assert.equal(secretOutcome(job([])).verdict, "pass");
  assert.equal(secretOutcome(job([{ name: "read", conclusion: "failure" }])).verdict, "fail");
  assert.equal(secretOutcome(job([{ name: "read", conclusion: "success" }])).verdict, "fail");
  assert.equal(secretOutcome([]).verdict, "unknown");
  assert.deepEqual(parseJobs({ jobs: [{ name: "secret", status: "completed", conclusion: null }] }), [{ name: "secret", status: "completed", conclusion: null, steps: [] }]);
});

test("dismissal and the mobile merge read the person's own actions", () => {
  assert.equal(dismissOutcome([{ user: { login: "acme-owner" }, state: "APPROVED" }, { user: { login: "acme-owner" }, state: "DISMISSED" }], "acme-owner").verdict, "pass");
  assert.equal(dismissOutcome([{ user: { login: "other" }, state: "DISMISSED" }], "acme-owner").verdict, "unknown");
  assert.equal(mobileOutcome(false, { merged: true, merged_by: { login: "acme-owner" } }, "acme-owner").verdict, "fail");
  assert.equal(mobileOutcome(true, { merged: true, merged_by: { login: "acme-bot" } }, "acme-owner").verdict, "fail");
  assert.equal(mobileOutcome(true, { merged: false }, "acme-owner").verdict, "fail");
});

test("the agent's token reaches gh and git only for the agent, and git only through its environment", () => {
  const env = { PATH: "/bin", GH_TOKEN: "agent-token", GITHUB_TOKEN: "other" };
  assert.equal(personEnv(env)["GH_TOKEN"], undefined);
  assert.equal(personEnv(env)["GITHUB_TOKEN"], undefined);
  assert.equal(agentEnv(env, "agent-token")["GH_TOKEN"], "agent-token");
  assert.equal(agentEnv(env, "agent-token")["GITHUB_TOKEN"], undefined);
  const git = gitEnv(env, "agent-token");
  assert.equal(git["GH_TOKEN"], undefined);
  assert.equal(git["GIT_CONFIG_VALUE_0"], "");
  assert.equal(git["GIT_CONFIG_VALUE_1"], `AUTHORIZATION: basic ${Buffer.from("x-access-token:agent-token").toString("base64")}`);
});

test("the probe starts only in the person's own interactive terminal, with the agent's token", () => {
  const env = { GH_TOKEN: "t" };
  assert.deepEqual(checkStart(["acme/probe"], env, true), { repo: "acme/probe", token: "t" });
  const refused = (args: string[], environment: NodeJS.ProcessEnv, interactive: boolean, code: number): void =>
    assert.throws(() => checkStart(args, environment, interactive), (error: Error) => error instanceof CliError && error.code === code);
  refused([], env, true, EXIT.usage);
  refused(["acme"], env, true, EXIT.usage);
  refused(["acme/probe"], { ...env, CLAUDECODE: "1" }, true, EXIT.failed);
  refused(["acme/probe"], env, false, EXIT.failed);
  refused(["acme/probe"], {}, true, EXIT.failed);
});
