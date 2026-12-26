// The settings of a repository on GitHub that the plugin wants: how each is read, and how it is put right. What GitHub
// answers is read here into a value of the contract, and nothing of it goes further as it came.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import { isObject } from "../../base/json.ts";
import type { NotDone, Rule, Said, Setting, Settings, Unknown } from "../../base/module.ts";

/** The repository that gh is told of (`namedBy` in `github.ts`), which it writes in the address itself. */
export const REPOSITORY = "repos/{owner}/{repo}";

/** The name of the one ruleset that the plugin writes: it touches no other, and no classic protection. */
const RULESET = "honsha";

/** An answer of `gh api … --jq <a field that is true or false>`, by what each of the two says. */
export function either<Yes extends string, No extends string>(answer: Answer, yes: Yes, no: No): Said<Yes | No> {
  const said = answer.status === 0 ? answer.stdout.trim() : "";
  return said === "true" ? yes : said === "false" ? no : unknownBy(answer);
}

/** Why GitHub did not answer, or did not do: what the repository's plan leaves out, it says in these words. */
function notDone(answer: Answer): NotDone {
  const why = unknownBy(answer);
  return /\bupgrade to github\b.*\bHTTP 403\b/i.test(why.unknown) ? { refused: why.unknown } : why;
}

const known = (why: NotDone): Unknown => ("refused" in why ? { unknown: why.refused } : why);

/** The JSON of an answer, or undefined where gh ended with an error or printed none. */
function parsed(answer: Answer): unknown {
  if (answer.status !== 0) return undefined;
  try {
    return JSON.parse(answer.stdout);
  } catch {
    return undefined;
  }
}

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((each) => typeof each === "string");

/** Asks each question once, until something is written or it is told to forget: two settings read the same answer. */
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

/** Whether gh's user administers the repository: nobody else changes its settings. */
const administers = ({ read }: Remembering): Said<"yes" | "no"> =>
  either(read(REPOSITORY, "--jq", ADMINISTERS), "yes", "no");

/** What gh's user is not shown, where `administers` says that they do not administer the repository. */
const HIDDEN: Unknown = {
  unknown: "GitHub shows it to whoever administers the repository, and not to gh's user",
  shownTo: "administrators",
};

/** An administrator whose sign-in in gh was given fewer rights than their own is not shown it, as they are elsewhere. */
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
  if ("refused" in why || !/\bHTTP 40[34]\b/.test(why.unknown) || administers(host) !== "no") return why;
  return {
    unknown: `${why.unknown}: ${CHANGES_ACCOUNT}`,
  };
}

/** How long GitHub is given to say what it took, in milliseconds: for a moment after a change it answers as before. */
const WAITS = [500, 1000, 2000, 2000];

