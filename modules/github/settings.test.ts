import assert from "node:assert/strict";
import { test } from "node:test";
import type { Ask } from "../../base/host.ts";
import { either, heldToBy, settingsBy, warningsBy } from "./settings.ts";

const printed = (stdout: string) => ({ status: 0, stdout, stderr: "" });
const failed = (stderr: string) => ({ status: 1, stdout: "", stderr });

test("what gh says of a field is one of its two values, and anything else is said not to be known", () => {
  assert.equal(either(printed("true\n"), "some", "anyone"), "some");
  assert.equal(either(printed("false\n"), "some", "anyone"), "anyone");
  assert.deepEqual(either(failed("gh: Not Found (HTTP 404)\nmore\n"), "yes", "no"), {
    unknown: "gh: Not Found (HTTP 404)",
  });
  assert.deepEqual(either(printed("null\n"), "yes", "no"), { unknown: "null" });
  assert.deepEqual(either({ status: 1, stdout: "true\n", stderr: "" }, "yes", "no"), { unknown: "true" });
  assert.deepEqual(either({ status: null, stdout: "", stderr: "" }, "yes", "no"), { unknown: "it gave no answer" });
  // What gh prints is shown with its control characters escaped: a CR would let a terminal draw another line over it.
  assert.deepEqual(either(failed("x\rok       GitHub protects `main`\u001b[K\n"), "yes", "no"), {
    unknown: "x\\u000dok       GitHub protects `main`\\u001b[K",
  });
});

const never = () => assert.fail("nothing calls for it");

test("where GitHub finds no warnings, whether they are off is known only where gh's user administers the repository", () => {
  const notFound = failed("gh: Not Found (HTTP 404)\n");
  assert.equal(warningsBy(printed(""), never), "yes");
  assert.deepEqual(warningsBy(failed("gh: Forbidden (HTTP 403)\nmore\n"), never), {
    unknown: "gh: Forbidden (HTTP 403)",
  });
  assert.equal(
    warningsBy(notFound, () => printed("true\n")),
    "no",
  );
  const hidden = 'GitHub answers "not found" to a user who does not administer the repository, and ';
  assert.deepEqual(
    warningsBy(notFound, () => printed("false\n")),
    {
      unknown: `${hidden}gh's user does not: the person looks for it in the repository's settings, or runs \`honsha host apply\` with the account that does`,
    },
  );
  assert.deepEqual(
    warningsBy(notFound, () => failed("gh: Forbidden (HTTP 403)\n")),
    { unknown: `${hidden}whether gh's user does is not known: gh: Forbidden (HTTP 403)` },
  );
});

const REPOSITORY = "repos/{owner}/{repo}";
const HISTORY = [{ type: "deletion" }, { type: "non_fast_forward" }];
const PLAN = "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)";

/** A GitHub that answers each question by the start of its address, the first that fits, and keeps what is written. */
function gitHub(answers: Record<string, unknown>): { ask: Ask; asked: string[]; written: [string, unknown][] } {
  const asked: string[] = [];
  const written: [string, unknown][] = [];
  const ask: Ask = (args, input) => {
    const writes = args[0] === "--method";
    const question = writes ? `${args[1]} ${args[2]}` : (args[0] ?? "");
    asked.push(question);
    if (writes) written.push([question, input === undefined ? undefined : JSON.parse(input)]);
    const found = Object.keys(answers).find((start) => question.startsWith(start));
    const answer = found === undefined ? (writes ? {} : new Error("gh: Not Found (HTTP 404)")) : answers[found];
    return answer instanceof Error ? failed(`${answer.message}\n`) : printed(`${JSON.stringify(answer)}\n`);
  };
  return { ask, asked, written };
}

const AS_WANTED = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  squash_merge_commit_title: "PR_TITLE",
  delete_branch_on_merge: true,
};

/** How the two settings of the repository itself stand with these fields, by the one question that both read. */
function merging(fields: object) {
  const { ask, asked } = gitHub({ [REPOSITORY]: { ...AS_WANTED, ...fields } });
  const { squash, deletion } = settingsBy(ask, "main");
  const is = [squash.read(), deletion.read()];
  assert.equal(asked.length, 1);
  return is;
}

test("the merge and the branch that is deleted are read of the repository, in one question", () => {
  assert.deepEqual(merging({}), ["yes", "yes"]);
  assert.deepEqual(merging({ allow_merge_commit: true }), ["no", "yes"]);
  assert.deepEqual(merging({ allow_rebase_merge: true }), ["no", "yes"]);
  assert.deepEqual(merging({ squash_merge_commit_title: "COMMIT_OR_PR_TITLE" }), ["no", "yes"]);
  assert.deepEqual(merging({ delete_branch_on_merge: false }), ["yes", "no"]);
  // A user who may not write there is not shown them: what is not shown is not taken as off.
  const hidden = { unknown: "GitHub shows it to whoever may write in the repository, and not to gh's user" };
  assert.deepEqual(merging({ allow_squash_merge: null, delete_branch_on_merge: null }), [hidden, hidden]);
});

