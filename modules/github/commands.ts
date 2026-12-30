// Which commands of `gh` a session may run: those that read, and those that open a pull request, write its text again,
// mark it ready or check it out. Whatever else gh does, now or in a later version, is the person's, as is an alias or
// an extension, which may be any command.

/** What a refusal tells the session that it may run. */
export const RUNS =
  "`gh pr` with list, view, status, checks, diff, create, ready, checkout, and edit of the title and the text alone; " +
  "what lists and views issues, repositories, runs, workflows, releases, labels, rulesets, caches, variables and the " +
  "names of secrets; `gh search`, `gh status`, `gh auth status` and `gh help <command>`; and `gh api` where the line " +
  "shows that it only reads: the address written in it, no method but GET, nothing sent, or a query of GraphQL as text";

const LIST = new Set(
  Object.entries({
    pr: "list view status checks diff create edit ready checkout",
    issue: "list view status",
    repo: "list view",
    run: "list view watch download",
    workflow: "list view",
    release: "list view",
    label: "list",
    ruleset: "list view check",
    cache: "list",
    variable: "list get",
    secret: "list",
    search: "code commits issues prs repos",
  }).flatMap(([group, actions]) => actions.split(" ").map((action) => `${group} ${action}`)),
);

const WITHOUT_ACTION = new Set(["status", "help", "version"]);

/** A command inside the line leaves a word empty, and a variable leaves its name. */
const isNotShown = (word: string): boolean => /^($|[$@])/.test(word);

/**
 * gh takes the word after any option before them as its value, but for an option that holds one, after `=` or after its
 * letter, and for `--help`, which a later `--help=false` takes back. `--version` takes none either, but gh runs no
 * command that has it.
 */
function groupAndAction(words: string[]): string[] {
  const found: string[] = [];
  for (let at = 1; at < words.length && found.length < 2; at++) {
    const word = words[at] ?? "";
    if (word !== "--help" && /^(--[^=]+|-[^-=])$/.test(word)) at++;
    else if (!word.startsWith("-")) found.push(word);
  }
  return found;
}

const GROUPS = new Set(["api", "auth", ...[...LIST].map((command) => command.replace(/ .*/, ""))]);

/**
 * Whether gh runs no command. An alias, which may stand under a group too, and an extension take `--help` or `-h` as
 * any other word and may do anything, so it counts only right after a group of the list.
 */
const printsHelp = ([, group, option, ...more]: string[]): boolean =>
  group === undefined ||
  (option === undefined && /^(-h|--(help|version))$/.test(group)) ||
  ((option === "--help" || option === "-h") && more.length === 0 && GROUPS.has(group));

/** Those of `names` take a value, some by a letter too, and those of `plain` take none. */
interface Options {
  letters: Map<string, string>;
  names: Set<string>;
  plain: RegExp;
}

const OF_API: Options = {
  letters: new Map([
    ["f", "raw-field"],
    ["F", "field"],
    ["H", "header"],
    ["p", "preview"],
    ["q", "jq"],
    ["t", "template"],
    ["X", "method"],
  ]),
  names: new Set(["raw-field", "field", "header", "preview", "jq", "template", "method", "cache", "hostname", "input"]),
  plain: /^(-i|--(include|paginate|slurp|silent))$/,
};

/** Another base, a reviewer or a label is the person's to give. */
const OF_EDIT: Options = {
  letters: new Map([
    ["t", "title"],
    ["b", "body"],
    ["F", "body-file"],
    ["R", "repo"],
  ]),
  names: new Set(["title", "body", "body-file", "repo"]),
  plain: /^(-h|--help)$/,
};

