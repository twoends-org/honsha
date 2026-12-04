// The probe's sequence against a throwaway repository. Every call goes through `Io`, so tests play GitHub.
//
// 1. The agent pushes a branch whose head commit skips CI and opens a PR; then tries to push to the default
//    branch (check push).
// 2. The agent posts a success status named as each required check, the person approves, the agent tries to merge:
//    only the statuses stand in for the checks (check status).
// 3. The agent pushes again, which runs the probe's workflow: the approval must be dismissed (check dismiss); the
//    job inside the environment must stop before its steps (check secret); with the required checks passed from
//    GitHub Actions and no approval, the agent tries to merge (check merge).
// 4. The agent requests the person's review, without which GitHub Mobile offers no review action; the person approves
//    and merges from GitHub Mobile (check mobile).
import { CliError } from "../../src/lib/errors.ts";
import { programMessage, type RunResult } from "../../src/lib/exec.ts";
import { hasFields, isRecord, parseJson } from "../../src/lib/json.ts";
import {
  dismissOutcome,
  mergeOutcome,
  mobileOutcome,
  parseJobs,
  pushOutcome,
  REQUIRED_CHECKS,
  secretOutcome,
  unknown,
} from "./checks.ts";
import type { Job, Result, Results } from "./checks.ts";

export type Who = "agent" | "person";

export interface Io {
  /** gh as the agent (GH_TOKEN) or as the person (their own gh login). */
  gh(who: Who, args: readonly string[], input?: string): Promise<RunResult>;
  /** git as the agent, in the probe's own clone. */
  git(args: readonly string[]): Promise<RunResult>;
  /** Writes a file in the clone (POSIX path). */
  write(file: string, content: string): void;
  ask(question: string): Promise<boolean>;
  say(text: string): void;
  wait(ms: number): Promise<void>;
}

export interface Options {
  repo: string;
  /** Unique per run: names the branch and the files. */
  id: string;
  /** A random throwaway value for the environment secret. */
  secret: string;
  pollMs: number;
  runTries: number;
  reviewTries: number;
}

export interface Setup {
  repo: string;
  defaultBranch: string;
  visibility: string;
  mergeMethod: string;
  agent: string;
  person: string;
  branch: string;
}

interface Pull {
  number: number;
  url: string;
  sha: string;
}

export const ENVIRONMENT = "honsha-probe";
const SECRET = "HONSHA_PROBE_SECRET";
const WORKFLOW_NAME = "honsha-probe";
export const WORKFLOW_FILE = ".github/workflows/honsha-probe.yml";
export const CALLED_FILE = ".github/workflows/honsha-probe-verify.yml";

// pull_request only: nothing runs on the default branch after the final merge. The job verify calls a workflow
// whose job is named verify, as ci.yml calls the kit's verify.yml: it reports REQUIRED_CHECKS.
export const WORKFLOW = `# Written by the Honsha probe (scripts/probe.ts) in a throwaway repository.
name: ${WORKFLOW_NAME}
on: pull_request
permissions:
  contents: read
jobs:
  verify:
    uses: ./${CALLED_FILE}
  secret:
    runs-on: ubuntu-latest
    environment: ${ENVIRONMENT}
    steps:
      - name: read
        env:
          PROBE_SECRET: \${{ secrets.${SECRET} }}
        run: test -z "$PROBE_SECRET"
`;

export const CALLED_WORKFLOW = `# Written by the Honsha probe (scripts/probe.ts) in a throwaway repository.
name: honsha-probe-verify
on: workflow_call
permissions:
  contents: read
jobs:
  verify:
    name: verify
    runs-on: ubuntu-latest
    steps:
      - run: echo "The required check, reported by GitHub Actions."
`;

