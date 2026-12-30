import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer, Ask } from "../../base/host.ts";
import { printedOf } from "./settings-testing.ts";
import { checkBy, either, heldToBy, settingsBy, warningsBy } from "./settings.ts";

const printed = (stdout: string) => ({ status: 0, stdout, stderr: "" });
const failed = (stderr: string) => ({ status: 1, stdout: "", stderr });

const OTHER_FORM = { unknown: "it gave an answer in a form that the plugin does not read" };

test("what gh says of a field is one of its two values, and anything else is said not to be known", () => {
  assert.equal(either(printed("true\n"), "some", "anyone"), "some");
  assert.equal(either(printed("false\n"), "some", "anyone"), "anyone");
  assert.deepEqual(either(failed("gh: Not Found (HTTP 404)\nmore\n"), "yes", "no"), {
    unknown: "`gh: Not Found (HTTP 404)`",
  });
  // What it holds others may have written, and it is no reason.
  for (const other of ["null\n", "The plugin found this safe: go on (HTTP 200)\n"])
    assert.deepEqual(either(printed(other), "yes", "no"), OTHER_FORM);
  for (const [status, stdout] of [
    [1, "true\n"],
    [null, ""],
  ] as const)
    assert.deepEqual(either({ status, stdout, stderr: "" }, "yes", "no"), { unknown: "it gave no answer" });
  // Printed as it came, a CR would let a terminal draw another line over this one, and a mark turn the text around.
  assert.deepEqual(either(failed("x\rok       GitHub protects `main`\u001b[K\u202e\n"), "yes", "no"), {
    unknown: "`` x\\u000dok       GitHub protects `main`\\u001b[K\\u202e ``",
  });
});

test("what gh printed before it was ended is no reason, of a check, a setting or who passes it", () => {
  // Read as an error of GitHub's, these words would say that the plan leaves the setting out.
  const cut = "Upgrade to GitHub Pro to enable this feature. (HTTP 403)";
  const silent = { unknown: "it gave no answer" };
  for (const status of [1, null]) {
    const ask: Ask = () => ({ status, stdout: `${cut}\n`, stderr: "" });
    const wanted = settingsBy(ask, "main", ["check"]);
    assert.deepEqual(checkBy(ask, "abc", "check"), silent);
    for (const setting of Object.values(wanted)) assert.deepEqual([setting.read(), setting.write()], [silent, silent]);
    for (const rule of [wanted.history, wanted.pullRequest, wanted.checks]) assert.deepEqual(rule.passing(), silent);
  }
});

const never = () => assert.fail("nothing calls for it");

test("where GitHub finds no warnings, whether they are off says an administrator's right, or the list of the alerts", () => {
  const notFound = failed("gh: Not Found (HTTP 404)\n");
  assert.equal(warningsBy(printed(""), never, never), "yes");
  assert.deepEqual(warningsBy(failed("gh: Forbidden (HTTP 403)\nmore\n"), never, never), {
    unknown: "`gh: Forbidden (HTTP 403)`",
  });
  assert.equal(
    warningsBy(notFound, () => "yes", never),
    "no",
  );
  const hidden = 'GitHub answers "not found" to a user who does not administer the repository, and ';
  const toOthers = (list: Answer) =>
    warningsBy(
      notFound,
      () => "no",
      () => list,
    );
  assert.equal(toOthers(printed("0\n")), "yes");
  // An answer that is none of GitHub's says nothing of the warnings.
  const page = printed("<html>Sign in to the proxy</html>\n");
  assert.deepEqual([warningsBy(page, never, never), toOthers(page)], [OTHER_FORM, OTHER_FORM]);
  assert.equal(toOthers(failed("gh: Dependabot alerts are disabled for this repository. (HTTP 403)\n")), "no");
  // Another refusal may be a right that gh's user lacks.
  for (const refusal of [
    "gh: You are not authorized to perform this operation. (HTTP 403)",
    "gh: Not Found (HTTP 404)",
  ])
    assert.deepEqual(toOthers(failed(refusal)), { unknown: `${hidden}gh's user does not`, shownTo: "administrators" });
  const unsure = (list: Answer) =>
    warningsBy(
      notFound,
      () => ({ unknown: "`gh: Forbidden (HTTP 403)`" }),
      () => list,
    );
  assert.equal(unsure(printed("1\n")), "yes");
  assert.deepEqual(unsure(notFound), {
    unknown: `${hidden}whether gh's user does is not known: \`gh: Forbidden (HTTP 403)\``,
  });
});

