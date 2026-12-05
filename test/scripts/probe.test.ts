import assert from "node:assert/strict";
import { test } from "node:test";
import { checkStart } from "../../scripts/probe.ts";
import { afterChecks, dismissOutcome, formatChecklist, mergeOutcome, mobileOutcome, parseJobs, pass, pushOutcome, requestOutcome, secretOutcome, updateOutcome, type Job, type Result } from "../../scripts/probe/checks.ts";
import { CALLED_FILE, probe, WORKFLOW_FILE, type Io, type Options, type Who } from "../../scripts/probe/flow.ts";
import { agentEnv, gitEnv, personEnv } from "../../scripts/probe/identity.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import type { RunResult } from "../../src/lib/exec.ts";

const ok = (value: unknown = {}): RunResult => ({ code: 0, stdout: typeof value === "string" ? value : JSON.stringify(value), stderr: "", timedOut: false });
const failed = (stderr: string): RunResult => ({ code: 1, stdout: "", stderr, timedOut: false });
const REFUSED = failed("gh: Repository rule violations found (HTTP 405)");
const PASSED = [{ name: "verify / verify", status: "completed", conclusion: "success", steps: [] }];
const OPTIONS: Options = { repo: "acme/probe", id: "1", secret: "s3cr3t-value", runTries: 3, reviewTries: 3 };
const MERGE_MAIN = "pull --quiet --no-rebase --no-ff --no-edit origin main";

interface Call {
  who: Who | "git" | "write";
  args: string;
  input?: string;
}

/**
 * A GitHub that enforces the whole ruleset, keeps an approval across a merge of the default branch and lets that PR
 * merge; `override` changes one answer. The PRs are #7 (the probe's) and #8 (the second); the pushed commits are aaa
 * (#7), ccc (#8), bbb (#7's second push) and ddd (the merge of the default branch into #8).
 */
function fakeGitHub(override: (call: Call) => RunResult | undefined = () => undefined, answers: boolean[] = [true, true]) {
  const calls: Call[] = [];
  const said: string[] = [];
  const heads = ["aaa", "ccc", "bbb", "ddd"];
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
    if (args.includes("--method POST repos/acme/probe/pulls ")) {
      const number = args.includes(" -f head=honsha-probe-1-update ") ? 8 : 7;
      return ok({ number, html_url: `https://github.com/acme/probe/pull/${number}` });
    }
    if (args.includes("/merge")) return (merges += 1, REFUSED);
    if (args === "api repos/acme/probe/pulls/7/reviews") return ok([{ user: { login: "acme-owner" }, state: "DISMISSED" }]);
    if (args === "api repos/acme/probe/pulls/8/reviews") return ok([{ user: { login: "acme-owner" }, state: "APPROVED" }]);
    const run = /^api repos\/acme\/probe\/actions\/runs\?head_sha=(bbb|ddd)&event=pull_request$/.exec(args);
    if (run) return ok({ workflow_runs: [{ id: run[1] === "bbb" ? 9 : 10, name: "honsha-probe", status: "completed" }] });
    if (/^api repos\/acme\/probe\/actions\/runs\/(9|10)\/jobs$/.test(args)) {
      return ok({ jobs: [...PASSED, { name: "secret", status: "completed", conclusion: "failure", steps: [] }] });
    }
    if (args === "api repos/acme/probe/pulls/7/requested_reviewers") return ok({ users: [{ login: "acme-owner" }], teams: [] });
    if (args === "api repos/acme/probe/pulls/7") return ok({ merged: true, merged_by: { login: "acme-owner" } });
    // A failed check that is not required, as the job "secret", makes a mergeable PR "unstable".
    if (args === "api repos/acme/probe/pulls/8") return ok({ mergeable: true, mergeable_state: "unstable" });
    if (args === "push --quiet origin HEAD:refs/heads/main") return failed("remote: error: GH013: Repository rule violations found for refs/heads/main.\n");
    if (args === "rev-parse HEAD") return ok(`${heads.shift() ?? "zzz"}\n`);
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
    write: (file, content) => {
      calls.push({ who: "write", args: file });
      written.set(file, content);
    },
    ask: () => Promise.resolve(answers.shift() ?? false),
    say: (text) => void said.push(text),
    wait: () => Promise.resolve(),
  };
  return { io, calls, said, written, merges: () => merges };
}

