import assert from "node:assert/strict";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { hostOf, type Limits, type Run, type spawner } from "../../base/host.ts";
import type { Host } from "../../base/module.ts";
import { type Project, projectAt } from "../../base/project.ts";
import { lineOf } from "../../base/report.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { upkeepOfSecurity } from "../security/project.ts";
import { hostLines } from "../setup/host-lines.ts";
import { asked } from "./github.ts";
import { limits } from "./limits.ts";

isolateGit();

/** What GitHub answers at each address: a text is an error of gh's. */
type Answers = Record<string, object | string>;

const REFUSED = "gh: API rate limit exceeded for user ID 1. (HTTP 403)";
const NOT_FOUND = "gh: Not Found (HTTP 404)";

const AS_WANTED = {
  private: false,
  default_branch: "main",
  admin: false,
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  squash_merge_commit_title: "PR_TITLE",
  delete_branch_on_merge: true,
};
const RULES = ["deletion", "non_fast_forward", "pull_request"].map((type) => ({ type, checks: [], ruleset_id: 1 }));
const READING = { commit_sha: "a".repeat(40), created_at: new Date().toISOString(), error: "", category: null };

/** By the end of the address, without its options. */
const OF_ALL: Answers = {
  "{repo}": AS_WANTED,
  "rules/branches/main": RULES,
  "vulnerability-alerts": NOT_FOUND,
  "code-scanning/alerts": [],
  "code-scanning/analyses": [READING],
  "dependabot/alerts": [],
};

