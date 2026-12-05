// What a session posts by hand to a public repository's issues and PRs (`gh issue create`, `gh pr comment`, the API's
// fields) goes through the names scan first (lib/names.ts), as `pr`'s push does (design §15). The text is what the
// command line holds, heredocs included, and the files it names for a body or a field. A text the hook cannot see is
// refused, since a check that cannot decide denies: one the shell expands (a variable, a command substitution, outside
// single quotes and quoted heredocs), standard input without a heredoc, a file that is not a regular one of a body's
// size, a post another program runs (`bash -c`, `xargs`), a relative file after the line changes folder. A post whose
// repository the command does not say in its own words, or in a form the scan reads (a GraphQL mutation, a `cd` first,
// a URL it does not read), is scanned as public; so is one the hook finds in another program's words or in a heredoc
// alone. Like the deny rules, it reads the command a session writes: a script that posts gets past it.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isPublicRepo, originRepo, type GhRunner } from "../../lib/gh.ts";
import { hostNames, nameSpans, withoutRepo } from "../../lib/names.ts";
import { deny } from "./hook.ts";

// A gh command that writes to an issue or a PR, or an API call that sends fields.
// Flags may come before the subcommand, and a short flag's value may be attached (`-fbody=…`).
const WRITES = String.raw`(?:issue|pr)\b.*\s(?:create|comment|edit|review|close|reopen)\b`;
const SENDS = String.raw`api\b.*\s(?:-f|-F|--field|--raw-field|--input)`;
// A program that runs the command it is given: a post it runs is one the hook cannot read as gh would.
const SHELLS = "bash sh zsh dash pwsh powershell cmd eval exec command";
const WRAPPERS = new Set(`${SHELLS} xargs env nohup timeout sudo nice time watch parallel script`.split(" "));
// What comes before a command's program: a shell keyword, a variable it sets, nothing left of a subshell's opening.
const SKIPPED = /^(?:if|then|else|elif|do|while|until|!|\w+=.*|)$/s;
// What makes gh pick another repository than the one the hook's folder has.
const MOVES = new Set(["cd", "pushd", "popd"]);
const REPO_VARIABLE = /^(?:GH_REPO|GH_HOST|GIT_DIR|GIT_WORK_TREE)=/;
// gh with a folder, `.exe`, quotes, a subshell's opening or another letter case: a post read too widely is only scanned.
const POST = new RegExp(String.raw`(?:^|\s)(?:\S*[/\\"'({])?gh(?:\.exe)?["']*\s+(?:${WRITES}|${SENDS})`, "is");
// A heredoc: its quote, its delimiter, the rest of its first line and its body, up to the delimiter's own line.
const HEREDOC = /<<-?[\t ]*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n[\t ]*\2[\t ]*(?=\n|$)/g;
// What the shell expands: a parameter, a command substitution in either form.
const EXPANSION = /(?:^|[^\\])(?:\$[\w{(@*#?!$'"-]|`)/;
const REPO = /^(?:(?:https:\/\/)?github\.com\/)?([\w.-]+\/[\w.-]+)$/;
const ISSUE_URL = /^https?:\/\/(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/\d+/i;
const API_REPO = /^\/?repos\/([\w.-]+\/[\w.-]+)/;
// GitHub's longest issue or comment body is 65,536 characters, at most 4 bytes each.
const MAX_FILE_BYTES = 262_144;
const CANNOT_SEE = "Honsha scans a post for personal names, and cannot see";
const WRITE_IT = "write the text in a file and pass the file";

/**
 * The refusal of a post that names someone, or undefined. `root` is the project the session works in; `namesDir` the
 * host folder that holds names.txt.
 */
export async function checkPost(
  command: string,
  { cwd, root }: { cwd: string; root: string },
  { gh, namesDir }: { gh: GhRunner; namesDir: string },
): Promise<object | undefined> {
  const { commands, expands } = lex(command);
  const posting = commands.filter((words) => POST.test(words.join(" ")));
  if (posting.length === 0 && !POST.test(command)) return undefined;
  if (expands) return deny(`${CANNOT_SEE} a text the shell expands (a variable, a substitution): ${WRITE_IT}.`);
  const files = postedFiles(commands.flat());
  if (files.includes("-") && !new RegExp(HEREDOC.source).test(command))
    return deny(`${CANNOT_SEE} standard input without a heredoc: ${WRITE_IT}.`);
  if (commands.some((words) => program(words) !== "gh" && words.some((word) => WRAPPERS.has(base(word)))))
    return deny(`${CANNOT_SEE} a post that another program runs: run gh itself.`);
  const moves = commands.map((words) => MOVES.has(program(words)) || words.some((word) => REPO_VARIABLE.test(word)));
  if (moves.includes(true) && files.some((file) => file !== "-" && !path.isAbsolute(file)))
    return deny(`${CANNOT_SEE} which file a post reads after the line changes folder: give the file's absolute path.`);
  // A post the hook reads as another program's, or only in a heredoc a program reads, goes it cannot tell where.
  const destinations = posting.flatMap((words) =>
    program(words) === "gh" ? destination(words, moves.slice(0, commands.indexOf(words) + 1), root) : [undefined],
  );
  if (posting.length === 0) destinations.push(undefined);
  const repos = [...new Set(destinations.filter((repo) => repo !== undefined))];
  const visible = await Promise.all(repos.map((repo) => isPublicRepo(gh, repo)));
  const open = repos.filter((_, at) => visible[at] === true);
  const unknown = destinations.includes(undefined);
  if (!unknown && open.length === 0) return undefined;
  // Only a public repository's own owner and name are no hit: a private one's stay on the list.
  const names = open.reduce((list, repo) => withoutRepo(list, repo), await hostNames(gh, namesDir));
  const hits = places("command line", command, names);
  for (const file of files.filter((name) => name !== "-")) {
    const full = path.resolve(cwd, file);
    const stat = statSync(full);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES)
      return deny(`${CANNOT_SEE} ${file}: a post reads a regular file of at most ${MAX_FILE_BYTES} bytes.`);
    hits.push(...places(`file ${file}`, readFileSync(full, "utf8"), names));
  }
  if (hits.length === 0) return undefined;
  const where = unknown ? "This post may go to a public repository" : `${open.join(", ")} is public`;
  return deny(
    `${where}, and ${hits.length} places of it hold a personal name (not printed here):\n  ${hits.join("\n  ")}\n` +
      "Remove each one and post again. A hit that is a common word, because a repository is named like one, is the " +
      "person's to drop with a `!word` line in names.txt.",
  );
}

/**
 * Where a post goes: the repository its own words name, else the origin's; undefined when that cannot be told, because
 * it or an earlier command (`moves`, up to it) changed folder or set a variable that picks the repository, or because
 * it is an API call that names no repository (a GraphQL query reads, and the origin decides for it).
 */
function destination(words: readonly string[], moves: readonly boolean[], root: string): (string | undefined)[] {
  const named = targets(words);
  if (named.includes(null)) return [undefined];
  if (named.length > 0) return named.filter((repo) => repo !== null);
  const api = words.includes("api") && (!words.includes("graphql") || /\bmutation\b/.test(words.join(" ")));
  return [api || moves.includes(true) ? undefined : originRepo(root)];
}

/**
 * The line's commands, each as the words the shell splits it into, quotes removed, heredoc bodies aside; and whether
 * the shell expands anything in it: outside single quotes, or in the body of a heredoc whose delimiter is not quoted.
 * `;`, `&`, `|` and a new line end a command.
 */
function lex(command: string): { commands: string[][]; expands: boolean } {
  let expands = false;
  const line = command.replace(HEREDOC, (...[, quote, tag, rest, body]: string[]) => {
    if (quote === "" && EXPANSION.test(body ?? "")) expands = true;
    return `<<${tag ?? ""}${rest ?? ""}`;
  });
  const commands: string[][] = [];
  let words: string[] = [];
  let [word, quote, open] = ["", "", false];
  for (let at = 0; at <= line.length; at += 1) {
    const char = at < line.length ? line.charAt(at) : "\n";
    if (quote === "" && /\s|[;&|]/.test(char)) {
      if (open) words.push(word);
      [word, open] = ["", false];
      if (/[\n;&|]/.test(char) && words.length > 0) {
        commands.push(words);
        words = [];
      }
    } else if (quote !== "'" && char === "\\") {
      [word, open, at] = [word + line.charAt(at + 1), true, at + 1];
    } else if (char === quote || (quote === "" && (char === "'" || char === '"'))) {
      [quote, open] = [quote === "" ? char : "", true];
    } else {
      if (quote !== "'" && EXPANSION.test(` ${line.slice(at, at + 2)}`)) expands = true;
      if (quote === "" && line.startsWith("<(", at)) expands = true;
      [word, open] = [word + char, true];
    }
  }
  return { commands, expands };
}

/**
 * The repositories the command names as its target, in its own words, never in a text it posts: by flag, `GH_REPO`,
 * the API's endpoint, or an issue or PR URL that is no flag's value.
 */
function targets(words: readonly string[]): (string | null)[] {
  const api = words.indexOf("api");
  const found = words.flatMap((word, at) => {
    const before = words[at - 1] ?? "";
    // A repository a flag or GH_REPO gives in a form the scan does not read is null: the target is unknown.
    if (before === "-R" || before === "--repo") return [REPO.exec(word)?.[1] ?? null];
    // A URL is a target even after a flag, which may take no value; one the scan does not read makes it unknown.
    if (/^https?:\/\//i.test(word)) return [ISSUE_URL.exec(word)?.[1] ?? null];
    if (/^-[^-=]$|^--[^=]+$/.test(before)) return [];
    if (/^-R./.test(word)) return [REPO.exec(word.slice(2).replace(/^=/, ""))?.[1] ?? null];
    if (word.startsWith("--repo=")) return [REPO.exec(word.slice(7))?.[1] ?? null];
    if (word.startsWith("GH_REPO=")) return [REPO.exec(word.slice(8))?.[1] ?? null];
    if (api !== -1 && at > api) return [API_REPO.exec(word)?.[1]];
    return [ISSUE_URL.exec(word)?.[1]];
  });
  return [...new Set(found.filter((repo) => repo !== undefined))];
}

/**
 * The program a command runs: its first word after the shell's keywords and the variables it sets, without a subshell's
 * or a group's opening, folder or `.exe`.
 */
function program(words: readonly string[]): string {
  return base(words.map((word) => word.replace(/^[({]+/, "")).find((word) => !SKIPPED.test(word)) ?? "");
}

/** A word as a program's name: without folder, `.exe` or letter case. */
function base(word: string): string {
  return word
    .slice(word.lastIndexOf("/") + 1)
    .replace(/\.exe$/i, "")
    .toLowerCase();
}

/** The files the command posts from, as written: `-` is standard input. */
function postedFiles(words: readonly string[]): string[] {
  return words.flatMap((word, at) => {
    // A long flag's value follows it or `=`; a short one's may be attached, with or without `=`.
    const flag = /^(?:(?:--body-file|--input|--field)(?:=(.*))?|-F=?(.*))$/s.exec(word);
    if (flag === null) return [];
    const attached = flag[1] ?? flag[2] ?? "";
    const value = attached !== "" || flag[1] !== undefined ? attached : (words[at + 1] ?? "");
    if (!value.includes("=")) return [value];
    const field = value.slice(value.indexOf("=") + 1);
    return field.startsWith("@") ? [field.slice(1)] : [];
  });
}

/** Where the names occur in `text`, by line. */
function places(label: string, text: string, names: readonly string[]): string[] {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, at) =>
    nameSpans(line, names).length > 0 ? [lines.length > 1 ? `${label} line ${at + 1}` : label] : [],
  );
}