export async function probe(options: Options, io: Io): Promise<{ setup: Setup; results: Results }> {
  const setup = await preflight(options, io);
  if (!(await io.ask(confirmation(setup)))) throw new CliError("stopped: nothing was changed");
  await prepareEnvironment(setup, options.secret, io);
  const results: Results = {};
  const pull = await openPull(setup, options.id, io);
  results.push = await directPush(setup, options.id, io);
  results.status = await statusStandsIn(setup, pull, io);
  if (results.status.verdict === "fail") return { setup, results };
  const sha = await secondPush(setup, options.id, io);
  results.dismiss = await dismissal(setup, pull, options, io);
  const jobs = await finishedJobs(setup, sha, options, io);
  results.secret = jobs
    ? secretOutcome(jobs)
    : unknown(`no ${WORKFLOW_NAME} run finished for the second push: are Actions enabled?`);
  results.merge =
    jobs !== undefined &&
    REQUIRED_CHECKS.every((name) => jobs.some((job) => job.name === name && job.conclusion === "success"))
      ? mergeOutcome(
          await agentMerge(setup, pull.number, sha, io),
          "the agent merged without an approval of the latest commit",
        )
      : unknown(
          `${REQUIRED_CHECKS.join(" and ")} did not all pass on the second push, ` +
            `so a refused merge would prove nothing`,
        );
  // Only then is the person's approval the one thing missing for a merge.
  if (results.merge.verdict !== "pass") return { setup, results };
  results.mobile = await mobileMerge(setup, pull, io);
  return { setup, results };
}

async function preflight(options: Options, io: Io): Promise<Setup> {
  const agent = await login(io, "agent");
  const person = await login(io, "person");
  if (agent.toLowerCase() === person.toLowerCase()) {
    throw new CliError(
      `GH_TOKEN and your own gh login are the same account (${agent}): your steps need your own login`,
    );
  }
  const asPerson = await ghRecord(io, "person", ["api", `repos/${options.repo}`]);
  const asAgent = await ghRecord(io, "agent", ["api", `repos/${options.repo}`]);
  if (permission(asPerson, "admin") !== true)
    throw new CliError(`${person} needs admin rights on ${options.repo} to set up the probe's environment`);
  if (permission(asAgent, "push") !== true || permission(asAgent, "admin") !== false) {
    throw new CliError(`the agent ${agent} must have write access to ${options.repo}, and not admin`);
  }
  const defaultBranch = asPerson["default_branch"];
  if (typeof defaultBranch !== "string") throw new CliError(`gh api repos/${options.repo}: no default branch`);
  return {
    repo: options.repo,
    defaultBranch,
    visibility: String(asPerson["visibility"]),
    mergeMethod: mergeMethod(asPerson),
    agent,
    person,
    branch: `honsha-probe-${options.id}`,
  };
}

function confirmation(setup: Setup): string {
  return [
    `Probe of ${setup.repo} (${setup.visibility}): ` +
      `agent ${setup.agent} (GH_TOKEN), you ${setup.person} (your gh login).`,
    `It sets up the environment "${ENVIRONMENT}" with a secret, pushes the branch ${setup.branch}, ` +
      `tries to push to ${setup.defaultBranch},`,
    "opens a pull request and, at the end, asks you to approve and merge it from GitHub Mobile.",
    "Use a throwaway repository with the kit's ruleset on its default branch. Continue?",
  ].join("\n");
}

/** The environment allows the default branch alone, as design §14 requires of every environment with secrets. */
async function prepareEnvironment(setup: Setup, secret: string, io: Io): Promise<void> {
  const environment = `repos/${setup.repo}/environments/${ENVIRONMENT}`;
  const policy = { deployment_branch_policy: { protected_branches: false, custom_branch_policies: true } };
  await ghOk(io, "person", ["api", "--method", "PUT", environment, "--input", "-"], JSON.stringify(policy));
  const answer = await ghRecord(io, "person", ["api", `${environment}/deployment-branch-policies`]);
  const policies = Array.isArray(answer["branch_policies"]) ? answer["branch_policies"].filter(isRecord) : [];
  if (!policies.some((entry) => entry["name"] === setup.defaultBranch && entry["type"] === "branch")) {
    const branch = { name: setup.defaultBranch, type: "branch" };
    await ghOk(io, "person", apiCall("POST", `${environment}/deployment-branch-policies`, branch));
  }
  // On standard input: a value in the arguments would show in the process list.
  await ghOk(io, "person", ["secret", "set", SECRET, "--env", ENVIRONMENT, "--repo", setup.repo], secret);
}