/** GitHub as gh reaches it, with nothing that is started. */
function gitHub(changed: Answers = {}, held: Limits | undefined = limits()) {
  const answers = { ...OF_ALL, ...changed };
  const log: string[] = [];
  let open = 0;
  let most = 0;
  const answer = (args: string[]): ReturnType<Run> => {
    const address = args.find((each) => each.startsWith("repos/")) ?? "";
    const path = address.replace(/^repos\/\{owner\}\//, "").replace(/\?.*$/, "");
    log.push(address);
    const [, given = NOT_FOUND] = Object.entries(answers).find(([end]) => path.endsWith(end)) ?? [];
    if (typeof given === "string") return { status: 1, stdout: "", stderr: `${given}\n` };
    // gh prints the lines of a list that is asked for page by page, and the count of one that is only counted.
    const isLines = args.includes("--paginate");
    const isCount = args.at(-1)?.includes("then length") === true;
    const body = isLines ? "" : `${JSON.stringify(isCount && Array.isArray(given) ? given.length : given)}\n`;
    return { status: 0, stdout: `HTTP/2.0 200 OK\nServer: github.com\r\n\r\n${body}`, stderr: "" };
  };
  const start: typeof spawner = () =>
    Object.assign((args: string[]) => answer(args), {
      beside() {
        const waiting: { id: number; args: string[] }[] = [];
        return {
          start(id: number, args: string[]) {
            waiting.push({ id, args });
            most = Math.max(most, (open += 1));
          },
          next() {
            const first = waiting.shift();
            if (first === undefined) return null;
            open -= 1;
            return { id: first.id, ended: answer(first.args) };
          },
          close() {},
        };
      },
    });
  const known = hostOf({ provider: "github" }) ?? assert.fail("GitHub is no host");
  const host: Host = { ...known, asked: (root, seconds) => asked(root, seconds, start, held) };
  return { host, start, asked: () => log.splice(0), most: () => most };
}

function onGitHub(): Project {
  const root = joinedProject({ provider: "github", public: true });
  mustGit(root, "remote", "add", "origin", "https://github.com/me/hello.git");
  return projectAt(root);
}

const doctorSays = (host: Host, project: Project): string[] => hostLines(host, project).map(lineOf);
const upkeepSays = (host: Host, project: Project): string[] =>
  upkeepOfSecurity(
    project,
    () => ({ what: "dependencies", scanner: "osv-scanner", state: "clean", detail: "none", log: null }),
    () => host,
  ).map(lineOf);

const addresses = (questions: string[]): string[] =>
  questions.map((each) => each.replace(/^repos\/\{owner\}\/\{repo\}\/?/, "").replace(/\?.*$/, "")).toSorted();

test("the doctor asks each address once, two at a time at most, and the setting that waits for an answer after it", () => {
  const { host, asked: questions, most } = gitHub();
  const lines = doctorSays(host, onGitHub());
  const all = questions();
  assert.deepEqual(addresses(all), ["", "dependabot/alerts", "rules/branches/main", "vulnerability-alerts"]);
  assert.equal(all.at(-1), "repos/{owner}/{repo}/dependabot/alerts?per_page=1");
  assert.equal(most(), 2);
  assert.deepEqual(
    lines.map((line) => line.split(" ")[0]),
    ["ok", "ok", "unknown", "unknown", "ok", "ok"],
  );
});

test("the upkeep asks each address once, two at a time at most, and the readings of the code after them", () => {
  const { host, asked: questions, most } = gitHub();
  const lines = upkeepSays(host, onGitHub());
  const all = questions();
  assert.deepEqual(addresses(all), ["", "code-scanning/alerts", "code-scanning/analyses", "dependabot/alerts"]);
  assert.match(all.at(-1) ?? "", /\/analyses\?/);
  assert.equal(most(), 2);
  assert.deepEqual(
    lines.map((line) => line.split(" ")[0]),
    ["ok", "ok"],
  );
});

test("who asks for one thing alone has nothing else asked", () => {
  const { host, asked: questions } = gitHub();
  const { root } = onGitHub();
  assert.equal(host.asked(root).readers(), "anyone");
  assert.deepEqual(questions(), ["repos/{owner}/{repo}"]);
});

const NOT_READ = /it refused for a limit of its requests, and when it can be asked again is not known/;

test("a refusal for a limit stops the questions of the doctor, and what was not read is said not to be known", () => {
  const { host, asked: questions } = gitHub({ "{repo}": REFUSED });
  const lines = doctorSays(host, onGitHub());
  // The second was open already, and was answered.
  assert.deepEqual(addresses(questions()), ["", "rules/branches/main"]);
  for (const line of lines) assert.match(line, /^unknown /);
  assert.equal(lines.filter((line) => NOT_READ.test(line)).length, lines.length);
});

test("a refusal of the last question is said as one for a limit, though GitHub hid the answer before it", () => {
  const { host } = gitHub({ "dependabot/alerts": REFUSED });
  assert.match(doctorSays(host, onGitHub())[4] ?? "", NOT_READ);
  const other = gitHub({ "rules/branches/main": [], "branches/main/protection": NOT_FOUND, "branches/main": REFUSED });
  const lines = doctorSays(other.host, onGitHub());
  for (const at of [2, 3]) assert.match(lines[at] ?? "", NOT_READ);
});

test("a refusal for a limit stops the questions of the upkeep, and neither the warnings nor the code pass for clean", () => {
  for (const [refused, last] of [
    ["dependabot/alerts", ["code-scanning/alerts", "dependabot/alerts"]],
    ["code-scanning/analyses", ["", "code-scanning/alerts", "code-scanning/analyses", "dependabot/alerts"]],
  ] as const) {
    const { host, asked: questions } = gitHub({ [refused]: REFUSED });
    const lines = upkeepSays(host, onGitHub());
    assert.deepEqual(addresses(questions()), last);
    const code = lines.at(-1) ?? "";
    assert.match(code, /^unknown {2}what GitHub \(CodeQL\) finds in the code: /);
    assert.match(code, NOT_READ);
    if (refused === "dependabot/alerts")
      assert.match(
        lines.at(-2) ?? "",
        /^unknown {2}what GitHub \(Dependabot alerts\) warns of .+: it refused for a limit/,
      );
  }
});

// The last one: what GitHub refused holds for the rest of the process.
test("a command that asks from time to time asks nothing more while GitHub refuses", () => {
  const { start, asked: questions } = gitHub({ pulls: REFUSED });
  const { root } = onGitHub();
  const ask = () => asked(root, 60, start).pullRequest("work/0007-add-login", "main");
  assert.match(JSON.stringify(ask()), NOT_READ);
  assert.equal(questions().length, 1);
  assert.match(JSON.stringify(ask()), NOT_READ);
  assert.match(JSON.stringify(asked(root, 60, start).check("abc", "check")), NOT_READ);
  assert.deepEqual(questions(), []);
});