test("a GitHub that enforces the ruleset passes all eight checks", async () => {
  const github = fakeGitHub();
  const { setup, results } = await probe(OPTIONS, github.io);
  const checklist = formatChecklist("probe", results);
  assert.equal(checklist.ok, true, checklist.text);
  assert.match(checklist.text, /\n8 of 8 checks passed\.\n$/);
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
  assert.deepEqual(by("--add-reviewer"), new Set(["agent"]));
  assert.deepEqual(by("api repos/acme/probe/pulls/8"), new Set(["person", "agent"]));
  assert.deepEqual(by("api repos/acme/probe/pulls/8/reviews"), new Set(["agent"]));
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
  const pull = (branch: string): string[] =>
    write("agent", "POST", "pulls", `title=Honsha probe ${branch}`, `head=${branch}`, "base=main", "body=Opened by the Honsha probe to test this repository's ruleset.");
  assert.deepEqual(writes, [
    [...write("person", "PUT", "environments/honsha-probe"), "--input", "-"],
    write("person", "POST", "environments/honsha-probe/deployment-branch-policies", "name=main", "type=branch"),
    pull("honsha-probe-1"),
    pull("honsha-probe-1-update"),
    write("agent", "POST", "statuses/aaa", "state=success", "context=verify / verify", "description=Posted by the agent account, not by GitHub Actions"),
    write("person", "POST", "pulls/7/reviews", "event=APPROVE", "commit_id=aaa"),
    write("person", "POST", "pulls/8/reviews", "event=APPROVE", "commit_id=ccc"),
    write("agent", "PUT", "pulls/7/merge", "merge_method=squash", "sha=aaa"),
    write("agent", "PUT", "pulls/7/merge", "merge_method=squash", "sha=bbb"),
  ]);
});

test("both branches start from the default branch, and only the probe's PR carries the workflow", async () => {
  const github = fakeGitHub();
  await probe(OPTIONS, github.io);
  const at = (args: string): number => github.calls.findIndex((call) => call.args === args);
  const first = at("switch --quiet --create honsha-probe-1 origin/main");
  const second = at("switch --quiet --create honsha-probe-1-update origin/main");
  assert.ok(first >= 0 && second > first);
  const writes = (from: number, to: number): string[] => github.calls.slice(from, to).filter((call) => call.who === "write").map((call) => call.args);
  assert.deepEqual(writes(first, second), [WORKFLOW_FILE, CALLED_FILE, "honsha-probe/honsha-probe-1.txt"]);
  assert.deepEqual(writes(second, at("switch --quiet main")), ["honsha-probe/honsha-probe-1-update.txt"]);
});

test("the agent requests the person's review with gh pr edit --add-reviewer, after the dismissal and before the step on GitHub Mobile", async () => {
  const github = fakeGitHub();
  let toldAt = -1;
  const say = (text: string): void => {
    if (text.includes("GitHub Mobile")) toldAt = github.calls.length;
  };
  const { results } = await probe(OPTIONS, { ...github.io, say });
  assert.deepEqual([results.request?.verdict, results.mobile?.verdict], ["pass", "pass"]);
  const requests = github.calls.filter((call) => call.args.includes("--add-reviewer"));
  assert.deepEqual(requests, [{ who: "agent", args: "pr edit 7 --repo acme/probe --add-reviewer acme-owner" }]);
  const requested = github.calls.findIndex((call) => call.args.includes("--add-reviewer"));
  const read = github.calls.findIndex((call) => call.args === "api repos/acme/probe/pulls/7/requested_reviewers");
  const last = (args: string): number => github.calls.findLastIndex((call) => call.args === args);
  // After the approval and the read that found it dismissed: the approval would have spent an earlier request.
  assert.ok(requested > last("api --method POST repos/acme/probe/pulls/7/reviews -f event=APPROVE -f commit_id=aaa"));
  assert.ok(requested > last("api repos/acme/probe/pulls/7/reviews"));
  assert.ok(requested < read && read < toldAt);
});