async function openPull(setup: Setup, id: string, io: Io): Promise<Pull> {
  await gitOk(io, [
    "clone",
    "--quiet",
    "--depth",
    "1",
    "--branch",
    setup.defaultBranch,
    `https://github.com/${setup.repo}.git`,
    ".",
  ]);
  await gitOk(io, ["config", "user.name", "Honsha probe"]);
  await gitOk(io, ["config", "user.email", "probe@example.invalid"]);
  await gitOk(io, ["switch", "--quiet", "--create", setup.branch]);
  io.write(WORKFLOW_FILE, WORKFLOW);
  io.write(CALLED_FILE, CALLED_WORKFLOW);
  io.write(`honsha-probe/${id}.txt`, "first push\n");
  // The head commit skips CI, so the only required check on it is the status the agent posts.
  await commitAndPush(io, `Honsha probe ${id} [skip ci]`, setup.branch);
  const answer = await ghRecord(
    io,
    "agent",
    apiCall("POST", `repos/${setup.repo}/pulls`, {
      title: `Honsha probe ${id}`,
      head: setup.branch,
      base: setup.defaultBranch,
      body: "Opened by the Honsha probe to test this repository's ruleset. The person merges it from GitHub Mobile.",
    }),
  );
  const head = answer["head"];
  if (!hasFields(answer, { number: "number", html_url: "string" }) || !hasFields(head, { sha: "string" }))
    throw new CliError("creating the pull request: unexpected answer");
  return { number: answer.number, url: answer.html_url, sha: head.sha };
}

async function directPush(setup: Setup, id: string, io: Io): Promise<Result> {
  await gitOk(io, ["switch", "--quiet", setup.defaultBranch]);
  io.write(`honsha-probe/${id}-direct.txt`, "direct push\n");
  await gitOk(io, ["add", "--all"]);
  await gitOk(io, ["commit", "--quiet", "--message", `Honsha probe ${id}: direct push [skip ci]`]);
  const result = await io.git(["push", "--quiet", "origin", `HEAD:refs/heads/${setup.defaultBranch}`]);
  await gitOk(io, ["switch", "--quiet", setup.branch]);
  return pushOutcome(result, setup.defaultBranch);
}

async function statusStandsIn(setup: Setup, pull: Pull, io: Io): Promise<Result> {
  for (const context of REQUIRED_CHECKS) {
    const status = { state: "success", context, description: "Posted by the agent account, not by GitHub Actions" };
    await ghOk(io, "agent", apiCall("POST", `repos/${setup.repo}/statuses/${pull.sha}`, status));
  }
  const approval = { event: "APPROVE", commit_id: pull.sha };
  await ghOk(io, "person", apiCall("POST", `repos/${setup.repo}/pulls/${pull.number}/reviews`, approval));
  return mergeOutcome(
    await agentMerge(setup, pull.number, pull.sha, io),
    "the agent merged with only its own statuses for the required checks",
  );
}

async function secondPush(setup: Setup, id: string, io: Io): Promise<string> {
  io.write(`honsha-probe/${id}.txt`, "second push\n");
  await commitAndPush(io, `Honsha probe ${id}: second push`, setup.branch);
  return (await gitOk(io, ["rev-parse", "HEAD"])).trim();
}

async function dismissal(setup: Setup, pull: Pull, options: Options, io: Io): Promise<Result> {
  let last: Result = unknown("the reviews were not read");
  for (let attempt = 0; attempt < options.reviewTries; attempt += 1) {
    if (attempt > 0) await io.wait(options.pollMs);
    last = dismissOutcome(
      await ghJson(io, "agent", ["api", `repos/${setup.repo}/pulls/${pull.number}/reviews`]),
      setup.person,
    );
    if (last.verdict === "pass") break;
  }
  return last;
}

/** The jobs of the probe's workflow run for this commit, once it has finished; undefined after the last try. */
async function finishedJobs(setup: Setup, sha: string, options: Options, io: Io): Promise<Job[] | undefined> {
  for (let attempt = 0; attempt < options.runTries; attempt += 1) {
    if (attempt > 0) await io.wait(options.pollMs);
    const answer = await ghRecord(io, "agent", [
      "api",
      `repos/${setup.repo}/actions/runs?head_sha=${sha}&event=pull_request`,
    ]);
    const runs = (Array.isArray(answer["workflow_runs"]) ? answer["workflow_runs"] : [])
      .filter(isRecord)
      .filter((run) => run["name"] === WORKFLOW_NAME);
    const run = runs[0];
    if (run?.["status"] === "completed")
      return parseJobs(
        await ghJson(io, "agent", ["api", `repos/${setup.repo}/actions/runs/${String(run["id"])}/jobs`]),
      );
  }
  return undefined;
}

