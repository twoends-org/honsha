// Which commands of `gh` a session may run: those that read, and those that open a pull request, write its title and its
// text again, mark it ready and check its branch out. Whatever else gh does, today or in a later version, is the
// person's. An alias or an extension may be any command, and is not on the list either.

/** What a session may run, for whoever is refused another command. */
export const RUNS =
  "`gh pr` with list, view, status, checks, diff, create, ready, checkout, and edit of the title and the text alone; " +
  "what lists and views issues, repositories, runs, workflows, releases, labels, rulesets, caches, variables and the " +
  "names of secrets; `gh search`, `gh status`, `gh auth status` and `gh help <command>`; and `gh api` where the line " +
  "shows that it only reads: the address written in it, no method but GET, nothing sent, or a query of GraphQL as text";

/** The commands of a session, each by its group and its action. */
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

/** Those that have no action, and what gh prints of itself. */
const ALONE = new Set(["status", "help", "version"]);

/** A word of which the line does not say what it holds: a command inside the line gives it, or a variable. */
const isUnsaid = (word: string): boolean => /^($|[$@])/.test(word);

/**
 * The group and the action of a command of `gh`, as `pr` and `merge`. gh takes any option before them with the word
 * after it, but for one that holds `=` or a value of its own, and for `--help`, which a later `--help=false`
 * takes back. `--version` is the other that takes none, but gh runs no command that has it. A word that a command inside
 * the line gives is empty, and may be either.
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

/** The groups of the list. */
const GROUPS = new Set(["api", "auth", ...[...LIST].map((command) => command.replace(/ .*/, ""))]);

/**
 * Whether gh only prints itself or the help of a group. An alias, which may stand under a group too, and an extension are
 * given a `--help` or a `-h` as any other word, and may do anything: `gh help` prints the help of whatever command and runs none.
 */
const printsHelp = ([, group, option, ...more]: string[]): boolean =>
  group === undefined ||
  (option === undefined && /^(-h|--(help|version))$/.test(group)) ||
  ((option === "--help" || option === "-h") && more.length === 0 && GROUPS.has(group));

/** Which options a command may have here: those that take a value, some by a letter too, and those that take none. */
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

/** Of `gh pr edit`, what writes the title and the text again: another base, a reviewer or a label is the person's. */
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

/**
 * What the words of a command give, those that are no option and each option with its value, or null where one is not
 * among those that it may have: it may take the next word, or do anything.
 */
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

/** Whether a query of GraphQL only reads, by its text without the texts and the comments inside it, which call nothing. */
function isReading(query: string): boolean {
  const calls = query.replace(/"""(\\"""|[^])*?"""|"(\\.|[^"\\])*"|#.*/g, "");
  return /^\s*(\{|query\b)/.test(calls) && !/\b(mutation|subscription)\b/.test(calls);
}

/** Whether the words of `gh api` show that it only reads. With no method, gh asks by a POST where it sends something. */
function readsByApi(words: string[]): boolean {
  const given = givenIn(words, OF_API);
  // The first is `api` itself, and gh takes one address.
  const [, address = ""] = given?.bare ?? [];
  if (given === null || given.bare.length !== 2 || isUnsaid(address)) return false;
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

/** Whether a session may run this command, whose group and action are given. */
function mayRun(words: string[], group: string | undefined, action: string | undefined): boolean {
  if (printsHelp(words)) return true;
  if (group === undefined) return false;
  if (group === "api") return readsByApi(words);
  // It prints the token of each account where it is asked to.
  if (group === "auth" && action === "status")
    return !words.slice(1).some((word) => isUnsaid(word) || /^(-a*t|--show-token)/.test(word));
  if (group === "pr" && action === "edit") {
    // Beside `pr` and `edit` it takes one word, which says the pull request: another may be an option from a variable.
    const given = givenIn(words, OF_EDIT);
    return given !== null && given.bare.length <= 3;
  }
  return ALONE.has(group) || LIST.has(`${group} ${action}`);
}

/**
 * Why a session may not run a command of `gh`, by what it does where the command's own name says it, and null for one
 * that it may: what a call to the interface would do is not read, and has the words of every other command. Of the
 * accounts: gh may hold the person's own beside the one of the sessions, and a token that is printed is an account too,
 * for whoever gives it back to gh.
 */
export function refuses(words: string[]): "merges" | "approves" | "settings" | "account" | "unlisted" | null {
  const [group, action] = groupAndAction(words);
  if (mayRun(words, group, action)) return null;
  if (group === "pr" && action === "merge") return "merges";
  if (group === "pr" && action === "review" && words.some((word) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)=?$/.test(word)))
    return "approves";
  if (group === "auth") return "account";
  if (group === "secret" || (group === "repo" && /^(edit|rename|archive|unarchive|delete)$/.test(action ?? "")))
    return "settings";
  return "unlisted";
}