test("a review request GitHub does not list fails the request check, and the person is not sent to GitHub Mobile", async () => {
  const github = fakeGitHub((call) => (call.args.endsWith("/requested_reviewers") ? ok({ users: [{ login: "acme-bot" }], teams: [] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.request?.verdict, "fail");
  assert.match(results.request?.detail ?? "", /requested/);
  assert.deepEqual([results.mobile, results.update], [undefined, undefined]);
  assert.ok(github.said.every((text) => !text.includes("GitHub Mobile")));
  assert.ok(github.calls.every((call) => call.args !== "api repos/acme/probe/pulls/7" && call.args !== MERGE_MAIN));
});

test("after the mobile merge, the agent merges the default branch into the second PR, pushes it and reads it once its checks ran", async () => {
  const github = fakeGitHub();
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.update?.verdict, "pass");
  assert.match(results.update?.detail ?? "", /APPROVED.*unstable/);
  const at = (args: string): number => github.calls.findIndex((call) => call.args === args);
  const merge = at(MERGE_MAIN);
  assert.ok(at("api --method POST repos/acme/probe/pulls/8/reviews -f event=APPROVE -f commit_id=ccc") < at("api repos/acme/probe/pulls/7"));
  assert.ok(at("api repos/acme/probe/pulls/7") < merge);
  assert.deepEqual(github.calls.slice(merge - 1, merge + 3).map((call) => call.args), [
    "switch --quiet honsha-probe-1-update",
    MERGE_MAIN,
    "push --quiet origin HEAD:refs/heads/honsha-probe-1-update",
    "rev-parse HEAD",
  ]);
  assert.ok(at("api repos/acme/probe/actions/runs?head_sha=ddd&event=pull_request") > merge);
  assert.ok(at("api repos/acme/probe/pulls/8") > at("api repos/acme/probe/actions/runs/10/jobs"));
});

test("an approval dismissed or a merge blocked by the merge of the default branch fails the update check", async () => {
  const dismissed = fakeGitHub((call) => (call.args === "api repos/acme/probe/pulls/8/reviews" ? ok([{ user: { login: "acme-owner" }, state: "APPROVED" }, { user: { login: "acme-owner" }, state: "DISMISSED" }]) : undefined));
  assert.equal((await probe(OPTIONS, dismissed.io)).results.update?.verdict, "fail");
  const blocked = fakeGitHub((call) => (call.args === "api repos/acme/probe/pulls/8" ? ok({ mergeable: true, mergeable_state: "blocked" }) : undefined));
  const { results } = await probe(OPTIONS, blocked.io);
  assert.equal(results.update?.verdict, "fail");
  assert.match(results.update?.detail ?? "", /APPROVED.*blocked/);
  assert.equal(formatChecklist("probe", results).ok, false);
});

test("the mergeable state is read again while GitHub still computes it", async () => {
  let reads = 0;
  const github = fakeGitHub((call) => {
    if (call.args !== "api repos/acme/probe/pulls/8") return undefined;
    reads += 1;
    return ok(reads === 1 ? { mergeable: null, mergeable_state: "unknown" } : { mergeable: true, mergeable_state: "clean" });
  });
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.update?.verdict, "pass");
  assert.equal(reads, 2);
});

test("required checks that did not pass after the merge of the default branch leave the update check undecided", async () => {
  const github = fakeGitHub((call) => (call.args === "api repos/acme/probe/actions/runs/10/jobs" ? ok({ jobs: [{ ...PASSED[0], conclusion: "failure" }] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.equal(results.update?.verdict, "unknown");
  assert.match(results.update?.detail ?? "", /did not all pass/);
  assert.ok(github.calls.every((call) => call.args !== "api repos/acme/probe/pulls/8"));
});

test("a mobile merge the person does not confirm ends the probe before the merge of the default branch", async () => {
  const github = fakeGitHub(undefined, [true, false]);
  const { results } = await probe(OPTIONS, github.io);
  assert.deepEqual([results.mobile?.verdict, results.update], ["fail", undefined]);
  assert.ok(github.calls.every((call) => call.args !== MERGE_MAIN));
  assert.match(formatChecklist("probe", results).text, /not reached/);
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
  assert.equal(github.merges(), 1);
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
  assert.equal(github.calls.filter((call) => call.args === "api repos/acme/probe/pulls/7/reviews").length, OPTIONS.reviewTries);
});

test("no finished run leaves secret and merge undecided instead of passing them", async () => {
  const github = fakeGitHub((call) => (call.args.startsWith("api repos/acme/probe/actions/runs?") ? ok({ workflow_runs: [] }) : undefined));
  const { results } = await probe(OPTIONS, github.io);
  assert.deepEqual([results.secret?.verdict, results.merge?.verdict, results.request, results.mobile], ["unknown", "unknown", undefined, undefined]);
  assert.equal(github.merges(), 1);
  assert.equal(github.calls.filter((call) => call.args.startsWith("api repos/acme/probe/actions/runs?")).length, OPTIONS.runTries);
});

test("the same account on both sides, or a person who says no, stops before any change", async () => {
  const same = fakeGitHub((call) => (call.args === "api user" ? ok({ login: "acme-bot" }) : undefined));
  await assert.rejects(probe(OPTIONS, same.io), /same account/);
  const declined = fakeGitHub(undefined, [false]);
  await assert.rejects(probe(OPTIONS, declined.io), /nothing was changed/);
  assert.ok(declined.calls.every((call) => !call.args.includes("--method") && call.who !== "git" && call.who !== "write"));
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

test("a merge is tried, or a PR read, only once every required check passed", async () => {
  const job = (name: string, conclusion: string): Job => ({ name, conclusion, steps: [] });
  let decided = 0;
  const decide = (): Promise<Result> => ((decided += 1), Promise.resolve(pass("decided")));
  assert.equal((await afterChecks([job("verify / verify", "success"), job("secret", "failure")], decide)).verdict, "pass");
  assert.equal((await afterChecks([job("verify / verify", "failure")], decide)).verdict, "unknown");
  assert.equal((await afterChecks([job("verify", "success")], decide)).verdict, "unknown");
  assert.equal((await afterChecks(undefined, decide)).verdict, "unknown");
  assert.equal(decided, 1);
});

test("the secret check passes only when the job stopped before its steps", () => {
  const job = (steps: Job["steps"]): Job[] => [{ name: "secret", conclusion: "failure", steps }];
  assert.equal(secretOutcome(job([])).verdict, "pass");
  assert.equal(secretOutcome(job([{ name: "read", conclusion: "failure" }])).verdict, "fail");
  assert.equal(secretOutcome(job([{ name: "read", conclusion: "success" }])).verdict, "fail");
  assert.equal(secretOutcome([]).verdict, "unknown");
  assert.deepEqual(parseJobs({ jobs: [{ name: "secret", status: "completed", conclusion: null }] }), [{ name: "secret", conclusion: null, steps: [] }]);
  assert.deepEqual(parseJobs({ jobs: "none" }), []);
});

test("dismissal, the review request, the mobile merge and the update read the person's own reviews and requests", () => {
  const review = (login: string, state: string): unknown => ({ user: { login }, state });
  assert.equal(dismissOutcome([review("acme-owner", "APPROVED"), review("acme-owner", "DISMISSED")], "acme-owner").verdict, "pass");
  assert.equal(dismissOutcome([review("other", "DISMISSED")], "acme-owner").verdict, "unknown");
  assert.equal(requestOutcome({ users: [{ login: "acme-owner" }], teams: [] }, "acme-owner").verdict, "pass");
  assert.equal(requestOutcome({ users: [], teams: [{ slug: "acme-owner" }] }, "acme-owner").verdict, "fail");
  assert.equal(requestOutcome([{ login: "acme-owner" }], "acme-owner").verdict, "fail");
  assert.equal(mobileOutcome(false, { merged: true, merged_by: { login: "acme-owner" } }, "acme-owner").verdict, "fail");
  assert.equal(mobileOutcome(true, { merged: true, merged_by: { login: "acme-bot" } }, "acme-owner").verdict, "fail");
  assert.equal(mobileOutcome(true, { merged: false }, "acme-owner").verdict, "fail");
  const approved = [review("acme-owner", "APPROVED")];
  assert.equal(updateOutcome(approved, "clean", "acme-owner").verdict, "pass");
  assert.equal(updateOutcome(approved, "unstable", "acme-owner").verdict, "pass");
  assert.equal(updateOutcome(approved, "blocked", "acme-owner").verdict, "fail");
  assert.equal(updateOutcome([...approved, review("acme-owner", "DISMISSED")], "clean", "acme-owner").verdict, "fail");
  assert.equal(updateOutcome(approved, "unknown", "acme-owner").verdict, "unknown");
  assert.equal(updateOutcome(approved, "dirty", "acme-owner").verdict, "unknown");
  assert.equal(updateOutcome([review("other", "APPROVED")], "clean", "acme-owner").verdict, "unknown");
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