test("each writes its own fields alone, and what is read after it is asked again", () => {
  const fields = { ...AS_WANTED, allow_merge_commit: true };
  const { ask, asked, written } = gitHub({ [REPOSITORY]: fields });
  const { squash, deletion } = settingsBy(ask, "main", never);
  squash.read();
  assert.equal(squash.write(), null);
  fields.allow_merge_commit = false;
  squash.read();
  assert.equal(deletion.write(), null);
  const { delete_branch_on_merge, ...merge } = AS_WANTED;
  assert.deepEqual(written, [
    [`PATCH ${REPOSITORY}`, merge],
    [`PATCH ${REPOSITORY}`, { delete_branch_on_merge }],
  ]);
  assert.deepEqual(asked, [REPOSITORY, `PATCH ${REPOSITORY}`, REPOSITORY, `PATCH ${REPOSITORY}`]);
});

const RULES = `${REPOSITORY}/rules/branches/main`;
const CLASSIC = `${REPOSITORY}/branches/main/protection`;
/** A classic protection that holds everyone to all but the pull request, in the form that GitHub gives it. */
const PROTECTION = {
  enforce_admins: { enabled: true },
  allow_deletions: { enabled: false },
  allow_force_pushes: { enabled: false },
};
const NOT_PROTECTED = new Error("gh: Branch not protected (HTTP 404)");

/** How the two settings of the default branch stand with these answers. */
function ruled(answers: Record<string, unknown>) {
  const { history, pullRequest } = settingsBy(gitHub(answers).ask, "main");
  return [history.read(), pullRequest.read()];
}

test("the rules of the branch are those of any ruleset and of its classic protection together", () => {
  assert.deepEqual(ruled({ [RULES]: ["deletion", "non_fast_forward", "pull_request"] }), ["yes", "yes"]);
  assert.deepEqual(ruled({ [RULES]: ["deletion"], [CLASSIC]: { ...PROTECTION, allow_deletions: { enabled: true } } }), [
    "yes",
    "no",
  ]);
  assert.deepEqual(ruled({ [RULES]: [], [CLASSIC]: NOT_PROTECTED }), ["no", "no"]);
  // Who does not administer the repository is not shown a classic protection, but is told whether there is any.
  const branch = `${REPOSITORY}/branches/main`;
  const hidden = new Error("gh: Not Found (HTTP 404)");
  assert.deepEqual(ruled({ [RULES]: [], [CLASSIC]: hidden, [branch]: false }), ["no", "no"]);
  const why = { unknown: "gh: Not Found (HTTP 404)" };
  assert.deepEqual(ruled({ [RULES]: [], [CLASSIC]: hidden, [branch]: true }), [why, why]);
});

test("a classic protection counts for what it holds everyone to", () => {
  const history = ["deletion", "non_fast_forward"];
  assert.deepEqual(heldToBy(PROTECTION), history);
  assert.deepEqual(heldToBy({ ...PROTECTION, allow_deletions: { enabled: true } }), ["non_fast_forward"]);
  assert.deepEqual(heldToBy({ ...PROTECTION, allow_force_pushes: { enabled: true } }), ["deletion"]);
  assert.deepEqual(heldToBy({ ...PROTECTION, enforce_admins: { enabled: false } }), []);
  const asked = (reviews: object) => heldToBy({ ...PROTECTION, required_pull_request_reviews: reviews });
  assert.deepEqual(asked({ required_approving_review_count: 1 }), [...history, "pull_request"]);
  const none = { users: [], teams: [], apps: [] };
  assert.deepEqual(asked({ bypass_pull_request_allowances: none }), [...history, "pull_request"]);
  for (const who of Object.keys(none))
    assert.deepEqual(asked({ bypass_pull_request_allowances: { ...none, [who]: [{ id: 1 }] } }), history, who);
});

test("what the plan of the repository leaves out is said as GitHub says it, whether it is read or written", () => {
  const refused = { refused: PLAN };
  const { history } = settingsBy(gitHub({ [RULES]: new Error(PLAN) }).ask, "main");
  assert.deepEqual(history.read(), refused);
  const late = { [`POST ${REPOSITORY}/rulesets`]: new Error(PLAN), [`${REPOSITORY}/rulesets`]: [] };
  assert.deepEqual(settingsBy(gitHub(late).ask, "main").history.write(), refused);
  // A right that is missing is another thing, and no reason to let it be.
  const rights = "gh: Resource not accessible by personal access token (HTTP 403)";
  assert.deepEqual(settingsBy(gitHub({ [RULES]: new Error(rights) }).ask, "main").history.read(), { unknown: rights });
});

test("the rules go in a ruleset of the plugin's own, which nobody passes, on the branch that the profile names", () => {
  const { ask, written } = gitHub({ [`${REPOSITORY}/rulesets`]: [] });
  assert.equal(settingsBy(ask, "release/next").history.write(), null);
  assert.deepEqual(written, [
    [
      `POST ${REPOSITORY}/rulesets`,
      {
        name: "honsha",
        target: "branch",
        enforcement: "active",
        bypass_actors: [],
        conditions: { ref_name: { include: ["refs/heads/release/next"], exclude: [] } },
        rules: HISTORY,
      },
    ],
  ]);
});