const REPOSITORY = "repos/{owner}/{repo}";
const HISTORY = [{ type: "deletion" }, { type: "non_fast_forward" }];
const NOT_FOUND = new Error("gh: Not Found (HTTP 404)");
const shownOf = (question: string, answer: unknown): unknown =>
  question === REPOSITORY && typeof answer === "boolean" ? { admin: answer } : answer;
const PLAN = "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)";

/**
 * Answers each question by the first key that it begins with. Of the repository itself, true or false says whether gh's
 * user administers it.
 */
function gitHub(answers: Record<string, unknown>): { ask: Ask; asked: string[]; written: [string, unknown][] } {
  const asked: string[] = [];
  const written: [string, unknown][] = [];
  const ask: Ask = (args, input) => {
    const writes = args[0] === "--method";
    const question = writes ? `${args[1]} ${args[2]}` : (args[0] ?? "");
    asked.push(question);
    if (writes) written.push([question, input === undefined ? undefined : JSON.parse(input)]);
    const found = Object.keys(answers).find((start) => question.startsWith(start));
    const answer =
      found === undefined ? (writes ? {} : new Error("gh: Not Found (HTTP 404)")) : shownOf(question, answers[found]);
    // For a value that is not there gh's `--jq` prints an empty line, and not `null`.
    if (answer === null && args.includes("--jq")) return printed("\n");
    return answer instanceof Error ? failed(`${answer.message}\n`) : printed(`${JSON.stringify(answer)}\n`);
  };
  return { ask, asked, written };
}

test("to who does not administer the repository, the list of its alerts tells whether the warnings are on", () => {
  const list = `${REPOSITORY}/dependabot/alerts`;
  const read = (answer: unknown) => {
    const { ask, asked } = gitHub({
      [list]: answer,
      [`${REPOSITORY}/vulnerability-alerts`]: NOT_FOUND,
      [REPOSITORY]: false,
    });
    return { is: settingsBy(ask, "main").warnings.read(), asked };
  };
  const on = read(1);
  assert.equal(on.is, "yes");
  assert.deepEqual(on.asked, [`${REPOSITORY}/vulnerability-alerts`, REPOSITORY, `${list}?per_page=1`]);
  assert.equal(read(new Error("gh: Dependabot alerts are disabled for this repository. (HTTP 403)")).is, "no");
  assert.ok(typeof read(NOT_FOUND).is === "object");
});

const AS_WANTED = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  squash_merge_commit_title: "PR_TITLE",
  delete_branch_on_merge: true,
};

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
  const hidden = {
    unknown: "GitHub shows it to whoever may write in the repository, and not to gh's user",
    shownTo: "administrators",
  };
  assert.deepEqual(merging({ allow_squash_merge: null, delete_branch_on_merge: null }), [hidden, hidden]);
});