/** Null where an option is not one of these: it may take the next word as its value, or do anything. */
function givenIn(
  words: string[],
  { letters, names, plain }: Options,
): { bare: string[]; options: [string, string][] } | null {
  const bare: string[] = [];
  const options: [string, string][] = [];
  for (let at = 1; at < words.length; at++) {
    const word = words[at] ?? "";
    if (plain.test(word)) continue;
    if (!word.startsWith("-")) {
      bare.push(word);
      continue;
    }
    const [, longName, longValue] = /^--([a-z-]+)(?:=([^]*))?$/.exec(word) ?? [];
    // `-i` of `gh api`, which takes no value, may stand before another letter in one word.
    const [, letter, shortValue] = /^-i*([a-zA-Z])([^]*)$/.exec(word) ?? [];
    const name = longName ?? letters.get(letter ?? "");
    if (name === undefined || !names.has(name)) return null;
    const value = longName === undefined ? shortValue?.replace(/^=/, "") : longValue;
    const isNext = longName === undefined ? shortValue === "" : longValue === undefined;
    options.push([name, (isNext ? words[++at] : value) ?? ""]);
  }
  return { bare, options };
}

/** The texts and the comments inside a query call nothing, so they are taken out before it is read. */
function isReading(query: string): boolean {
  const calls = query.replace(/"""(\\"""|[^])*?"""|"(\\.|[^"\\])*"|#.*/g, "");
  return /^\s*(\{|query\b)/.test(calls) && !/\b(mutation|subscription)\b/.test(calls);
}

/** With no method, gh asks by a POST where it sends something. */
function readsByApi(words: string[]): boolean {
  const given = givenIn(words, OF_API);
  // The first is `api` itself, and gh takes one address.
  const [, address = ""] = given?.bare ?? [];
  if (given === null || given.bare.length !== 2 || isNotShown(address)) return false;
  const valuesOf = (...names: string[]): string[] =>
    given.options.filter(([name]) => names.includes(name)).map(([, value]) => value);
  const fields = valuesOf("raw-field", "field");
  const isSending = fields.length > 0 || valuesOf("input").length > 0;
  const methods = valuesOf("method");
  if (/^(https:\/\/[^/]+\/(api\/)?|\/)?graphql$/.test(address)) {
    const queries = fields.filter((field) => field.startsWith("query="));
    const asksOnce = queries.length === 1 && valuesOf("input").length === 0 && methods.length === 0;
    return asksOnce && isReading(queries[0]?.slice("query=".length) ?? "");
  }
  return methods.length === 0 ? !isSending : methods.every((method) => /^(GET|HEAD)$/i.test(method));
}

function mayRun(words: string[], group: string | undefined, action: string | undefined): boolean {
  if (printsHelp(words)) return true;
  if (group === undefined) return false;
  if (group === "api") return readsByApi(words);
  // It prints the token of each account where it is asked to.
  if (group === "auth" && action === "status")
    return !words.slice(1).some((word) => isNotShown(word) || /^(-a*t|--show-token)/.test(word));
  if (group === "pr" && action === "edit") {
    // Beside `pr` and `edit` it takes one word, which says the pull request: another may be an option from a variable.
    const given = givenIn(words, OF_EDIT);
    return given !== null && given.bare.length <= 3;
  }
  return WITHOUT_ACTION.has(group) || LIST.has(`${group} ${action}`);
}

/**
 * Null where a session may run it. A refused call of `gh api` is `unlisted`, since what it would do is not read, and
 * all of `gh auth` is `account`: gh may hold the person's own beside the one of the sessions, and a token that is
 * printed gives an account to whoever has it.
 */
export function refuses(
  words: string[],
): "merges" | "approves" | "settings" | "account" | "follows" | "unlisted" | null {
  const [group, action] = groupAndAction(words);
  if (mayRun(words, group, action)) return null;
  if (group === "pr" && action === "merge") return "merges";
  if (group === "pr" && action === "review" && words.some((word) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)=?$/.test(word)))
    return "approves";
  if (group === "auth") return "account";
  if (group === "secret" || (group === "repo" && /^(edit|rename|archive|unarchive|delete)$/.test(action ?? "")))
    return "settings";
  // `gh event listen` makes a subscription on the host.
  if (group === "event") return "follows";
  return "unlisted";
}
