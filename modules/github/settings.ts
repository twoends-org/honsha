// The settings of a repository on GitHub that the plugin wants: how each is read, and how it is put right.

import { type Answer, type Ask, errorOf, unknownBy } from "../../base/host.ts";
import { isObject } from "../../base/json.ts";
import type { NotDone, Rule, Said, Setting, Settings, Unknown } from "../../base/module.ts";

/** gh itself writes in this address the repository that it is told of (`namedBy` in `github.ts`). */
export const REPOSITORY = "repos/{owner}/{repo}";

/**
 * The `--jq` of an answer that is a list. That of an object would list its values, or count them, so that an empty one
 * passed for an empty list. Of what is no list gh prints `false`, which nobody here takes for an answer.
 */
export const ofList = (filter: string): string => `if type == "array" then ${filter} else false end`;

/** GitHub gives a hundred in one answer, and the whole count beside them. */
export const MOST = 100;

/** The checks of a commit, an app's or a job's of GitHub Actions, that have this name. */
const checkRuns = (commit: string, name: string): string =>
  `${REPOSITORY}/commits/${commit}/check-runs?check_name=${encodeURIComponent(name)}&per_page=${MOST}`;

const pushedRuns = (commit: string): string =>
  `${REPOSITORY}/actions/runs?head_sha=${commit}&event=push&per_page=${MOST}`;

export const isActions = ({ app }: Record<string, unknown>): boolean => app === "github-actions";

/** What `question` lists, all of it: a part of it could leave out the one that failed. */
export function wholeList(ask: Ask, question: string, list: string): Record<string, unknown>[] | { unknown: string } {
  const answer = ask([question, "--jq", `{total: .total_count, list: [${list}]}`]);
  const held = parsed(answer);
  if (!isObject(held) || !Array.isArray(held.list) || !held.list.every(isObject)) return unknownBy(answer);
  if (typeof held.total !== "number") return unknownBy(answer);
  return held.total > held.list.length
    ? { unknown: `it holds more than ${MOST} of them, and gives every one of a commit that is made anew and reviewed` }
    : held.list;
}

/**
 * Of GitHub Actions only what a push began counts: a pull request with that very commit, which anyone may open, begins
 * runs of the same names. Who began the check of another app GitHub does not say, so each of those counts.
 */
export function checkBy(ask: Ask, commit: string, name: string): Said<"passed" | "failed" | "running" | "none"> {
  const fields = "status, conclusion, app: .app.slug, suite: .check_suite.id";
  const runs = wholeList(ask, checkRuns(commit, name), `.check_runs[] | {${fields}}`);
  if (!Array.isArray(runs)) return runs;
  const pushed = runs.some(isActions)
    ? wholeList(ask, pushedRuns(commit), ".workflow_runs[] | {suite: .check_suite_id}")
    : [];
  if (!Array.isArray(pushed)) return pushed;
  const suites = new Set(pushed.map(({ suite }) => suite));
  const begun = runs.filter((run) => run.conclusion !== "skipped" && (!isActions(run) || suites.has(run.suite)));
  if (begun.length === 0) return "none";
  const whole = begun.filter(({ conclusion }) => conclusion !== "cancelled");
  if (whole.length === 0) return "failed";
  const ended = whole.filter(({ status }) => status === "completed");
  if (ended.some(({ conclusion }) => conclusion !== "success")) return "failed";
  return ended.length < whole.length ? "running" : "passed";
}

/** The one ruleset that the plugin writes: it touches no other, and no classic protection. */
const RULESET = "honsha";

/** Reads the answer to a `--jq` of a field that is true or false. */
export function either<Yes extends string, No extends string>(answer: Answer, yes: Yes, no: No): Said<Yes | No> {
  const said = answer.status === 0 ? answer.stdout.trim() : "";
  return said === "true" ? yes : said === "false" ? no : unknownBy(answer);
}

export const readersBy = (ask: Ask): Said<"anyone" | "some"> =>
  either(ask([REPOSITORY, "--jq", ".private"]), "some", "anyone");