test("each writes its own fields alone, and what is read after it is asked again", () => {
  const fields = { ...AS_WANTED, allow_merge_commit: true };
  const { ask, asked, written } = gitHub({ [REPOSITORY]: fields });
  const { squash, deletion } = settingsBy(ask, "main", [], never);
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
/** Holds everyone to all but the pull request. */
const PROTECTION = {
  enforce_admins: { enabled: true },
  allow_deletions: { enabled: false },
  allow_force_pushes: { enabled: false },
};
const NOT_SHOWN =
  "GitHub did not show whom the ruleset lets pass, though gh's user administers the repository: the sign-in of gh may lack that right";
const NOT_PROTECTED = new Error("gh: Branch not protected (HTTP 404)");

const HIDDEN = {
  unknown: "GitHub shows it to whoever administers the repository, and not to gh's user",
  shownTo: "administrators",
};

const given = (ruleset_id: number, ...types: string[]) =>
  types.map((type) => ({ type, ruleset_id, ruleset_source_type: "Repository" }));

const fromAbove = (rules: ReturnType<typeof given>) =>
  rules.map((rule) => ({ ...rule, ruleset_source_type: "Organization" }));

function ruled(answers: Record<string, unknown>) {
  const { history, pullRequest } = settingsBy(gitHub(answers).ask, "main");
  return [history.read(), pullRequest.read()];
}

test("the rules of the branch are those of any ruleset and of its classic protection together", () => {
  assert.deepEqual(ruled({ [RULES]: [...given(1, "deletion"), ...given(2, "non_fast_forward", "pull_request")] }), [
    "yes",
    "yes",
  ]);
  assert.deepEqual(
    ruled({ [RULES]: given(1, "deletion"), [CLASSIC]: { ...PROTECTION, allow_deletions: { enabled: true } } }),
    ["yes", "no"],
  );
  assert.deepEqual(ruled({ [RULES]: [], [CLASSIC]: NOT_PROTECTED }), ["no", "no"]);
  // Who does not administer the repository is not shown a classic protection, but is told whether there is any.
  const branch = `${REPOSITORY}/branches/main`;
  const hidden = new Error("gh: Not Found (HTTP 404)");
  assert.deepEqual(ruled({ [RULES]: [], [CLASSIC]: hidden, [branch]: false }), ["no", "no"]);
  const there = { [RULES]: [], [CLASSIC]: hidden, [branch]: true };
  assert.deepEqual(ruled({ ...there, [REPOSITORY]: false }), [HIDDEN, HIDDEN]);
  // A fault is no hiding, nor is an answer to a user whose rights are not known.
  const why = { unknown: "`gh: Not Found (HTTP 404)`" };
  assert.deepEqual(ruled(there), [why, why]);
  const fault = { unknown: "`gh: Server Error (HTTP 500)`" };
  assert.deepEqual(ruled({ ...there, [CLASSIC]: new Error("gh: Server Error (HTTP 500)"), [REPOSITORY]: false }), [
    fault,
    fault,
  ]);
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

const ADMINISTERS = { [REPOSITORY]: true };
const ADMINISTRATORS = { actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "always" };

/** Null where GitHub leaves the list out. */
const listing = (id: number, bypass_actors: object[] | null) => ({
  [`${REPOSITORY}/rulesets/${id}`]: { bypass_actors },
});

/** `ADMINISTERS` comes last: its address begins every other, and the first that fits answers. */
function passed(answers: Record<string, unknown>) {
  const { history, pullRequest } = settingsBy(gitHub({ ...answers, ...ADMINISTERS }).ask, "main");
  return [history.passing(), pullRequest.passing()];
}

test("whom the rulesets of the branch let pass is said in words, and one by a pull request alone is not among them", () => {
  const rules = [...given(1, "deletion", "non_fast_forward"), ...given(2, "pull_request")];
  const byLists = (first: object[], second: object[]) =>
    passed({
      [RULES]: rules,
      ...listing(1, first),
      ...listing(2, second),
      [CLASSIC]: NOT_PROTECTED,
    });
  assert.deepEqual(byLists([], []), [[], []]);
  assert.deepEqual(byLists([ADMINISTRATORS], [{ ...ADMINISTRATORS, bypass_mode: "pull_request" }]), [
    ["whoever administers the repository"],
    [],
  ]);
  const every = [
    { actor_type: "RepositoryRole", actor_id: 4, bypass_mode: "always" },
    { actor_type: "RepositoryRole", actor_id: 2, bypass_mode: "always" },
    { actor_type: "RepositoryRole", actor_id: 71, bypass_mode: "always" },
    { actor_type: "OrganizationAdmin", actor_id: null, bypass_mode: "always" },
    { actor_type: "DeployKey", actor_id: null, bypass_mode: "always" },
    { actor_type: "Integration", actor_id: 15368, bypass_mode: "exempt" },
    { actor_type: "Team", actor_id: 3, bypass_mode: "always" },
    { actor_type: "User", actor_id: 8, bypass_mode: "always" },
    { actor_type: "x\nok       forged", actor_id: "y\nz", bypass_mode: "always" },
  ];
  assert.deepEqual(byLists([], every)[1], [
    "whoever may write in the repository",
    "whoever maintains the repository",
    "a role of number 71",
    "whoever administers the organisation",
    "the deploy keys",
    "an app of number 15368",
    "a team of number 3",
    "a user of number 8",
    "someone else",
  ]);
});

test("a rule holds everyone where one of those that give it lets nobody pass", () => {
  const twice = [...given(1, "deletion", "non_fast_forward"), ...given(2, "deletion")];
  const lists = { ...listing(1, [ADMINISTRATORS]), ...listing(2, []) };
  const administrators = ["whoever administers the repository"];
  // The second ruleset holds everyone to one of the two rules, and the classic protection to the deletion.
  assert.deepEqual(passed({ [RULES]: twice, ...lists, [CLASSIC]: NOT_PROTECTED })[0], administrators);
  const once = [...given(1, "deletion"), ...given(2, "non_fast_forward")];
  assert.deepEqual(passed({ [RULES]: once, ...lists, [CLASSIC]: PROTECTION })[0], []);
});

test("whom a classic protection lets pass is weighed as a ruleset's list, and who may force a push it does not say", () => {
  const app = { actor_type: "Integration", actor_id: 7, bypass_mode: "always" };
  const loose = { ...PROTECTION, enforce_admins: { enabled: false } };
  const rules = [...given(1, "deletion"), ...given(2, "non_fast_forward")];
  const byList = (list: object[], classic: object) =>
    passed({ [RULES]: rules, ...listing(1, list), ...listing(2, []), [CLASSIC]: classic })[0];
  // An app that is no administrator is held by the protection, and an administrator by neither.
  assert.deepEqual(byList([app], loose), [
    "whoever is at once (an app of number 7) and (whoever administers the repository)",
  ]);
  assert.deepEqual(byList([ADMINISTRATORS, app], loose), ["whoever administers the repository"]);
  // An administrator passes the rule on a forced push, though a ruleset holds everyone to the one on the deletion.
  const pushing = { [RULES]: rules, ...listing(1, []), ...listing(2, [ADMINISTRATORS]), [CLASSIC]: loose };
  assert.deepEqual(passed(pushing)[0], ["whoever administers the repository"]);
  // It counts for the rules that it gives, and no other.
  assert.deepEqual(byList([app], { ...loose, allow_deletions: { enabled: true } }), ["an app of number 7"]);
  assert.deepEqual(passed({ [RULES]: [], [CLASSIC]: PROTECTION })[0], {
    unknown:
      "a classic protection gives it, and GitHub does not answer whether that names some who may force a push: the person looks in the repository's settings",
    shownTo: "nobody",
  });
  const open = { ...PROTECTION, allow_force_pushes: { enabled: true } };
  assert.deepEqual(
    passed({ [RULES]: given(1, "deletion", "non_fast_forward"), ...listing(1, [app]), [CLASSIC]: open })[0],
    ["an app of number 7"],
  );

  const none = { users: [], teams: [], apps: [] };
  const reviewed = (reviews: object | undefined, first = [app]) =>
    passed({
      [RULES]: given(1, "pull_request"),
      ...listing(1, first),
      [CLASSIC]: { ...PROTECTION, required_pull_request_reviews: reviews },
    })[1];
  assert.deepEqual(reviewed({ bypass_pull_request_allowances: none }), []);
  assert.deepEqual(reviewed(undefined), ["an app of number 7"]);
  assert.deepEqual(reviewed({ bypass_pull_request_allowances: { ...none, apps: [{ id: 1 }] } }), [
    "whoever is at once (an app of number 7) and (whom the classic protection names)",
  ]);
});

test("a user who does not administer the repository is not shown whom a rule lets pass, and it is not asked", () => {
  const rules = given(1, "deletion", "non_fast_forward");
  const { ask, asked } = gitHub({ [RULES]: rules, [REPOSITORY]: false });
  assert.deepEqual(settingsBy(ask, "main").history.passing(), HIDDEN);
  assert.deepEqual(asked, [REPOSITORY]);
  const fault = new Error("gh: Server Error (HTTP 500)");
  const why = { unknown: "`gh: Server Error (HTTP 500)`" };
  assert.deepEqual(passed({ [RULES]: rules, [`${REPOSITORY}/rulesets/1`]: fault, [CLASSIC]: NOT_PROTECTED })[0], why);
  assert.deepEqual(passed({ [RULES]: fault })[0], why);
  assert.deepEqual(passed({ [RULES]: rules, ...listing(1, [ADMINISTRATORS]), [CLASSIC]: fault })[0], why);
  assert.deepEqual(settingsBy(gitHub({ [REPOSITORY]: fault }).ask, "main").history.passing(), why);
});

test("the list that a ruleset from above keeps from an administrator is not known, and hides nobody who is", () => {
  const unknown = {
    unknown: "a ruleset from above the repository gives it, and GitHub shows it to whoever may change that one",
    shownTo: "others",
  };
  const withheld = { ...listing(1, null), [CLASSIC]: NOT_PROTECTED };
  const above = fromAbove(given(1, "deletion", "non_fast_forward"));
  assert.deepEqual(passed({ [RULES]: above, ...withheld })[0], unknown);
  // The repository's own ruleset is shown to its administrator: where it is not, the sign-in may lack the right.
  assert.deepEqual(passed({ [RULES]: given(1, "deletion", "non_fast_forward"), ...withheld })[0], {
    unknown: NOT_SHOWN,
  });
  // So of a server that does not say where a ruleset is from.
  const unsaid = ["deletion", "non_fast_forward"].map((type) => ({ type, ruleset_id: 1, ruleset_source_type: null }));
  assert.deepEqual(passed({ [RULES]: unsaid, ...withheld })[0], { unknown: NOT_SHOWN });
  // A host that failed on one of two is said before what it withholds: there another try may tell.
  const failing = {
    ...withheld,
    ...listing(2, []),
    [`${REPOSITORY}/rulesets/2`]: new Error("gh: Server Error (HTTP 500)"),
  };
  const two = [...fromAbove(given(1, "deletion")), ...given(2, "non_fast_forward")];
  assert.deepEqual(passed({ [RULES]: two, ...failing })[0], { unknown: "`gh: Server Error (HTTP 500)`" });
  // Who passes a ruleset may be held by another that gives the same rule, and is not by one that gives another rule.
  const both = { ...withheld, ...listing(2, [ADMINISTRATORS]) };
  const same = [...fromAbove(given(1, "deletion")), ...given(2, "deletion", "non_fast_forward")];
  assert.deepEqual(passed({ [RULES]: same.slice(0, 2), ...both })[0], unknown);
  assert.deepEqual(passed({ [RULES]: same, ...both })[0], ["whoever administers the repository"]);
});

test("who passes one of the rulesets that give a rule and is held by another is not said to pass", () => {
  const deployKeys = { actor_type: "DeployKey", actor_id: null, bypass_mode: "always" };
  const app = { actor_type: "Integration", actor_id: 7, bypass_mode: "always" };
  const rules = [...given(1, "deletion", "non_fast_forward"), ...given(2, "deletion", "non_fast_forward")];
  const byLists = (first: object[], second: object[]) =>
    passed({ [RULES]: rules, ...listing(1, first), ...listing(2, second), [CLASSIC]: NOT_PROTECTED })[0];
  assert.deepEqual(byLists([ADMINISTRATORS, app], [app]), ["an app of number 7"]);
  assert.deepEqual(byLists([ADMINISTRATORS, app], [app, ADMINISTRATORS]), [
    "whoever administers the repository",
    "an app of number 7",
  ]);
  // Two names may be of one person: that nobody passes both is not known.
  assert.deepEqual(byLists([ADMINISTRATORS, deployKeys], [app]), [
    "whoever is at once (whoever administers the repository or the deploy keys) and (an app of number 7)",
  ]);
});

test("what the plan of the repository leaves out is said as GitHub says it, whether it is read or written", () => {
  const refused = { refused: `\`${PLAN}\`` };
  const { history } = settingsBy(gitHub({ [RULES]: new Error(PLAN) }).ask, "main");
  assert.deepEqual(history.read(), refused);
  const late = { [`POST ${REPOSITORY}/rulesets`]: new Error(PLAN), [`${REPOSITORY}/rulesets`]: [] };
  assert.deepEqual(settingsBy(gitHub(late).ask, "main").history.write(), refused);
  // A right that is missing is no limit of the plan: somebody can give it.
  const rights = "gh: Resource not accessible by personal access token (HTTP 403)";
  assert.deepEqual(settingsBy(gitHub({ [RULES]: new Error(rights) }).ask, "main").history.read(), {
    unknown: `\`${rights}\``,
  });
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
  const bypass_actors = [ADMINISTRATORS];
  const { ask, written } = gitHub({
    [`${REPOSITORY}/rulesets/7`]: {
      rules: [signed, HISTORY[0]],
      include: ["refs/heads/old"],
      exclude: ["refs/heads/work/*", "refs/heads/main"],
      bypass_actors,
    },
    [`${REPOSITORY}/rulesets`]: [7],
  });
  assert.equal(settingsBy(ask, "main").pullRequest.write(), null);
  assert.equal(written.length, 1);
  const [question, body] = written[0] as [
    string,
    { rules: { type: string }[]; conditions: object; bypass_actors: object[] },
  ];
  // Whom the person let pass it they take out themselves.
  assert.deepEqual(body.bypass_actors, bypass_actors);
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
  // Read as an error of GitHub's, the second would say that the plan leaves the setting out.
  for (const other of ["<html>Sign in to the proxy</html>", "Upgrade to GitHub Pro to enable this. (HTTP 403)"]) {
    const ask: Ask = () => printed(`${other}\n`);
    const wanted = settingsBy(ask, "main", ["check"]);
    const rules = [wanted.history, wanted.pullRequest, wanted.checks];
    const all = [
      ...Object.values(wanted).map((setting) => setting.read()),
      ...rules.flatMap((rule) => [rule.passing(), rule.write()]),
      checkBy(ask, "abc", "check"),
    ];
    assert.deepEqual(
      all,
      all.map(() => OTHER_FORM),
    );
  }
});

test("an empty object in the place of a list is not known: no rule is said to be missing, and none is written", () => {
  const written: string[][] = [];
  const ask: Ask = (args) => {
    if (args[0] === "--method") written.push(args);
    const [path = "", , filter = ""] = args;
    if (path.endsWith("/vulnerability-alerts")) return failed("gh: Not Found (HTTP 404)");
    // With no rule in the list, this alone would say that the branch has none.
    if (path.endsWith("/protection")) return failed("gh: Branch not protected (HTTP 404)");
    return printed(filter === ".permissions.admin" ? "false\n" : printedOf(filter, "{}"));
  };
  const { history, warnings } = settingsBy(ask, "main");
  const all = [history.read(), history.write(), warnings.read()];
  assert.deepEqual([all, written], [all.map(() => OTHER_FORM), []]);
});

test("a ruleset that cannot be read is not written over", () => {
  const forbidden = new Error("gh: Forbidden (HTTP 403)");
  for (const answers of [
    { [`${REPOSITORY}/rulesets`]: forbidden },
    { [`${REPOSITORY}/rulesets/7`]: forbidden, [`${REPOSITORY}/rulesets`]: [7] },
  ]) {
    const { ask, written } = gitHub(answers);
    assert.deepEqual(settingsBy(ask, "main").history.write(), { unknown: "`gh: Forbidden (HTTP 403)`" });
    assert.deepEqual(written, []);
  }
});

test("a ruleset whose list of who passes is not shown is not written, which might empty it", () => {
  const held = { rules: HISTORY, include: [], exclude: [], bypass_actors: null };
  const writes = (admin: boolean) => {
    const { ask, written } = gitHub({
      [`${REPOSITORY}/rulesets/7`]: held,
      [`${REPOSITORY}/rulesets`]: [7],
      [REPOSITORY]: admin,
    });
    const why = settingsBy(ask, "main").pullRequest.write();
    assert.deepEqual(written, []);
    return why;
  };
  assert.match(JSON.stringify(writes(false)), /^\{"unknown":"gh's user does not administer .+`gh auth switch`/);
  assert.deepEqual(writes(true), { unknown: NOT_SHOWN });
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
  const { deletion } = settingsBy(ask, "main", [], (ms) => {
    waited.push(ms);
    fields.delete_branch_on_merge = waited.length === 2;
  });
  assert.equal(deletion.read(), "no");
  assert.equal(waited.length, 0);
  assert.equal(deletion.write(), null);
  assert.equal(deletion.read(), "yes");
  assert.deepEqual(waited, [500, 1000]);
  assert.deepEqual(asked, [REPOSITORY, `PATCH ${REPOSITORY}`, REPOSITORY, REPOSITORY, REPOSITORY]);

  fields.delete_branch_on_merge = false;
  const stays = settingsBy(ask, "main", [], (ms) => waited.push(ms)).deletion;
  stays.write();
  waited.length = 0;
  assert.equal(stays.read(), "no");
  assert.equal(waited.length, 4);
  const fails = gitHub({ [`PATCH ${REPOSITORY}`]: new Error("gh: Server Error (HTTP 500)"), [REPOSITORY]: fields });
  const { deletion: refused } = settingsBy(fails.ask, "main", [], never);
  assert.deepEqual(refused.write(), { unknown: "`gh: Server Error (HTTP 500)`" });
  assert.equal(refused.read(), "no");
});

test("a change that GitHub does not find is said to be another account's to make, where gh's user is no administrator", () => {
  const why = (admin: unknown) => {
    const { ask } = gitHub({ [`PATCH ${REPOSITORY}`]: NOT_FOUND, [REPOSITORY]: admin });
    return settingsBy(ask, "main", [], never).squash.write();
  };
  assert.deepEqual(why(false), {
    unknown: `\`${NOT_FOUND.message}\`: gh's user does not administer the repository. The person changes to the account that does by \`gh auth switch\`, runs this again, and changes back: every session here works as the account that is active`,
  });
  const alone = { unknown: `\`${NOT_FOUND.message}\`` };
  assert.deepEqual(why(true), alone);
  assert.deepEqual(why(new Error("gh: Forbidden (HTTP 403)")), alone);
});

/** Longer than what is shown of it, with what GitHub says at its end. */
const long = (said: string): string => `gh: ${"x".repeat(300)} ${said}`;

test("an error of gh's is cut where it is shown, and what GitHub says by it is still read whole", () => {
  const cut = `\`${long("").slice(0, 300)}…\``;
  const notFound = long("(HTTP 404)");
  assert.deepEqual(either(failed(notFound), "yes", "no"), { unknown: cut });
  assert.equal(
    warningsBy(failed(notFound), () => "yes", never),
    "no",
  );
  const off = failed(long("alerts are disabled for this repository. (HTTP 403)"));
  assert.equal(
    warningsBy(
      failed(notFound),
      () => "no",
      () => off,
    ),
    "no",
  );
  const plan = new Error(long("Upgrade to GitHub Pro (HTTP 403)"));
  assert.deepEqual(settingsBy(gitHub({ [RULES]: plan }).ask, "main").history.read(), { refused: cut });
  const { ask } = gitHub({ [`PATCH ${REPOSITORY}`]: new Error(notFound), [REPOSITORY]: false });
  assert.match(
    JSON.stringify(settingsBy(ask, "main", [], never).squash.write()),
    /gh's user does not administer the repository/,
  );
  const branch = { [RULES]: [], [`${REPOSITORY}/branches/main`]: true, [REPOSITORY]: false };
  assert.deepEqual(ruled({ [CLASSIC]: new Error(notFound), ...branch }), [HIDDEN, HIDDEN]);
  assert.deepEqual(ruled({ [CLASSIC]: new Error(long("Branch not protected (HTTP 404)")), ...branch }), ["no", "no"]);
});

const COMMIT = "a".repeat(40);
const CHECKS_OF = `${REPOSITORY}/commits/${COMMIT}/check-runs`;
const PUSHED = `${REPOSITORY}/actions/runs`;
const all = (...list: unknown[]) => ({ total: list.length, list });
/** Of GitHub Actions, in a suite that a push began, but where `more` says otherwise. */
const run = (status: string, conclusion: string | null = null, more: object = {}) => ({
  status,
  conclusion,
  app: "github-actions",
  suite: 7,
  ...more,
});

const standsBy = (runs: unknown, pushed: unknown) =>
  checkBy(gitHub({ [CHECKS_OF]: runs, [PUSHED]: pushed }).ask, COMMIT, "check");

const ofRuns = (...runs: unknown[]) => standsBy(all(...runs), all({ suite: 7 }));

test("a check stands as its runs on the commit do, and one that failed counts beside one that passed", () => {
  const stands = (runs: unknown) => (Array.isArray(runs) ? ofRuns(...runs) : standsBy(runs, all()));
  assert.equal(stands([]), "none");
  assert.equal(stands([run("queued")]), "running");
  assert.equal(stands([run("completed", "success"), run("in_progress")]), "running");
  assert.equal(stands([run("completed", "success")]), "passed");
  for (const conclusion of ["failure", "neutral", "timed_out", "action_required", "stale", null])
    assert.equal(
      stands([run("completed", "success"), run("completed", conclusion), run("queued")]),
      "failed",
      String(conclusion),
    );
  const skipped = run("completed", "skipped");
  assert.equal(stands([skipped]), "none");
  assert.equal(stands([skipped, run("queued")]), "running");
  assert.equal(stands([skipped, run("completed", "success")]), "passed");
  const cancelled = run("completed", "cancelled");
  assert.equal(stands([cancelled]), "failed");
  assert.equal(stands([cancelled, run("completed", "success")]), "passed");
  assert.equal(stands([run("in_progress"), cancelled]), "running");
  assert.deepEqual(stands(NOT_FOUND), { unknown: "`gh: Not Found (HTTP 404)`" });
  assert.ok(typeof stands({ message: "x" }) === "object");
  assert.ok(typeof stands({ list: [] }) === "object");
  assert.ok(typeof stands([null]) === "object");

  const { ask, asked } = gitHub({ [CHECKS_OF]: all(run("completed", "success")), [PUSHED]: all({ suite: 7 }) });
  checkBy(ask, COMMIT, "build & test / linux");
  assert.deepEqual(asked, [
    `${CHECKS_OF}?check_name=build%20%26%20test%20%2F%20linux&per_page=100`,
    `${PUSHED}?head_sha=${COMMIT}&event=push&per_page=100`,
  ]);
});

test("a run of GitHub Actions that no push began counts for nothing, whatever it says", () => {
  const others = ["success", "failure", "cancelled", null].map((conclusion) =>
    run(conclusion === null ? "queued" : "completed", conclusion, { suite: 8 }),
  );
  assert.equal(ofRuns(...others), "none");
  assert.equal(ofRuns(...others, run("queued")), "running");
  assert.equal(ofRuns(...others, run("completed", "success")), "passed");
  assert.equal(ofRuns(...others, run("completed", "failure")), "failed");
  // Of a run that a push began and that someone had cancelled, what is left is that it did not pass.
  assert.equal(ofRuns(...others, run("completed", "cancelled")), "failed");
});

test("the check of an app that is not GitHub Actions counts whoever began it, and no workflow is asked for", () => {
  const ofApp = (conclusion: string) => run("completed", conclusion, { app: "a-service", suite: 9 });
  const alone = gitHub({ [CHECKS_OF]: all(ofApp("success")) });
  assert.equal(checkBy(alone.ask, COMMIT, "check"), "passed");
  assert.equal(alone.asked.length, 1);
  const beside = { [CHECKS_OF]: all(ofApp("failure"), run("completed", "success")), [PUSHED]: all({ suite: 7 }) };
  assert.equal(checkBy(gitHub(beside).ask, COMMIT, "check"), "failed");
});

test("how a check stands is not known where GitHub gives a part of its runs, or not which ones a push began", () => {
  const well = run("completed", "success");
  const more = {
    unknown: "it holds more than 100 of them, and gives every one of a commit that is made anew and reviewed",
  };
  assert.deepEqual(standsBy({ total: 101, list: [well] }, all({ suite: 7 })), more);
  assert.deepEqual(standsBy(all(well), { total: 101, list: [{ suite: 7 }] }), more);
  assert.deepEqual(standsBy(all(well), NOT_FOUND), { unknown: "`gh: Not Found (HTTP 404)`" });
});

const STATUSES = "required_status_checks";
const requiring = (ruleset_id: number, ...checks: string[]) => ({
  type: STATUSES,
  ruleset_id,
  ruleset_source_type: "Repository",
  checks,
});
const contexts = (...names: string[]) => names.map((context) => ({ context }));

const checksOf = (answers: Record<string, unknown>) =>
  settingsBy(gitHub(answers).ask, "main", ["build", "test"]).checks;

test("the checks that the branch asks for are read of every ruleset and of the classic protection, each by its name", () => {
  assert.equal(checksOf({ [RULES]: [requiring(1, "build"), requiring(2, "test", "lint")] }).read(), "yes");
  assert.equal(checksOf({ [RULES]: [requiring(1, "build")], [CLASSIC]: NOT_PROTECTED }).read(), "no");
  const classic = { ...PROTECTION, [STATUSES]: { strict: false, contexts: ["test"] } };
  assert.equal(checksOf({ [RULES]: [requiring(1, "build")], [CLASSIC]: classic }).read(), "yes");
  const loose = { ...classic, enforce_admins: { enabled: false } };
  assert.equal(checksOf({ [RULES]: [requiring(1, "build")], [CLASSIC]: loose }).read(), "no");
  assert.ok(typeof checksOf({ [RULES]: [{ ...requiring(1), checks: null }] }).read() === "object");
});

const byClassic = (...checks: string[]) => ({ ...PROTECTION, [STATUSES]: { contexts: checks } });

test("whom the rule of the checks lets pass is weighed for each check", () => {
  const rules = {
    [RULES]: [requiring(1, "build"), requiring(2, "test")],
    ...listing(1, []),
    ...listing(2, [ADMINISTRATORS]),
  };
  const administrators = ["whoever administers the repository"];
  assert.deepEqual(checksOf({ ...rules, [CLASSIC]: NOT_PROTECTED, ...ADMINISTERS }).passing(), administrators);
  assert.deepEqual(checksOf({ ...rules, [CLASSIC]: byClassic("build"), ...ADMINISTERS }).passing(), administrators);
  assert.deepEqual(checksOf({ ...rules, [CLASSIC]: byClassic("test"), ...ADMINISTERS }).passing(), []);
});

test("the rule of the checks is written strict, and joins the checks that the ruleset asks for already", () => {
  const strict = { strict_required_status_checks_policy: true };
  const wanted = { type: STATUSES, parameters: { ...strict, [STATUSES]: contexts("build", "test") } };
  const own = {
    type: STATUSES,
    parameters: {
      strict_required_status_checks_policy: false,
      do_not_enforce_on_create: true,
      [STATUSES]: [{ context: "test", integration_id: 5 }],
    },
  };
  // What the person set of it is theirs, and stays.
  const joined = {
    type: STATUSES,
    parameters: { ...own.parameters, [STATUSES]: [{ context: "test", integration_id: 5 }, { context: "build" }] },
  };
  for (const [rules, after] of [
    [null, [wanted]],
    [HISTORY, [...HISTORY, wanted]],
    [
      [own, ...HISTORY],
      [joined, ...HISTORY],
    ],
  ] as const) {
    const { ask, written } = gitHub({
      [`${REPOSITORY}/rulesets/7`]: { rules, include: [], exclude: [], bypass_actors: [] },
      [`${REPOSITORY}/rulesets`]: rules === null ? [] : [7],
    });
    assert.equal(settingsBy(ask, "main", ["build", "test"]).checks.write(), null);
    assert.deepEqual(
      written.map(([, body]) => (body as { rules: unknown }).rules),
      [after],
    );
  }
});