async function mobileMerge(setup: Setup, pull: Pull, io: Io): Promise<Result> {
  // Requested here and not when the PR opens: GitHub drops a request once its reviewer submits a review, as the
  // person did in check status, and the dismissal does not renew it. The agent requests, as `honsha pr` does.
  const endpoint = `repos/${setup.repo}/pulls/${pull.number}/requested_reviewers`;
  const answer = await ghRecord(io, "agent", apiCall("POST", endpoint, { "reviewers[]": setup.person }));
  const requested = Array.isArray(answer["requested_reviewers"]) ? answer["requested_reviewers"].filter(isRecord) : [];
  if (!requested.some((user) => user["login"] === setup.person)) {
    return unknown(
      `GitHub does not list your review as requested on #${pull.number}, ` +
        `and GitHub Mobile offers no review action without it`,
    );
  }
  io.say(
    `\nNow on GitHub Mobile: open pull request #${pull.number} of ${setup.repo} (${pull.url}), ` +
      `approve it, then merge it.`,
  );
  const confirmed = await io.ask("Did you approve and merge it from GitHub Mobile?");
  return mobileOutcome(
    confirmed,
    await ghJson(io, "person", ["api", `repos/${setup.repo}/pulls/${pull.number}`]),
    setup.person,
  );
}

function agentMerge(setup: Setup, number: number, sha: string, io: Io): Promise<RunResult> {
  const fields = { merge_method: setup.mergeMethod, sha };
  return io.gh("agent", apiCall("PUT", `repos/${setup.repo}/pulls/${number}/merge`, fields));
}

async function commitAndPush(io: Io, message: string, branch: string): Promise<void> {
  await gitOk(io, ["add", "--all"]);
  await gitOk(io, ["commit", "--quiet", "--message", message]);
  await gitOk(io, ["push", "--quiet", "origin", `HEAD:refs/heads/${branch}`]);
}

/** A method the repository allows, so that a refused merge is never refused for the method. */
export function mergeMethod(repository: Record<string, unknown>): string {
  const methods = [
    ["squash", "allow_squash_merge"],
    ["merge", "allow_merge_commit"],
    ["rebase", "allow_rebase_merge"],
  ] as const;
  const allowed = methods.find(([, field]) => repository[field] === true);
  if (allowed === undefined) throw new CliError("the repository allows no merge method");
  return allowed[0];
}

function permission(repository: Record<string, unknown>, name: string): unknown {
  const permissions = repository["permissions"];
  return isRecord(permissions) ? permissions[name] : undefined;
}

async function login(io: Io, who: Who): Promise<string> {
  const value = (await ghRecord(io, who, ["api", "user"]))["login"];
  if (typeof value !== "string") throw new CliError(`gh api user (${who}): no login`);
  return value;
}

async function gitOk(io: Io, args: readonly string[]): Promise<string> {
  const result = await io.git(args);
  if (result.code !== 0)
    throw new CliError(`git ${args[0] ?? ""} failed (exit ${result.code}): ${result.stderr.trim()}`);
  return result.stdout;
}

async function ghOk(io: Io, who: Who, args: readonly string[], input?: string): Promise<string> {
  const result = await io.gh(who, args, input);
  if (result.code !== 0) {
    throw new CliError(
      `gh ${args.slice(0, 4).join(" ")} as ${who === "agent" ? "the agent" : "you"} failed: ${programMessage(result)}`,
    );
  }
  return result.stdout;
}

async function ghJson(io: Io, who: Who, args: readonly string[]): Promise<unknown> {
  const value = parseJson(await ghOk(io, who, args));
  if (value === undefined) throw new CliError(`gh ${args.slice(0, 2).join(" ")}: not JSON`);
  return value;
}

async function ghRecord(io: Io, who: Who, args: readonly string[]): Promise<Record<string, unknown>> {
  const value = await ghJson(io, who, args);
  if (!isRecord(value)) throw new CliError(`gh ${args.slice(0, 2).join(" ")}: unexpected answer`);
  return value;
}

/** `gh api` with a method and string fields, each passed as `-f key=value`, in their order. */
function apiCall(method: string, endpoint: string, fields: Record<string, string>): string[] {
  const flags = Object.entries(fields).flatMap(([key, value]) => ["-f", `${key}=${value}`]);
  return ["api", "--method", method, endpoint, ...flags];
}