test("where that ruleset is there, the rules and the branches that it has stay, and the missing ones are added", () => {
  const signed = { type: "required_signatures" };
  const { ask, written } = gitHub({
    [`${REPOSITORY}/rulesets/7`]: {
      rules: [signed, HISTORY[0]],
      include: ["refs/heads/old"],
      exclude: ["refs/heads/work/*", "refs/heads/main"],
    },
    [`${REPOSITORY}/rulesets`]: [7],
  });
  assert.equal(settingsBy(ask, "main").pullRequest.write(), null);
  assert.equal(written.length, 1);
  const [question, body] = written[0] as [string, { rules: { type: string }[]; conditions: object }];
  assert.equal(question, `PUT ${REPOSITORY}/rulesets/7`);
  assert.deepEqual(body.rules.slice(0, 2), [signed, HISTORY[0]]);
  assert.partialDeepStrictEqual(body.rules.slice(2), [
    { type: "pull_request", parameters: { required_approving_review_count: 0 } },
  ]);
  assert.deepEqual(body.conditions, {
    ref_name: { include: ["refs/heads/old", "refs/heads/main"], exclude: ["refs/heads/work/*"] },
  });
});

test("an answer that is not what GitHub gives is not known, and stops nothing", () => {
  const { squash, history } = settingsBy(() => printed("<html>Sign in to the proxy</html>\n"), "main");
  const unknown = { unknown: "<html>Sign in to the proxy</html>" };
  assert.deepEqual([squash.read(), history.read(), history.write()], [unknown, unknown, unknown]);
});

test("a ruleset that cannot be read is not written over", () => {
  const forbidden = new Error("gh: Forbidden (HTTP 403)");
  for (const answers of [
    { [`${REPOSITORY}/rulesets`]: forbidden },
    { [`${REPOSITORY}/rulesets/7`]: forbidden, [`${REPOSITORY}/rulesets`]: [7] },
  ]) {
    const { ask, written } = gitHub(answers);
    assert.deepEqual(settingsBy(ask, "main").history.write(), { unknown: "gh: Forbidden (HTTP 403)" });
    assert.deepEqual(written, []);
  }
});

test("the warnings are turned on by a question with no body", () => {
  const { ask, written } = gitHub({});
  assert.equal(settingsBy(ask, "main").warnings.write(), null);
  assert.deepEqual(written, [[`PUT ${REPOSITORY}/vulnerability-alerts`, undefined]]);
});

test("GitHub, which says for a moment what a setting was before its change, is asked again until it says what it took", () => {
  const fields = { ...AS_WANTED, delete_branch_on_merge: false };
  const { ask, asked } = gitHub({ [REPOSITORY]: fields });
  const waited: number[] = [];
  const { deletion } = settingsBy(ask, "main", (ms) => {
    waited.push(ms);
    fields.delete_branch_on_merge = waited.length === 2;
  });
  assert.equal(deletion.read(), "no");
  assert.equal(waited.length, 0);
  assert.equal(deletion.write(), null);
  assert.equal(deletion.read(), "yes");
  assert.deepEqual(waited, [500, 1000]);
  assert.deepEqual(asked, [REPOSITORY, `PATCH ${REPOSITORY}`, REPOSITORY, REPOSITORY, REPOSITORY]);

  // It is not waited for without end, nor where it did not take the change.
  fields.delete_branch_on_merge = false;
  const stays = settingsBy(ask, "main", (ms) => waited.push(ms)).deletion;
  stays.write();
  waited.length = 0;
  assert.equal(stays.read(), "no");
  assert.equal(waited.length, 4);
  const fails = gitHub({ [`PATCH ${REPOSITORY}`]: new Error("gh: Server Error (HTTP 500)"), [REPOSITORY]: fields });
  const { deletion: refused } = settingsBy(fails.ask, "main", never);
  assert.deepEqual(refused.write(), { unknown: "gh: Server Error (HTTP 500)" });
  assert.equal(refused.read(), "no");
});

test("a change that GitHub does not find is said to be another account's to make, where gh's user is no administrator", () => {
  const NOT_FOUND = "gh: Not Found (HTTP 404)";
  const why = (admin: unknown) => {
    const { ask } = gitHub({ [`PATCH ${REPOSITORY}`]: new Error(NOT_FOUND), [REPOSITORY]: admin });
    return settingsBy(ask, "main", never).squash.write();
  };
  assert.deepEqual(why(false), {
    unknown: `${NOT_FOUND}: gh's user does not administer the repository. The person changes to the account that does by \`gh auth switch\`, runs this again, and changes back: every session here works as the account that is active`,
  });
  assert.deepEqual(why(true), { unknown: NOT_FOUND });
  assert.deepEqual(why(new Error("gh: Forbidden (HTTP 403)")), { unknown: NOT_FOUND });
});
