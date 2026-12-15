// Whether a session may edit a file of a project that has joined: only inside a piece of work, and in the standard
// and planned lanes only once its plan is approved. The work's own file is always open, since the plan is written
// there. It judges the session's edit tools alone: what a shell command writes gets past it, so it stops a mistake
// and is no boundary.

import { BRANCH_PREFIX, isClosed, nameOfBranch, parseWork, planProblems, WORK_FOLDER } from "./work.ts";

export interface EditAttempt {
  /** The file to edit, from the project's root, with forward slashes. */
  path: string;
  /** False in a repository that has no commit yet, where there is nothing to open a work from. */
  hasCommit: boolean;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
  /** Reads a file of the project, or gives null where it is missing. */
  read(path: string): string | null;
}

/** Why the edit is refused, in words for the session, or null where it may go on. */
export function editRefusal({ path, hasCommit, branch, defaultBranch, read }: EditAttempt): string | null {
  if (!hasCommit) return null;
  const name = nameOfBranch(branch);
  if (name === null) {
    return (
      `No work is open: ${branch || "HEAD"} is not a work's branch (\`${BRANCH_PREFIX}<number>-<slug>\`). ` +
      `Follow the skill \`honsha:work\` from its first step; \`honsha work new\` opens the work, from ${defaultBranch} or from a branch that holds nothing of its own.`
    );
  }
  const file = `${WORK_FOLDER}/${name}.md`;
  if (path === file) return null;
  const text = read(file);
  if (text === null)
    return `${file} is missing, and it is the file of this branch's work: restore it before you change anything else.`;
  if (isClosed(text)) {
    return `The work ${name} is closed. If the person asks for more on it, \`honsha work reopen\` opens it again; anything else is a new work.`;
  }
  const problems = planProblems(parseWork(text));
  if (problems.length > 0) {
    return (
      `The plan of ${name} is not approved yet, so only ${file} may be edited: ${problems.join("; ")}. ` +
      "Write the plan there, show it to the person, and stop until they say yes."
    );
  }
  return null;
}

export interface ShellAttempt {
  /** The line that the session is about to give to a shell. */
  line: string;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
  /** Whether the shell is PowerShell, which reads quotes its own way. */
  powershell?: boolean;
}