const sleep = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A setting that is read again for a while after GitHub took its change, as long as it is still said not to be so. */
function settling<S extends Setting>(host: Remembering, setting: S, pause: (ms: number) => void): S {
  const { read, write } = setting;
  let taken = false;
  return {
    ...setting,
    read() {
      let is = read();
      for (const ms of taken ? WAITS : []) {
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

/** A setting that is fields of the repository itself. */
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

const HISTORY = [{ type: "deletion" }, { type: "non_fast_forward" }];

/** No approval is asked for: GitHub lets nobody approve their own pull request, and a person may work alone. */
const PULL_REQUEST = [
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

const isOn = (held: unknown): boolean => isObject(held) && held.enabled === true;

/**
 * What a classic protection, as GitHub gives it, holds everyone to, in the names of the rules. One that lets
 * administrators pass holds to nothing, and one that names who may push with no pull request holds to no pull request.
 */
export function heldToBy(protection: Record<string, unknown>): string[] {
  if (!isOn(protection.enforce_admins)) return [];
  const { allow_deletions, allow_force_pushes, required_pull_request_reviews: reviews } = protection;
  return [
    ...(isOn(allow_deletions) ? [] : ["deletion"]),
    ...(isOn(allow_force_pushes) ? [] : ["non_fast_forward"]),
    ...(isObject(reviews) && letsNobodySkip(reviews) ? ["pull_request"] : []),
  ];
}

const isNone = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

/** Whether a classic protection's rule on pull requests names nobody who may push without one. */
function letsNobodySkip(reviews: Record<string, unknown>): boolean {
  const passes = reviews.bypass_pull_request_allowances ?? {};
  return isObject(passes) && ["users", "teams", "apps"].every((each) => isNone(passes[each] ?? []));
}

const ADMINISTRATORS = "whoever administers the repository";

/**
 * Whom a classic protection lets pass one of the rules, or null where it does not give that rule. By GitHub's
 * documentation none of its rules holds an administrator unless it says so. GitHub does not answer whether it names others
 * who may force a push: that nobody may is then not known, and where administrators may, they are enough to say.
 */
function passingClassic(protection: Record<string, unknown>, type: string): string[] | Unknown | null {
  const { allow_deletions, allow_force_pushes, required_pull_request_reviews: reviews } = protection;
  const administrators = isOn(protection.enforce_admins) ? [] : [ADMINISTRATORS];
  if (type === "deletion") return isOn(allow_deletions) ? null : administrators;
  if (type === "non_fast_forward")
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

/** The branch's classic protection, which GitHub does not name among its rulesets, or none. */
function classicOf(host: Remembering, branch: string): { protection: Record<string, unknown> | null } | NotDone {
  const { read } = host;
  const at = `${REPOSITORY}/branches/${encodeURIComponent(branch)}`;
  const answer = read(`${at}/protection`);
  const held = parsed(answer);
  if (isObject(held)) return { protection: held };
  const why = notDone(answer);
  if (/\bBranch not protected\b/i.test("unknown" in why ? why.unknown : "")) return { protection: null };
  // Only an administrator reads the protection; whether there is any, everyone who reads the repository does.
  if (either(read(at, "--jq", ".protected"), "yes", "no") === "no") return { protection: null };
  return "unknown" in why && /\bHTTP 404\b/.test(why.unknown) && administers(host) === "no" ? HIDDEN : why;
}

/** A rule of a branch, and the ruleset that gives it. */
interface Given {
  type: string;
  ruleset_id: number;
  /** `Repository`, or what is above it. */
  ruleset_source_type?: unknown;
}

const isGiven = (value: unknown): value is Given =>
  isObject(value) && typeof value.type === "string" && Number.isInteger(value.ruleset_id);

/** The rules that every ruleset in force gives the branch, those of the repository's organisation among them. */
function rulesOf({ read }: Remembering, branch: string): Given[] | NotDone {
  const at = `${REPOSITORY}/rules/branches/${encodeURIComponent(branch)}?per_page=100`;
  const answer = read(at, "--jq", "[.[] | {type, ruleset_id, ruleset_source_type}]");
  const rules = parsed(answer);
  return Array.isArray(rules) && rules.every(isGiven) ? rules : notDone(answer);
}

/** The roles that GitHub has by itself, by their numbers. */
const ROLES = new Map<unknown, string>([
  [2, "whoever maintains the repository"],
  [4, "whoever may write in the repository"],
  [5, ADMINISTRATORS],
]);

/** Whom an entry of a ruleset's list lets pass, in words of the plugin's: nothing of the answer but a number. */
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
 * Whom a ruleset lets pass its rules, asked by a user who administers the repository. GitHub leaves the list out for
 * whoever may not change that ruleset, as one of the organisation. It is asked for in an object, since gh prints nothing
 * at all for a value that is not there.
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
 * Whom several rulesets, or a ruleset and the classic protection, let pass together where they give the same rule: who
 * passes one is still held by the others. Those who are in each list pass, and so may who is in all of them by different
 * names, as one who administers the repository and is in a team: these are said as such, since the lists do not tell who
 * is who.
 */
function passingAll([first = [], ...others]: string[][]): string[] {
  const all = first.filter((who) => others.every((list) => list.includes(who)));
  const rest = [first, ...others].map((list) => list.filter((who) => !all.includes(who)));
  if (rest.some((list) => list.length === 0)) return all;
  return [...all, `whoever is at once ${rest.map((list) => `(${list.join(" or ")})`).join(" and ")}`];
}

/**
 * A setting that is rules of the branch, whichever ruleset or protection of the repository or of its organisation gives
 * them.
 */
function ofBranch(host: Remembering, branch: string, wanted: { type: string }[]): Rule {
  const holds = (rules: string[]): boolean => wanted.every(({ type }) => rules.includes(type));
  return {
    read() {
      const given = rulesOf(host, branch);
      if (!Array.isArray(given)) return given;
      const rules = given.map(({ type }) => type);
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
      for (const { type } of wanted) {
        const each = given.filter((rule) => rule.type === type).map((rule) => passingRuleset(host, rule));
        // One that lets nobody pass holds everyone, whatever the others of the same rule let through.
        if (each.some(isNone)) continue;
        const classic = classicOf(host, branch);
        const ofClassic =
          "protection" in classic ? classic.protection && passingClassic(classic.protection, type) : known(classic);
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

/**
 * Adds the rules to the plugin's ruleset, and makes it where there is none. The rules that it has stay, and the branches
 * that it is on or passes over, which may be the person's own, but for this one: it is on, also where someone had turned
 * it off. Whom it lets pass stay too, and are said by `passing`: the person alone takes them out.
 */
function writeRules(host: Remembering, ref: string, wanted: { type: string }[]): NotDone | null {
  const at = `${REPOSITORY}/rulesets`;
  const own = `[.[] | select(.name == "${RULESET}" and .target == "branch") | .id]`;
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
  const missing = wanted.filter(({ type }) => rules.every((rule) => rule.type !== type));
  return send(
    host,
    "PUT",
    `${at}/${id}`,
    body(
      [...new Set([...include, ref])],
      exclude.filter((each) => each !== ref),
      [...rules, ...missing],
      actors,
    ),
  );
}

/** Whether GitHub refused the list of the alerts since they are off: it says so to who does not administer the repository too. */
export const saysOff = (list: Answer): boolean =>
  list.status !== 0 && /\balerts are disabled for this repository\b.*\bHTTP 403\b/i.test(unknownBy(list).unknown);

/**
 * Whether GitHub warns of vulnerable dependencies, by the answer of `gh api repos/{owner}/{repo}/vulnerability-alerts`:
 * no content where the alerts are on, and "not found" where they are off, as to a user who does not administer the
 * repository, since only an administrator reads that setting. `rights` then says which of the two it is, by the answer
 * of `gh api repos/{owner}/{repo} --jq .permissions.admin`. To who does not administer it the list of the alerts tells:
 * GitHub gives it only where they are on, and where they are off says so. Any other refusal of it says nothing of that.
 */
export function warningsBy(alerts: Answer, rights: () => Answer, list: () => Answer): "yes" | "no" | NotDone {
  if (alerts.status === 0) return "yes";
  const why = notDone(alerts);
  if ("refused" in why || !/\bHTTP 404\b/.test(why.unknown)) return why;
  const rightsSay = either(rights(), "yes", "no");
  if (rightsSay === "yes") return "no";
  const listed = list();
  if (listed.status === 0) return "yes";
  if (saysOff(listed)) return "no";
  const hides = 'GitHub answers "not found" to a user who does not administer the repository, and';
  if (rightsSay === "no") return { unknown: `${hides} gh's user does not`, shownTo: "administrators" };
  return { unknown: `${hides} whether gh's user does is not known: ${rightsSay.unknown}` };
}

/** `pause` waits as long as it is told, and not at all in a test. */
export function settingsBy(ask: Ask, branch: string, pause = sleep): Settings {
  const host = remembering(ask);
  const alerts = `${REPOSITORY}/vulnerability-alerts`;
  const settled = <S extends Setting>(setting: S): S => settling(host, setting, pause);
  return {
    squash: settled(ofRepository(host, SQUASH)),
    deletion: settled(ofRepository(host, DELETION)),
    history: settled(ofBranch(host, branch, HISTORY)),
    pullRequest: settled(ofBranch(host, branch, PULL_REQUEST)),
    warnings: settled({
      read: () =>
        warningsBy(
          host.read(alerts),
          () => host.read(REPOSITORY, "--jq", ADMINISTERS),
          () => host.read(`${REPOSITORY}/dependabot/alerts?per_page=1`, "--jq", "length"),
        ),
      write: () => send(host, "PUT", alerts),
    }),
  };
}
