// The settings of a repository on GitHub that the plugin wants: how each is read, and how it is put right. What GitHub
// answers is read here into a value of the contract, and nothing of it goes further as it came.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import type { NotDone, Said, Setting, Settings } from "../../base/module.ts";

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

/** The JSON of an answer, or undefined where gh ended with an error or printed none. */
function parsed(answer: Answer): unknown {
  if (answer.status !== 0) return undefined;
  try {
    return JSON.parse(answer.stdout);
  } catch {
    return undefined;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
const administers = ({ read }: Remembering): "yes" | "no" | NotDone =>
  either(read(REPOSITORY, "--jq", ADMINISTERS), "yes", "no");

/** GitHub answers "not found" to a user who may not change a setting, which says nothing of what is missing. */
function send(host: Remembering, method: string, path: string, body?: object): NotDone | null {
  const args = ["--method", method, path];
  const answer = body === undefined ? host.write(args) : host.write([...args, "--input", "-"], JSON.stringify(body));
  if (answer.status === 0) return null;
  const why = notDone(answer);
  if ("refused" in why || !/\bHTTP 40[34]\b/.test(why.unknown) || administers(host) !== "no") return why;
  return {
    unknown: `${why.unknown}: gh's user does not administer the repository. The person changes to the account that does by \`gh auth switch\`, runs this again, and changes back: every session here works as the account that is active`,
  };
}

/** How long GitHub is given to say what it took, in milliseconds: for a moment after a change it answers as before. */
const WAITS = [500, 1000, 2000, 2000];

const sleep = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** A setting that is read again for a while after GitHub took its change, as long as it is still said not to be so. */
function settling(host: Remembering, { read, write }: Setting, pause: (ms: number) => void): Setting {
  let taken = false;
  return {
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
      if (!isRecord(held)) return notDone(answer);
      // GitHub leaves these fields out of its answer to a user who may not write in the repository.
      if (Object.keys(wanted).some((field) => (held[field] ?? null) === null))
        return { unknown: "GitHub shows it to whoever may write in the repository, and not to gh's user" };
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

const isOn = (held: unknown): boolean => isRecord(held) && held.enabled === true;

/**
 * What a classic protection, as GitHub gives it, holds everyone to, in the names of the rules. One that lets
 * administrators pass holds to nothing, and one that names who may push with no pull request holds to no pull request.
 */
export function heldToBy(protection: Record<string, unknown>): string[] {
  if (!isOn(protection.enforce_admins)) return [];
  const { allow_deletions, allow_force_pushes, required_pull_request_reviews: reviews } = protection;
  const passes = isRecord(reviews) ? (reviews.bypass_pull_request_allowances ?? {}) : {};
  const nobodyPasses = isRecord(passes) && ["users", "teams", "apps"].every((each) => isNone(passes[each] ?? []));
  return [
    ...(isOn(allow_deletions) ? [] : ["deletion"]),
    ...(isOn(allow_force_pushes) ? [] : ["non_fast_forward"]),
    ...(isRecord(reviews) && nobodyPasses ? ["pull_request"] : []),
  ];
}

const isNone = (value: unknown): boolean => Array.isArray(value) && value.length === 0;

/** The rules of the branch's classic protection, which GitHub does not name among those of its rulesets. */
function classicRules({ read }: Remembering, branch: string): string[] | NotDone {
  const at = `${REPOSITORY}/branches/${encodeURIComponent(branch)}`;
  const answer = read(`${at}/protection`);
  const held = parsed(answer);
  if (isRecord(held)) return heldToBy(held);
  const why = notDone(answer);
  if (/\bBranch not protected\b/i.test("unknown" in why ? why.unknown : "")) return [];
  // Only an administrator reads the protection; whether there is any, everyone who reads the repository does.
  return either(read(at, "--jq", ".protected"), "yes", "no") === "no" ? [] : why;
}

/**
 * A setting that is rules of the branch, whichever ruleset or protection of the repository or of its organisation gives
 * them. Whom a ruleset lets pass its rules GitHub does not say here.
 */
function ofBranch(host: Remembering, branch: string, wanted: { type: string }[]): Setting {
  const holds = (rules: string[]): boolean => wanted.every(({ type }) => rules.includes(type));
  return {
    read() {
      const answer = host.read(
        `${REPOSITORY}/rules/branches/${encodeURIComponent(branch)}?per_page=100`,
        "--jq",
        "[.[].type]",
      );
      const rules = parsed(answer);
      if (!isTexts(rules)) return notDone(answer);
      if (holds(rules)) return "yes";
      const classic = classicRules(host, branch);
      if (!Array.isArray(classic)) return classic;
      return holds([...rules, ...classic]) ? "yes" : "no";
    },
    write: () => writeRules(host, `refs/heads/${branch}`, wanted),
  };
}

/**
 * Adds the rules to the plugin's ruleset, and makes it where there is none. The rules that it has stay, and the branches
 * that it is on or passes over, which may be the person's own, but for this one: it is on, and nobody passes it, also
 * where someone had turned it off or let some pass.
 */
function writeRules(host: Remembering, ref: string, wanted: { type: string }[]): NotDone | null {
  const at = `${REPOSITORY}/rulesets`;
  const own = `[.[] | select(.name == "${RULESET}" and .target == "branch") | .id]`;
  const listed = host.read(`${at}?includes_parents=false&per_page=100`, "--jq", own);
  const ids = parsed(listed);
  if (!Array.isArray(ids)) return notDone(listed);
  const id: unknown = ids[0];
  const body = (include: string[], exclude: string[], rules: object[]): object => ({
    name: RULESET,
    target: "branch",
    enforcement: "active",
    bypass_actors: [],
    conditions: { ref_name: { include, exclude } },
    rules,
  });
  if (id === undefined) return send(host, "POST", at, body([ref], [], wanted));
  if (typeof id !== "number") return notDone(listed);
  const found = host.read(`${at}/${id}`, "--jq", "{rules} + (.conditions.ref_name | {include, exclude})");
  const held = parsed(found);
  if (!isRecord(held)) return notDone(found);
  const { include, exclude, rules } = held;
  if (!isTexts(include) || !isTexts(exclude) || !Array.isArray(rules) || !rules.every(isRecord)) return notDone(found);
  const missing = wanted.filter(({ type }) => rules.every((rule) => rule.type !== type));
  return send(
    host,
    "PUT",
    `${at}/${id}`,
    body(
      [...new Set([...include, ref])],
      exclude.filter((each) => each !== ref),
      [...rules, ...missing],
    ),
  );
}

/**
 * Whether GitHub warns of vulnerable dependencies, by the answer of `gh api repos/{owner}/{repo}/vulnerability-alerts`:
 * no content where the alerts are on, and "not found" where they are off, as to a user who does not administer the
 * repository, since only an administrator reads that setting. `rights` then says which of the two it is, by the answer
 * of `gh api repos/{owner}/{repo} --jq .permissions.admin`.
 */
export function warningsBy(alerts: Answer, rights: () => Answer): "yes" | "no" | NotDone {
  if (alerts.status === 0) return "yes";
  const why = notDone(alerts);
  if ("refused" in why || !/\bHTTP 404\b/.test(why.unknown)) return why;
  const rightsSay = either(rights(), "yes", "no");
  if (rightsSay === "yes") return "no";
  const user =
    rightsSay === "no"
      ? "gh's user does not: the person looks for it in the repository's settings, or runs `honsha host apply` with the account that does"
      : `whether gh's user does is not known: ${rightsSay.unknown}`;
  return {
    unknown: `GitHub answers "not found" to a user who does not administer the repository, and ${user}`,
  };
}

/** `pause` waits as long as it is told, and not at all in a test. */
export function settingsBy(ask: Ask, branch: string, pause = sleep): Settings {
  const host = remembering(ask);
  const alerts = `${REPOSITORY}/vulnerability-alerts`;
  const settled = (setting: Setting): Setting => settling(host, setting, pause);
  return {
    squash: settled(ofRepository(host, SQUASH)),
    deletion: settled(ofRepository(host, DELETION)),
    history: settled(ofBranch(host, branch, HISTORY)),
    pullRequest: settled(ofBranch(host, branch, PULL_REQUEST)),
    warnings: settled({
      read: () => warningsBy(host.read(alerts), () => host.read(REPOSITORY, "--jq", ADMINISTERS)),
      write: () => send(host, "PUT", alerts),
    }),
  };
}