/** `refused` where the repository's plan leaves it out, which GitHub says in these words. */
function notDone(answer: Answer): NotDone {
  const why = unknownBy(answer);
  return /\bupgrade to github\b.*\bHTTP 403\b/i.test(errorOf(answer)) ? { refused: why.unknown } : why;
}

const known = (why: NotDone): Unknown => ("refused" in why ? { unknown: why.refused } : why);

/** Undefined where gh ended with an error or printed no JSON. */
export function parsed(answer: Answer): unknown {
  if (answer.status !== 0) return undefined;
  try {
    return JSON.parse(answer.stdout);
  } catch {
    return undefined;
  }
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((each) => typeof each === "string");

/** Several settings read the same answer, so each question is asked once, until something is written. */
function remembering(ask: Ask): { read: (...args: string[]) => Answer; write: Ask; forget: () => void } {
  const kept = new Map<string, Answer>();
  return {
    read(...args) {
      const key = JSON.stringify(args);
      const answer = kept.get(key) ?? ask(args);
      kept.set(key, answer);
      return answer;
    },
    write(args, input) {
      kept.clear();
      return ask(args, input);
    },
    forget: () => kept.clear(),
  };
}

type Remembering = ReturnType<typeof remembering>;

const ADMINISTERS = ".permissions.admin";

const administers = ({ read }: Remembering): Said<"yes" | "no"> =>
  either(read(REPOSITORY, "--jq", ADMINISTERS), "yes", "no");

const HIDDEN: Unknown = {
  unknown: "GitHub shows it to whoever administers the repository, and not to gh's user",
  shownTo: "administrators",
};

const NOT_SHOWN =
  "GitHub did not show whom the ruleset lets pass, though gh's user administers the repository: the sign-in of gh may lack that right";

const CHANGES_ACCOUNT =
  "gh's user does not administer the repository. The person changes to the account that does by `gh auth switch`, runs this again, and changes back: every session here works as the account that is active";

/** GitHub answers "not found" to a user who may not change a setting, which says nothing of what is missing. */
function send(host: Remembering, method: string, path: string, body?: object): NotDone | null {
  const args = ["--method", method, path];
  const answer = body === undefined ? host.write(args) : host.write([...args, "--input", "-"], JSON.stringify(body));
  if (answer.status === 0) return null;
  const why = notDone(answer);
  if ("refused" in why || !/\bHTTP 40[34]\b/.test(errorOf(answer)) || administers(host) !== "no") return why;
  return {
    unknown: `${why.unknown}: ${CHANGES_ACCOUNT}`,
  };
}

/** For a moment after a change GitHub answers as before it. */
const WAITS_MS = [500, 1000, 2000, 2000];

const sleep = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function settling<S extends Setting>(host: Remembering, setting: S, pause: (ms: number) => void): S {
  const { read, write } = setting;
  let taken = false;
  return {
    ...setting,
    read() {
      let is = read();
      for (const ms of taken ? WAITS_MS : []) {
        if (is !== "no") break;
        pause(ms);
        host.forget();
        is = read();
      }
      taken = false;
      return is;
    },
    write() {
      const why = write();
      taken = why === null;
      return why;
    },
  };
}

const SQUASH = {
  allow_squash_merge: true,
  allow_merge_commit: false,
  allow_rebase_merge: false,
  squash_merge_commit_title: "PR_TITLE",
};
const DELETION = { delete_branch_on_merge: true };
const FIELDS = `{${Object.keys({ ...SQUASH, ...DELETION }).join(",")}}`;

function ofRepository(host: Remembering, wanted: Record<string, boolean | string>): Setting {
  return {
    read() {
      const answer = host.read(REPOSITORY, "--jq", FIELDS);
      const held = parsed(answer);
      if (!isObject(held)) return notDone(answer);
      // GitHub leaves these fields out of its answer to a user who may not write in the repository.
      if (Object.keys(wanted).some((field) => (held[field] ?? null) === null))
        return {
          unknown: "GitHub shows it to whoever may write in the repository, and not to gh's user",
          shownTo: "administrators",
        };
      return Object.entries(wanted).every(([field, value]) => held[field] === value) ? "yes" : "no";
    },
    write: () => send(host, "PATCH", REPOSITORY, wanted),
  };
}

interface WantedRule {
  type: string;
  parameters?: Record<string, unknown>;
}

const HISTORY: WantedRule[] = [{ type: "deletion" }, { type: "non_fast_forward" }];

/** No approval is asked for: GitHub lets nobody approve their own pull request, and a person may work alone. */
const PULL_REQUEST: WantedRule[] = [
  {
    type: "pull_request",
    parameters: {
      required_approving_review_count: 0,
      dismiss_stale_reviews_on_push: false,
      require_code_owner_review: false,
      require_last_push_approval: false,
      required_review_thread_resolution: false,
    },
  },
];

const CHECKS = "required_status_checks";

/**
 * GitHub then takes a push only of a commit that passed them on another branch, and a merge only of a branch that holds
 * the default one, so that what lands is what was checked.
 */
const checksRule = (names: string[]): WantedRule => ({
  type: CHECKS,
  parameters: {
    strict_required_status_checks_policy: true,
    [CHECKS]: names.map((context) => ({ context })),
  },
});

/** One rule on the checks counts as one for each check, since two rulesets may ask for different ones. */
const ofCheck = (name: string): string => `${CHECKS}: ${name}`;

const contextsOf = (rule: Record<string, unknown>): string[] => {
  const { [CHECKS]: listed } = isObject(rule.parameters) ? rule.parameters : {};
  const contexts = Array.isArray(listed) ? listed.map((each: unknown) => (isObject(each) ? each.context : null)) : [];
  return contexts.filter((each) => typeof each === "string");
};

const namesOf = (rule: WantedRule): string[] =>
  rule.type === CHECKS ? contextsOf({ ...rule }).map(ofCheck) : [rule.type];

const isOn = (held: unknown): boolean => isObject(held) && held.enabled === true;

function classicChecks({ [CHECKS]: held }: Record<string, unknown>): string[] {
  const contexts = isObject(held) ? held.contexts : null;
  return isTexts(contexts) ? contexts.map(ofCheck) : [];
}

/**
 * The rules that hold everyone: none where administrators pass, and not `pull_request` where the protection names who
 * may push without one.
 */
export function heldToBy(protection: Record<string, unknown>): string[] {
  if (!isOn(protection.enforce_admins)) return [];
  const { allow_deletions, allow_force_pushes, required_pull_request_reviews: reviews } = protection;
  return [
    ...(isOn(allow_deletions) ? [] : ["deletion"]),
    ...(isOn(allow_force_pushes) ? [] : ["non_fast_forward"]),
    ...(isObject(reviews) && letsNobodySkip(reviews) ? ["pull_request"] : []),
    ...classicChecks(protection),
  ];
}

const isNone = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

function letsNobodySkip(reviews: Record<string, unknown>): boolean {
  const passes = reviews.bypass_pull_request_allowances ?? {};
  return isObject(passes) && ["users", "teams", "apps"].every((each) => isNone(passes[each] ?? []));
}

const ADMINISTRATORS = "whoever administers the repository";

/**
 * Null where the protection does not give that rule. By GitHub's documentation it holds no administrator unless it says
 * so, and GitHub does not answer whether it names others who may force a push.
 */
function passingClassic(protection: Record<string, unknown>, rule: string): string[] | Unknown | null {
  const { allow_deletions, allow_force_pushes, required_pull_request_reviews: reviews } = protection;
  const administrators = isOn(protection.enforce_admins) ? [] : [ADMINISTRATORS];
  if (rule.startsWith(ofCheck(""))) return classicChecks(protection).includes(rule) ? administrators : null;
  if (rule === "deletion") return isOn(allow_deletions) ? null : administrators;
  if (rule === "non_fast_forward")
    return isOn(allow_force_pushes)
      ? null
      : administrators.length > 0
        ? administrators
        : {
            unknown:
              "a classic protection gives it, and GitHub does not answer whether that names some who may force a push: the person looks in the repository's settings",
            shownTo: "nobody",
          };
  if (!isObject(reviews)) return null;
  return letsNobodySkip(reviews) ? administrators : [...administrators, "whom the classic protection names"];
}

/** GitHub does not name a classic protection among the rulesets. `protection` is null where the branch has none. */
function classicOf(host: Remembering, branch: string): { protection: Record<string, unknown> | null } | NotDone {
  const { read } = host;
  const at = `${REPOSITORY}/branches/${encodeURIComponent(branch)}`;
  const answer = read(`${at}/protection`);
  const held = parsed(answer);
  if (isObject(held)) return { protection: held };
  const why = notDone(answer);
  if (/\bBranch not protected\b/i.test(errorOf(answer))) return { protection: null };
  // Only an administrator reads the protection; whether there is any, everyone who reads the repository does.
  if (either(read(at, "--jq", ".protected"), "yes", "no") === "no") return { protection: null };
  return "unknown" in why && /\bHTTP 404\b/.test(errorOf(answer)) && administers(host) === "no" ? HIDDEN : why;
}

interface Given {
  /** As `namesOf` gives them. */
  names: string[];
  ruleset_id: number;
  /** `Repository`, or what is above it. */
  ruleset_source_type?: unknown;
}

function givenIn(value: unknown): Given | null {
  if (!isObject(value) || typeof value.type !== "string" || !Number.isInteger(value.ruleset_id)) return null;
  const { type, checks, ruleset_id, ruleset_source_type } = value;
  const names = type === CHECKS ? (isTexts(checks) ? checks.map(ofCheck) : null) : [type];
  return names === null ? null : { names, ruleset_id: ruleset_id as number, ruleset_source_type };
}

/** From every ruleset in force, those of the repository's organisation among them. */
function rulesOf({ read }: Remembering, branch: string): Given[] | NotDone {
  const at = `${REPOSITORY}/rules/branches/${encodeURIComponent(branch)}?per_page=100`;
  const contexts = `checks: [.parameters.${CHECKS}[]?.context]`;
  const answer = read(at, "--jq", ofList(`[.[] | {type, ruleset_id, ruleset_source_type, ${contexts}}]`));
  const listed = parsed(answer);
  const rules = Array.isArray(listed) ? listed.map(givenIn) : [null];
  return rules.every((rule) => rule !== null) ? rules : notDone(answer);
}

/** GitHub's own roles, by their numbers. */
const ROLES = new Map<unknown, string>([
  [2, "whoever maintains the repository"],
  [4, "whoever may write in the repository"],
  [5, ADMINISTRATORS],
]);

/** In words of the plugin's, with nothing of the answer but a number. */
function passer({ actor_type: type, actor_id: id }: Record<string, unknown>): string {
  const number = Number.isInteger(id) ? ` of number ${String(id)}` : "";
  if (type === "RepositoryRole") return ROLES.get(id) ?? `a role${number}`;
  if (type === "OrganizationAdmin") return "whoever administers the organisation";
  if (type === "DeployKey") return "the deploy keys";
  if (type === "Integration") return `an app${number}`;
  if (type === "Team") return `a team${number}`;
  if (type === "User") return `a user${number}`;
  return `someone else${number}`;
}

/**
 * GitHub leaves the list out for whoever may not change the ruleset, as an administrator of the repository may not
 * where the organisation gives it. It is asked for in an object, since gh prints nothing at all for a value that is not
 * there.
 */
function passingRuleset(
  { read }: Remembering,
  { ruleset_id: id, ruleset_source_type: from }: Given,
): string[] | Unknown {
  const answer = read(`${REPOSITORY}/rulesets/${id}`, "--jq", "{bypass_actors}");
  const held = parsed(answer);
  if (!isObject(held)) return unknownBy(answer);
  const actors = held.bypass_actors;
  // A server that does not say where the ruleset is from may have it as the repository's own.
  if (actors === null && (from === "Repository" || typeof from !== "string")) return { unknown: NOT_SHOWN };
  if (actors === null)
    return {
      unknown: "a ruleset from above the repository gives it, and GitHub shows it to whoever may change that one",
      shownTo: "others",
    };
  if (!Array.isArray(actors) || !actors.every(isObject)) return unknownBy(answer);
  return actors.filter(({ bypass_mode }) => bypass_mode !== "pull_request").map(passer);
}

/**
 * Who passes one of the rulesets that give a rule is still held by the others. Different names may be of one person, as
 * an administrator who is in a team, so they are said together: the lists do not tell who is who.
 */
function passingAll([first = [], ...others]: string[][]): string[] {
  const all = first.filter((who) => others.every((list) => list.includes(who)));
  const rest = [first, ...others].map((list) => list.filter((who) => !all.includes(who)));
  if (rest.some((list) => list.length === 0)) return all;
  return [...all, `whoever is at once ${rest.map((list) => `(${list.join(" or ")})`).join(" and ")}`];
}

function ofBranch(host: Remembering, branch: string, wanted: WantedRule[]): Rule {
  const names = wanted.flatMap(namesOf);
  const holds = (rules: string[]): boolean => names.every((name) => rules.includes(name));
  return {
    read() {
      const given = rulesOf(host, branch);
      if (!Array.isArray(given)) return given;
      const rules = given.flatMap((rule) => rule.names);
      if (holds(rules)) return "yes";
      const classic = classicOf(host, branch);
      if (!("protection" in classic)) return classic;
      return holds([...rules, ...(classic.protection === null ? [] : heldToBy(classic.protection))]) ? "yes" : "no";
    },
    passing() {
      const rights = administers(host);
      if (rights === "no") return HIDDEN;
      if (rights !== "yes") return rights;
      const given = rulesOf(host, branch);
      if (!Array.isArray(given)) return known(given);
      const all = new Set<string>();
      let missed: Unknown | null = null;
      for (const name of names) {
        const each = given.filter((rule) => rule.names.includes(name)).map((rule) => passingRuleset(host, rule));
        // One that lets nobody pass holds everyone, whatever the others of the same rule let through.
        if (each.some(isNone)) continue;
        const classic = classicOf(host, branch);
        const ofClassic =
          "protection" in classic ? classic.protection && passingClassic(classic.protection, name) : known(classic);
        if (isNone(ofClassic)) continue;
        if (ofClassic !== null) each.push(ofClassic);
        const lists: string[][] = [];
        for (const passing of each) {
          if (Array.isArray(passing)) lists.push(passing);
          // A host that failed comes first: there another try may tell.
          else if (missed === null || passing.shownTo === undefined) missed = passing;
        }
        if (lists.length === each.length) for (const who of passingAll(lists)) all.add(who);
      }
      // Someone who is known to pass one of the rules is said, also where of another it is not known.
      return all.size > 0 || missed === null ? [...all] : missed;
    },
    write: () => writeRules(host, `refs/heads/${branch}`, wanted),
  };
}

/** A ruleset holds one rule of a kind: the checks that it asks for already stay, and the missing ones go beside them. */
function withRule(rules: Record<string, unknown>[], wanted: WantedRule): Record<string, unknown>[] {
  const held = rules.find(({ type }) => type === wanted.type);
  if (held === undefined) return [...rules, { ...wanted }];
  if (wanted.type !== CHECKS) return rules;
  const { [CHECKS]: listed, ...parameters } = isObject(held.parameters) ? held.parameters : {};
  const there = contextsOf(held);
  const missing = contextsOf({ ...wanted }).filter((context) => !there.includes(context));
  const all = [...(Array.isArray(listed) ? listed : []), ...missing.map((context) => ({ context }))];
  return rules.map((rule) =>
    rule === held ? { ...held, parameters: { ...wanted.parameters, ...parameters, [CHECKS]: all } } : rule,
  );
}

/**
 * What the ruleset holds may be the person's own, and stays: its rules, its branches, and whom it lets pass, whom the
 * person alone takes out. It is made to hold this branch, also where someone had left the branch out or turned the
 * ruleset off.
 */
function writeRules(host: Remembering, ref: string, wanted: WantedRule[]): NotDone | null {
  const at = `${REPOSITORY}/rulesets`;
  const own = ofList(`[.[] | select(.name == "${RULESET}" and .target == "branch") | .id]`);
  const listed = host.read(`${at}?includes_parents=false&per_page=100`, "--jq", own);
  const ids = parsed(listed);
  if (!Array.isArray(ids)) return notDone(listed);
  const id: unknown = ids[0];
  const body = (include: string[], exclude: string[], rules: object[], bypass_actors: unknown): object => ({
    name: RULESET,
    target: "branch",
    enforcement: "active",
    bypass_actors,
    conditions: { ref_name: { include, exclude } },
    rules,
  });
  if (id === undefined) return send(host, "POST", at, body([ref], [], wanted, []));
  if (typeof id !== "number") return notDone(listed);
  const found = host.read(
    `${at}/${id}`,
    "--jq",
    "{rules, bypass_actors} + (.conditions.ref_name | {include, exclude})",
  );
  const held = parsed(found);
  if (!isObject(held)) return notDone(found);
  const { include, exclude, rules, bypass_actors: actors } = held;
  if (!isTexts(include) || !isTexts(exclude) || !Array.isArray(rules) || !rules.every(isObject)) return notDone(found);
  // Who may change the ruleset is shown the list. Without it nothing is written, which might empty it.
  if (!Array.isArray(actors)) return administers(host) === "no" ? { unknown: CHANGES_ACCOUNT } : { unknown: NOT_SHOWN };
  return send(
    host,
    "PUT",
    `${at}/${id}`,
    body(
      [...new Set([...include, ref])],
      exclude.filter((each) => each !== ref),
      wanted.reduce(withRule, rules),
      actors,
    ),
  );
}

/** GitHub says so to a user who does not administer the repository too. */
export const saysOff = (list: Answer): boolean =>
  /\balerts are disabled for this repository\b.*\bHTTP 403\b/i.test(errorOf(list));

/**
 * GitHub answers "not found" both where the alerts are off and to a user who does not administer the repository, and
 * `rights` tells the two apart. To that user `list` tells: GitHub gives it only where the alerts are on, and says so
 * where they are off.
 */
export function warningsBy(alerts: Answer, rights: () => Answer, list: () => Answer): "yes" | "no" | NotDone {
  // GitHub says that they are on by an answer that holds nothing.
  if (alerts.status === 0) return alerts.stdout.trim() === "" ? "yes" : unknownBy(alerts);
  const why = notDone(alerts);
  if ("refused" in why || !/\bHTTP 404\b/.test(errorOf(alerts))) return why;
  const rightsSay = either(rights(), "yes", "no");
  if (rightsSay === "yes") return "no";
  const listed = list();
  if (listed.status === 0) return /^\d+$/.test(listed.stdout.trim()) ? "yes" : unknownBy(listed);
  if (saysOff(listed)) return "no";
  const hides = 'GitHub answers "not found" to a user who does not administer the repository, and';
  if (rightsSay === "no") return { unknown: `${hides} gh's user does not`, shownTo: "administrators" };
  return { unknown: `${hides} whether gh's user does is not known: ${rightsSay.unknown}` };
}

export function settingsBy(ask: Ask, branch: string, checks: string[] = [], pause = sleep): Settings {
  const host = remembering(ask);
  const alerts = `${REPOSITORY}/vulnerability-alerts`;
  const settled = <S extends Setting>(setting: S): S => settling(host, setting, pause);
  return {
    squash: settled(ofRepository(host, SQUASH)),
    deletion: settled(ofRepository(host, DELETION)),
    history: settled(ofBranch(host, branch, HISTORY)),
    pullRequest: settled(ofBranch(host, branch, PULL_REQUEST)),
    checks: settled(ofBranch(host, branch, checks.length === 0 ? [] : [checksRule(checks)])),
    warnings: settled({
      read: () =>
        warningsBy(
          host.read(alerts),
          () => host.read(REPOSITORY, "--jq", ADMINISTERS),
          () => host.read(`${REPOSITORY}/dependabot/alerts?per_page=1`, "--jq", ofList("length")),
        ),
      write: () => send(host, "PUT", alerts),
    }),
  };
}