/** What may come before a command's name and is not it: a variable set for it alone, a word of the shell's own, a program that only starts another. */
const BEFORE_NAME = /^(\w+=.*|[{!]|if|while|until|then|do|else|elif|time|exec|command|env|nohup|xargs)$/i;

/** Where the text of a here-document ends, at the end of the line that is its last: null where no line is. */
function heredocEnd(line: string, from: number, last: string): number | null {
  let start = from + 1;
  while (start <= line.length) {
    const end = line.indexOf("\n", start);
    const stop = end === -1 ? line.length : end;
    if (line.slice(start, stop).trim() === last) return stop;
    if (end === -1) break;
    start = end + 1;
  }
  return null;
}

/** What stands in a word for the output of a command inside it, between `$(` and `)` or backticks. */
const SUBSTITUTED = "\u0000";

/**
 * A word as it is written, without what a command inside it gives: that can be anything, so a word is read by what
 * is written of it wherever it is read to refuse the line, and an option is known by it. Whether the next word is an
 * option's value is read of the word as the line gives it: one that holds more than the option, a command inside it
 * included, may carry its value, and the next word is read on its own.
 */
function literal(word: string): string {
  return word.replaceAll(SUBSTITUTED, "");
}

/** The signs that open and close a text between single quotes, and between double quotes, in `sh`. */
const SH_QUOTES = { singles: "'", doubles: '"' };

/**
 * The same signs in PowerShell, which takes as quotes the typographic ones too: from U+2018 to U+201B as a single
 * quote, and from U+201C to U+201E as a double one. A text opened by one sign closes at any sign of its kind.
 */
const POWERSHELL_QUOTES = { singles: "'‘’‚‛", doubles: '"“”„' };

/** Whether PowerShell's text of more lines than one begins at the `@` there: one of the quotes, then a line end. */
function hereString(line: string, at: number, quotes: string): boolean {
  const quote = line.charAt(at + 1);
  return quote !== "" && quotes.includes(quote) && /^\r?\n/.test(line.slice(at + 2, at + 4));
}

/** Why a line is refused whose commands the guard cannot tell apart, with how to write it instead. */
const UNREAD_LINE =
  "The guard cannot tell where a `$( )` that holds `case` or `esac` ends, so it cannot read the commands of this " +
  "line, and the line is not run. Write the `case` outside the `$( )`, and pass its result on through a variable.";

/**
 * The commands of a shell's line, each as its words: one for each part between `&&`, `||`, `;`, `|`, `&` and line
 * ends, and one for a command that stands inside another, between brackets or backticks. The command around one
 * between `$(` and `)` or backticks goes on after it, where the inner one stands as `SUBSTITUTED` in a word. What is
 * between quotes is one word and is not read for commands, but for one inside `"` that the shell would run; a comment,
 * and the text of a here-document, are not read at all. It follows the quotes as `sh` reads them, or as PowerShell
 * does, where the backtick runs nothing and is what takes the next sign as it is, and where a typographic quote is a
 * quote too (`POWERSHELL_QUOTES`).
 *
 * A `)` closes the innermost `$(`, as in bash but at the end of a pattern of a `case`. Where `case` and `esac` are
 * words of bash's own is a grammar that the guard does not copy: in bash, a word that reads one of them, however it is
 * quoted, while a `$(` is open makes a line whose commands it cannot tell apart, and it gives null for it. PowerShell
 * has no such word.
 */
function commandsOf(line: string, powershell = false): string[][] | null {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  // What the place is inside of, the innermost last: `"` for double quotes of any sign, a bracket, `$(` or a pair of
  // backticks.
  const inside: string[] = [];
  // The words of each command that a substitution stands inside, the innermost last, taken up where it closes.
  const around: { words: string[]; word: string }[] = [];
  let single = false;
  // Whether a word has read `case` or `esac` inside a `$(`.
  let unread = false;
  // The last line of a here-document that begins at the next line end. One that has no end is no here-document, and
  // after it none is looked for, so that the text is read once.
  let heredoc: string | null = null;
  let heredocs = !powershell;
  const { singles, doubles } = powershell ? POWERSHELL_QUOTES : SH_QUOTES;
  const endWord = (): void => {
    if (word === "") return;
    // The quotes are out of the word already; a backslash that takes the next sign as it is stays in it.
    if (!powershell && inside.includes("$(") && /^(case|esac)$/.test(literal(word).replaceAll("\\", ""))) unread = true;
    words.push(word);
    word = "";
  };
  const endCommand = (): void => {
    endWord();
    // A word that a command inside the line gives alone is passed over, as a variable set before the name is.
    const name = words.findIndex((each) => literal(each) !== "" && !BEFORE_NAME.test(each));
    if (name !== -1) commands.push(words.slice(name));
    words = [];
  };
  const substitute = (opens: string): void => {
    around.push({ words, word });
    words = [];
    word = "";
    inside.push(opens);
  };
  const substituted = (): void => {
    endCommand();
    inside.pop();
    ({ words, word } = around.pop() ?? { words: [], word: "" });
    word += SUBSTITUTED;
  };
  for (let at = 0; at < line.length; at++) {
    const char = line.charAt(at);
    const next = line.charAt(at + 1);
    const top = inside.at(-1);
    if (single) {
      if (singles.includes(char)) single = false;
      else word += char;
    } else if (char === "#" && word === "" && top !== '"') {
      const end = line.indexOf("\n", at);
      at = end === -1 ? line.length : end - 1;
    } else if (powershell && char === "@" && top !== '"' && hereString(line, at, singles + doubles)) {
      // PowerShell's text of more lines than one, which ends at the line that begins with a quote of its kind and `@`.
      const end = line.slice(at).search(new RegExp(`\\n[${singles.includes(next) ? singles : doubles}]@`));
      at = end === -1 ? line.length : at + end + 2;
      word += "@";
    } else if (char === (powershell ? "`" : "\\")) {
      // It takes the next sign as it is, no quote and the start of no command; before a line end, the line goes on.
      const lineEnd = /^\r?\n/.exec(line.slice(at + 1, at + 3));
      if (lineEnd === null) word += powershell || /["'`$\\]/.test(next) ? next : char + next;
      at += lineEnd === null ? 1 : lineEnd[0].length;
    } else if (char === "`") {
      if (top === "`") substituted();
      else substitute("`");
    } else if (char === "$" && next === "(") {
      substitute("$(");
      at++;
    } else if (doubles.includes(char)) {
      if (top === '"') inside.pop();
      else inside.push('"');
    } else if (top === '"') {
      word += char;
    } else if (singles.includes(char)) {
      single = true;
    } else if (char === ")" && top === "$(") {
      substituted();
    } else if (char === "(" || char === ")") {
      endCommand();
      if (char === "(") inside.push("(");
      else if (top === "(") inside.pop();
    } else if (char === "\n") {
      endCommand();
      const end = heredoc === null ? null : heredocEnd(line, at, heredoc);
      if (heredoc !== null && end === null) heredocs = false;
      heredoc = null;
      at = end ?? at;
    } else if (char === ";" || char === "|" || (char === "&" && line.charAt(at - 1) !== ">" && next !== ">")) {
      endCommand();
    } else if (/\s/.test(char)) {
      endWord();
    } else {
      // `<<` and a name begin a here-document: `<<<` gives a text, and is none.
      const begins = heredocs && char === "<" && next === "<" && line.charAt(at - 1) !== "<";
      const named = begins ? /^<<-?\s*(["']?)([\w.-]+)\1/.exec(line.slice(at, at + 200)) : null;
      if (named === null) word += char;
      else {
        heredoc = named[2] ?? null;
        at += named[0].length - 1;
      }
    }
  }
  // A substitution that never closes ends with the line, and so does each command around it.
  while (around.length > 0) substituted();
  endCommand();
  return unread ? null : commands;
}

/** Whether the first word names this program, whatever its folder and its ending on Windows. */
function runs(words: string[], program: string): boolean {
  const name =
    literal(words[0] ?? "")
      .split(/[\\/]/)
      .at(-1) ?? "";
  return name.toLowerCase().replace(/\.(exe|cmd)$/, "") === program;
}

// The person's word is their own message in the session: the hook of that message writes it down, in the plugin's
// folder inside git's own. A line of the shell has three plain ways to write it in their place: to start another
// session, whose first message the same hook takes for the person's; to write or remove the files themselves; and to
// run the hook by hand.

/** What `claude` may be given first to manage itself: anything else starts a session, or reaches one. */
const CLAUDE_MANAGES =
  /^(--version|-v|--help|-h|accept-program|agents|auth|auto-mode|doctor|gateway|import|install|logs|mcp|plugins?|purge|rm|setup-token|stop|kill|update|upgrade)$/;

/** The plugin's folder in git's own, a worktree's too, named as a path or asked of git. */
const PLUGIN_FOLDER = String.raw`(\.git[\\/](worktrees[\\/][^\\/\s"']+[\\/])?|--git-path\s+["']?|--(absolute-)?git-(common-)?dir\)["']?[\\/]+)honsha(?![\w.-])`;

/**
 * What a session reads in the plugin's folder, and the guard lets a line name: the reports of the reviews, of the
 * assessments and of the scans, the log of the checks, and the text of a pull request that the close wrote.
 */
const READ_THERE = String.raw`["')]*[\\/]+(review|assessment|scans|verify\.log|pull-request)\b`;

/** What names, in a line, a file that holds the person's word, or a folder that holds one. */
const WORD_HOLDERS = [
  // The files of the word, by name, and the record of the sessions' transcripts, by which a word is relayed.
  /\b(awaited-commit|answered-commit|failed-rounds-alone|closed-work\.mark|heard-messages|session-transcripts)\b/i,
  // The plugin's folder, but for what a session reads there.
  new RegExp(`${PLUGIN_FOLDER}(?!${READ_THERE})`, "i"),
];

/** What a session reads in the plugin's folder, named in any of the forms of `PLUGIN_FOLDER`. */
const NAMES_READ_THERE = new RegExp(`${PLUGIN_FOLDER}(?=${READ_THERE})`, "i");

/**
 * The quotes of both shells, PowerShell's typographic ones among them, and the backslash, which may stand between two
 * dots and around them: a shell takes a quote out of a word, and bash a backslash that takes the next sign as it is.
 * Where a backslash parts a path, on Windows, two dots that it parts are counted too, and so are two dots that a
 * typographic quote parts in bash, which takes it as it is.
 */
const TAKEN_OUT = `[${POWERSHELL_QUOTES.singles}${POWERSHELL_QUOTES.doubles}\\\\]*`;

/** What bounds a part of a path: a space, a slash or a backslash, a comma, `=`, `:`, or an operator of the shell. */
const PART_EDGE = /[\s/\\,=:;|&()<>]/.source;

/**
 * Two dots that are a whole part of a path, read as the line writes them but for `TAKEN_OUT`: bounded on each side by
 * the line's start or end or by `PART_EDGE`. Two dots that another sign touches, as in the ranges `main..HEAD` and
 * `HEAD^..`, are none.
 */
const CLIMB = new RegExp(`(?<=(?:^|${PART_EDGE})${TAKEN_OUT})\\.${TAKEN_OUT}\\.(?=${TAKEN_OUT}(?:$|${PART_EDGE}))`);

/**
 * The signs of expansion that the guard refuses beside a report's path: `$`, a backtick, a brace and the signs of a
 * glob. They are not every way in which a line makes a path: what a line computes as it runs, as an expression of
 * PowerShell's between `( )`, stays outside them.
 */
const EXPANDS = /[$`{}*?[]/;

/**
 * Whether a sign of `EXPANDS` stands in the line where a shell may read it: anywhere but inside single quotes, which
 * both shells read as they are, PowerShell's typographic ones among them. A quote hides a sign only up to the first
 * line end, or the first `#` outside quotes: past either, a comment or the text of a here-document may hold a quote
 * that opens nothing, and every sign counts.
 */
function expands(line: string, powershell: boolean): boolean {
  const { singles, doubles } = powershell ? POWERSHELL_QUOTES : SH_QUOTES;
  let quote: "" | "single" | "double" = "";
  for (let at = 0; at < line.length; at++) {
    const char = line.charAt(at);
    if (char === "\n" || (char === "#" && quote === "")) return EXPANDS.test(line.slice(at));
    if (quote === "single") {
      if (singles.includes(char)) quote = "";
    } else if (EXPANDS.test(char)) {
      return true;
    } else if (char === "\\" && !powershell) {
      // Bash takes the next sign as it is, so that a quote there opens or closes nothing; a sign of `EXPANDS` counts.
      at++;
      if (EXPANDS.test(line.charAt(at))) return true;
    } else if (doubles.includes(char)) {
      quote = quote === "double" ? "" : "double";
    } else if (singles.includes(char) && quote === "") {
      quote = "single";
    }
  }
  return false;
}

/**
 * Whether the line names what a session reads in the plugin's folder and holds two dots that climb, or a sign by which
 * the shell could make them, in a path anywhere: from there they reach the files of the word, in the same word or in
 * another one after a `cd`, which is why they are not looked for in the path alone.
 */
function climbsOut(line: string, powershell: boolean): boolean {
  return NAMES_READ_THERE.test(line) && (CLIMB.test(line) || expands(line, powershell));
}

/**
 * Whether the command runs by hand the hook of the person's message, or what it calls, as what records a session's
 * transcript, or what writes the close's mark: not the hook's tests.
 */
function runsTheHook(words: string[]): boolean {
  return (
    runs(words, "node") &&
    words.some((word) =>
      /hook-prompt(?!\.test)|(personWrote|recordClose|noteHeard|recordSession)\b/i.test(literal(word)),
    )
  );
}

/**
 * Why a shell's line is refused, in words for the session, or null where it may go on: it would write the person's
 * word in their place, or its commands cannot be told apart. It reads the line as text, so it stops a mistake and is
 * no boundary.
 */
export function wordRefusal(line: string, powershell = false): string | null {
  const commands = commandsOf(line, powershell);
  if (commands === null) return UNREAD_LINE;
  if (WORD_HOLDERS.some((holder) => holder.test(line)) || climbsOut(line, powershell) || commands.some(runsTheHook)) {
    return (
      "The files that hold the person's word, in the plugin's folder inside git's own, are written by the hooks and " +
      "the commands of `honsha` alone: a line that names them, that names what you read there and holds `..` in a " +
      "path or, outside single quotes, `$`, a backtick, a brace, `*`, `?` or `[`, which can climb to them, or that " +
      "runs the hook of the person's message by hand, is not run. A line that reads a report writes its path " +
      "plainly, with no expansion, brace or glob. Where their word is due, stop and wait for it."
    );
  }
  if (commands.some((words) => runs(words, "claude") && !CLAUDE_MANAGES.test(words[1] ?? ""))) {
    return (
      "A session of `claude` that you start here is taken for the person's: its message would count as their word " +
      "on a work that waits for it. Of `claude` the shell runs only what manages it, as `claude plugin list`: hand " +
      "work to an agent, and where the person's word is due stop and wait for it."
    );
  }
  return null;
}

/** git's own options that take their value as the next word. */
const GIT_VALUED = /^(-c|-C|--git-dir|--work-tree|--namespace|--config-env|--super-prefix|--attr-source)$/;

/**
 * What a command of git holds: git's own options with their values, the subcommand as it is written, and its
 * arguments. A word that a command inside the line gives alone is passed over among the options, as before a
 * command's name.
 */
function gitCommand(words: string[]): { options: string[]; subcommand: string; rest: string[] } {
  let index = 1;
  for (let word = literal(words[1] ?? ""); index < words.length; word = literal(words[index] ?? "")) {
    if (word !== "" && !word.startsWith("-")) break;
    index += GIT_VALUED.test(words[index] ?? "") ? 2 : 1;
  }
  return { options: words.slice(1, index), subcommand: literal(words[index] ?? ""), rest: words.slice(index + 1) };
}

/** What a commit, a merge and a push are told where they would skip the plugin's git hooks, with what to do instead. */
const SKIPPED_HOOKS = new Map([
  [
    "push",
    "A push never skips the pre-push guard: push without `--no-verify`, and with no `core.hooksPath` or `GIT_CONFIG_` " +
      "variable in the line; where the guard refuses, do what it says.",
  ],
  [
    "commit",
    "A commit never skips the commit check and the secret check: commit without `--no-verify` or `-n`, and with no " +
      "`core.hooksPath` or `GIT_CONFIG_` variable in the line; where a check refuses, fix what it names and commit again.",
  ],
  [
    "merge",
    "A merge never skips the commit check: merge without `--no-verify`, and with no `core.hooksPath` or `GIT_CONFIG_` " +
      "variable in the line; where the check refuses, fix the message and merge again.",
  ],
]);

/** The option that skips git's hooks, and the abbreviations that git takes for it alone: not `--no-verify-signatures`. */
const NO_VERIFY = /^--no-veri(fy?)?$/;

/** The short options of `git commit` that take a value: the rest of their word, or the next word where none is left. `-u` and `-S` take the rest alone. */
const COMMIT_SHORT_VALUED = /[mFcCtUuS]/;

/** The long options of `git commit` that take the next word as their value, where no `=` gives it. */
const COMMIT_LONG_VALUED = [
  "message",
  "file",
  "author",
  "date",
  "reedit-message",
  "reuse-message",
  "fixup",
  "squash",
  "trailer",
  "template",
  "cleanup",
  "pathspec-from-file",
  "unified",
  "inter-hunk-context",
];

/**
 * Whether the word, as the line gives it, is one of these long options, whole or by the start of its name that git
 * takes for it. No option of `git commit` or `git config` that takes no value is named by the start of one that takes
 * one, and git refuses a start that begins two options, so taking a start for the option misses nothing.
 */
function namesLong(word: string, names: readonly string[]): boolean {
  return /^--[a-z]/.test(word) && names.some((name) => name.startsWith(word.slice(2)));
}

/**
 * Whether the arguments of `git commit`, as the line gives them, skip its hooks: `--no-verify`, or `-n` alone or in a
 * bundle of short options, which is read up to the letter that takes a value. A value, and what comes after `--`, is
 * no option.
 */
function commitSkipsHooks(rest: string[]): boolean {
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = literal(given);
    if (word === "--") return false;
    if (NO_VERIFY.test(word)) return true;
    if (namesLong(given, COMMIT_LONG_VALUED)) at++;
    else if (/^-[^-]/.test(word)) {
      const letters = given.slice(1);
      const valued = letters.search(COMMIT_SHORT_VALUED);
      if (letters.slice(0, valued === -1 ? letters.length : valued).includes("n")) return true;
      if (valued === letters.length - 1 && !/[uS]/.test(letters.charAt(valued))) at++;
    }
  }
  return false;
}

/**
 * Whether a commit, a merge or a push would skip the plugin's git hooks, from its words as the line gives them: by
 * git's option that skips them, or by another folder of hooks, set among git's own options or by a variable of git's
 * configuration anywhere in the line.
 */
function skipsHooks(subcommand: string, options: string[], rest: string[], line: string): boolean {
  if (options.some((word) => /core\.hookspath/i.test(literal(word))) || /\bGIT_CONFIG_/i.test(line)) return true;
  return subcommand === "commit" ? commitSkipsHooks(rest) : rest.some((word) => NO_VERIFY.test(literal(word)));
}

/** The long options of `git config` that take the next word as their value, where no `=` gives it, as `-f` and `-t` do. */
const CONFIG_LONG_VALUED = ["file", "blob", "type", "value", "url", "default", "comment"];

/**
 * Whether the arguments of `git config`, as the line gives them, set `core.hooksPath`, which moves git off the
 * plugin's hooks: a value follows the name, and no option reads or unsets it. The value of an option is no option,
 * and neither name nor value.
 */
function setsHooksPath(rest: string[]): boolean {
  const named: string[] = [];
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = literal(given);
    if (/^--(get|unset)/.test(word)) return false;
    if (/^-[ft]$/.test(given) || namesLong(given, CONFIG_LONG_VALUED)) at++;
    else if (!word.startsWith("-")) named.push(word);
  }
  const name = named.findIndex((word) => /^core\.hookspath$/i.test(word));
  return name !== -1 && name < named.length - 1;
}

/** Why a push is refused, or null, from its arguments as the line gives them: a command inside a word may stand in it. */
function pushRefusal(rest: string[], { branch, defaultBranch }: ShellAttempt): string | null {
  if (rest.some((word) => /^(--force.*|-[a-z]*f[a-z]*|\+.*)$/i.test(literal(word))))
    return "A push never rewrites what the remote holds: a forced push is the person's to make, if they want it.";
  // Where each word that is no option sends a branch: after `:`, or the whole word without one.
  const destinations = rest.filter((word) => !literal(word).startsWith("-")).map((word) => word.replace(/^.*:/, ""));
  const toDefault =
    destinations.some((each) => [defaultBranch, `refs/heads/${defaultBranch}`].includes(literal(each))) ||
    // A destination that a command inside the push gives is not known here: it names no branch.
    (branch === defaultBranch && destinations.filter((each) => !each.includes(SUBSTITUTED)).length <= 1);
  return toDefault ? `Only the person moves ${defaultBranch}: you never push to it.` : null;
}

/** What `gh api` is given to merge: the address of a pull request's merge or of a branch's, or the action's name. */
const API_MERGES =
  /\/pulls\/\d+\/merge\b|\brepos\/[^/\s]+\/[^/\s]+\/merges\b|mergePullRequest|enablePullRequestAutoMerge/i;

/** Why a command of `gh` is refused, or null: it merges, or approves a pull request, by its own command or through `gh api`. */
function ghRefusal(words: string[]): string | null {
  const [, group, action] = words;
  const given = words.slice(2).join(" ");
  if ((group === "pr" && action === "merge") || (group === "api" && API_MERGES.test(given)))
    return "The person merges: you never do. Tell them that the work is ready.";
  const approves =
    group === "pr" && action === "review" && words.some((word) => /^(--approve|-[a-zA-Z]*a[a-zA-Z]*)$/.test(word));
  if (approves || (group === "api" && /\bAPPROVE\b/.test(given)))
    return "The person approves a pull request: you never do. Say what you found, and leave the approval to them.";
  return null;
}

/**
 * Why a shell's line is refused, in words for the session, or null where it may go on: it would do what is the
 * person's alone, to merge, to approve a pull request or to move the default branch on the remote, or it would skip
 * the plugin's git hooks, on a commit, a merge or a push or by setting `core.hooksPath`; or its commands cannot be
 * told apart. It reads the line as text, so it stops a mistake and is no boundary.
 */
export function shellRefusal(attempt: ShellAttempt): string | null {
  const { branch, defaultBranch } = attempt;
  let onDefault = branch === defaultBranch;
  const commands = commandsOf(attempt.line, attempt.powershell);
  if (commands === null) return UNREAD_LINE;
  for (const words of commands) {
    if (runs(words, "gh")) {
      const refusal = ghRefusal(words.map(literal));
      if (refusal !== null) return refusal;
    }
    if (!runs(words, "git")) continue;
    const { options, subcommand, rest } = gitCommand(words);
    const written = new Set(rest.map(literal));
    const skipped = SKIPPED_HOOKS.get(subcommand);
    if (skipped !== undefined && skipsHooks(subcommand, options, rest, attempt.line)) return skipped;
    if (subcommand === "config" && setsHooksPath(rest)) {
      return (
        "`core.hooksPath` is never set from here: git would leave the plugin's hooks, and with them the pre-push " +
        "guard, the commit check and the secret check. Leave it as it is; where the project needs hooks of its own, " +
        "ask the person, and `honsha init --hooks integrate` keeps them beside the plugin's."
      );
    }
    if (subcommand === "push") {
      const refusal = pushRefusal(rest, { ...attempt, branch: onDefault ? defaultBranch : branch });
      if (refusal !== null) return refusal;
    }
    if (subcommand === "merge" && onDefault && !written.has("--abort"))
      return `The person merges into ${defaultBranch}: you never do. \`honsha work new\` follows what they merged on the host by itself.`;
    if (subcommand === "switch" || subcommand === "checkout") onDefault = written.has(defaultBranch);
  }
  return null;
}

export interface AgentStart {
  /** The agent that the session is about to start, as the platform names it: `honsha:reviewer`. */
  agent: string;
  prompt: string;
  /** Whether a file is there. */
  exists(path: string): boolean;
}

/** The plugin's agents, which read a pack: how the one line of their prompt opens, the pack's file, and the command that prints the line. */
const PACK_AGENTS = new Map<string, { opens: string; file: RegExp; command: string }>([
  ["honsha:reviewer", { opens: "Review pack: ", file: /[\\/]pack\.md$/, command: "honsha review" }],
  ["honsha:security-reviewer", { opens: "Review pack: ", file: /[\\/]pack\.md$/, command: "honsha review" }],
  [
    "honsha:security-assessor",
    { opens: "Assessment pack: ", file: /[\\/]security-pack\.md$/, command: "honsha assess" },
  ],
  ["honsha:quality-assessor", { opens: "Assessment pack: ", file: /[\\/]quality-pack\.md$/, command: "honsha assess" }],
]);

/**
 * Why the start of an agent is refused, or null where it may go on. A reviewer and an assessor start from a pack and
 * from nothing that the session adds: what the author says of the change is not theirs to read.
 */
export function agentRefusal({ agent, prompt, exists }: AgentStart): string | null {
  const wanted = PACK_AGENTS.get(agent);
  if (wanted === undefined) return null;
  const line = prompt.trim();
  const path = line.startsWith(wanted.opens) ? line.slice(wanted.opens.length).trim() : "";
  if (!line.includes("\n") && wanted.file.test(path) && exists(path)) return null;
  return (
    `${agent} starts from a pack and from nothing else: what you would add is not its to read. ` +
    `Give it the one line that \`${wanted.command}\` prints, \`${wanted.opens}<path>\`, and nothing more.`
  );
}
