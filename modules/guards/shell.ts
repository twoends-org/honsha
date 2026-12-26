// Which lines of a session's shell are refused: those that would do what is the person's alone, or skip a git hook. It
// reads a line as text, so it stops a mistake and is no boundary: the host's protection of the default branch is one.

import { git } from "../../base/git.ts";
import { hosts } from "../../base/host.ts";
import { isBranchName } from "../../base/profile.ts";
import { guardedKeys } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";

interface ShellAttempt {
  /** The line that the session is about to give to a shell. */
  line: string;
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
  /** Whether the shell is PowerShell, which reads quotes its own way. */
  powershell?: boolean;
}

/** What may come before a command's name and is not it: a variable set for it alone, a word or a sign of the shell's. */
const BEFORE_NAME = /^(\w+=[^]*|[{!.]|if|while|until|then|do|else|elif|return)$/i;

/**
 * The programs that start another after options of their own: the letters and the long names of those that take a value,
 * and how many words come before the other's name, as how long `timeout` waits.
 */
const STARTERS = [
  {
    program: "sudo",
    letters: /[CDghpRrTtUu]/,
    names: [
      "chdir",
      "chroot",
      "close-from",
      "command-timeout",
      "group",
      "host",
      "other-user",
      "prompt",
      "role",
      "type",
      "user",
    ],
    own: 0,
  },
  { program: "timeout", letters: /[ks]/, names: ["kill-after", "signal"], own: 1 },
  { program: "nice", letters: /n/, names: ["adjustment"], own: 0 },
  { program: "env", letters: /[uCaP]/, names: ["unset", "chdir", "argv0"], own: 0 },
  {
    program: "xargs",
    letters: /[adEIJLnPRSs]/,
    names: ["arg-file", "delimiter", "max-args", "max-chars", "max-procs", "process-slot-var"],
    own: 0,
  },
  { program: "time", letters: /[fo]/, names: ["format", "output"], own: 0 },
  { program: "exec", letters: /a/, names: [], own: 0 },
  { program: "command", letters: /(?!)/, names: [], own: 0 },
  { program: "nohup", letters: /(?!)/, names: [], own: 0 },
];

/** What follows `--%` in PowerShell: up to the line's end, a `|` or `&&`, but between double quotes. */
const VERBATIM = /^(?:["“”„][^"“”„\n]*["“”„]?|(?!&&)[^"“”„|\n])*/;

/**
 * Whether an option, as the line gives it, takes the next word as its value: a long one by its name, and a bundle of
 * short ones where the first letter that takes a value is its last, since what comes after that letter is the value.
 */
function takesNext(option: string, letters: RegExp, names: readonly string[]): boolean {
  if (option.startsWith("--")) return namesLong(option, names);
  return option.length > 1 && option.search(letters) === option.length - 1;
}

/** Where the name of a command stands among its words, after what may come before it: -1 where it has none. */
function nameAt(words: string[]): number {
  let at = 0;
  while (at < words.length) {
    const word = words[at] ?? "";
    at++;
    // A word that a command inside the line gives alone is passed over, as a variable set before the name is.
    if (literal(word) === "" || BEFORE_NAME.test(word)) continue;
    // `command -v` says where the programs that it names are, and starts none.
    if (runs([word], "command") && /^-[a-z]*v/i.test(literal(words[at] ?? ""))) return -1;
    const starter = STARTERS.find(({ program }) => runs([word], program));
    if (starter === undefined) return at - 1;
    for (; literal(words[at] ?? "").startsWith("-"); at++)
      if (takesNext(words[at] ?? "", starter.letters, starter.names)) at++;
    at += starter.own;
  }
  return -1;
}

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

/** One reading of a command: from the word at `at`, without its first `from` signs. Several may share the same words. */
interface Reading {
  words: string[];
  at: number;
  from: number;
  /** Whether it is no more than what may begin there. */
  doubtful: boolean;
}

/**
 * The words of a command from its name on, or null where the reading has no name; and whether it is certain that a
 * command begins there and that no other starts it. Whether the shell comes to run it is not known.
 */
function commandIn({ words, at, from, doubtful }: Reading): { words: string[]; certain: boolean } | null {
  const read = [(words[at] ?? "").slice(from), ...words.slice(at + 1)];
  const name = nameAt(read);
  return name === -1 ? null : { words: read.slice(name), certain: name === 0 && !doubtful };
}

/** Why a line is refused whose commands the guard cannot tell apart, with how to write it instead. */
const UNREAD_LINE =
  "The guard cannot tell where a `$( )` that holds `case` or `esac` ends, so it cannot read the commands of this " +
  "line, and the line is not run. Write the `case` outside the `$( )`, and pass its result on through a variable.";

/** From how many places at most one command is read, so that a line made of them does not keep the guard busy. */
const MOST_STARTS = 500;

/** Why a line is refused where a command of PowerShell may begin in more places than those. */
const TOO_MANY_STARTS =
  "One command of this line holds more brackets and `=` than the guard reads, so the line is not run. Divide it into " +
  "several, or put what it holds in a file.";

/**
 * The commands of a shell's line, each by its words: one for each part between `&&`, `||`, `;`, `|`, `&` and line
 * ends, and one for a command that stands inside another, between brackets or backticks. The command around one
 * between `$(` and `)` or backticks goes on after it, where the inner one stands as `SUBSTITUTED` in a word. What is
 * between quotes is one word and is not read for commands, but for one inside `"` that the shell would run; a comment,
 * and the text of a here-document, are not read at all. It follows the quotes as `sh` reads them, or as PowerShell
 * does, where the backtick runs nothing and is what takes the next sign as it is, and where a typographic quote is a
 * quote too (`POWERSHELL_QUOTES`).
 *
 * A `)` closes the innermost `$(`, as in bash but at the end of a pattern of a `case`. Where `case` and `esac` are
 * words of bash's own is a grammar that the guard does not copy: in bash, a word that reads one of them, however it is
 * quoted, while a `$(` is open makes a line whose commands it cannot tell apart, and it gives the reason for the
 * session in their place. PowerShell has no such word.
 *
 * In PowerShell, what is between brackets of any kind is a command inside another, a block and a table too. After one of
 * them, and after an `=`, a new command may begin, as in `if ($a) { … } gh …` and `$out = gh …`, or the one around may
 * go on, as in `git push (…) --force` and `--author=name`. Which of the two is a grammar that the guard does not copy
 * either: it reads both. What is between `<#` and `#>` is a comment, and what follows `--%` is words as they are written
 * (`VERBATIM`). A `#` that is stuck to a sign, as in `$out =# …` and `--body=#3`, may begin a comment or be text: it is
 * what `stuck` says, and the line is read once with each. After a letter or a digit, in a word that begins with a letter,
 * it is text. Where the output goes and where the input comes from, as `2>&1` and `> log`, is none of the words.
 */
function commandsOf(line: string, powershell = false, stuck = false): Reading[] | string {
  const commands: Reading[] = [];
  let words: string[] = [];
  let word = "";
  // Whether the word has a quote in it, so that one with nothing between its quotes is a word all the same.
  let quoted = false;
  // Whether the word is where the output goes, or where the input comes from.
  let redirects = false;
  // What the place is inside of, the innermost last: `"` for double quotes of any sign, a bracket, `$(`, a pair of
  // backticks, or PowerShell's block or table, `{`.
  const inside: string[] = [];
  // Where else than at its first word the command may be read from, in PowerShell.
  let starts: { at: number; from: number }[] = [];
  // Each command that a substitution stands inside, the innermost last, taken up where it closes.
  const around: { words: string[]; word: string; redirects: boolean; starts: { at: number; from: number }[] }[] = [];
  let single = false;
  // Why the commands cannot be told apart, once it is so.
  let unread: string | null = null;
  // The last line of a here-document that begins at the next line end. One that has no end is no here-document, and
  // after it none is looked for, so that the text is read once.
  let heredoc: string | null = null;
  let heredocs = !powershell;
  const { singles, doubles } = powershell ? POWERSHELL_QUOTES : SH_QUOTES;
  const endWord = (): void => {
    if (word === "" && !quoted) return;
    quoted = false;
    // The quotes are out of the word already; a backslash that takes the next sign as it is stays in it.
    if (!powershell && inside.includes("$(") && /^(case|esac)$/.test(literal(word).replaceAll("\\", "")))
      unread = UNREAD_LINE;
    if (!redirects) words.push(word);
    redirects = false;
    word = "";
  };
  const endCommand = (): void => {
    endWord();
    commands.push({ words, at: 0, from: 0, doubtful: false });
    for (const start of starts) commands.push({ words, ...start, doubtful: true });
    if (starts.length > MOST_STARTS) unread = TOO_MANY_STARTS;
    words = [];
    starts = [];
    redirects = false;
  };
  const mayBegin = (): void => {
    starts.push({ at: words.length, from: word.length });
  };
  const substitute = (opens: string): void => {
    around.push({ words, word, redirects, starts });
    redirects = false;
    words = [];
    starts = [];
    word = "";
    quoted = false;
    inside.push(opens);
  };
  const substituted = (): void => {
    endCommand();
    inside.pop();
    ({ words, word, redirects, starts } = around.pop() ?? { words: [], word: "", redirects: false, starts: [] });
    word += SUBSTITUTED;
  };
  for (let at = 0; at < line.length; at++) {
    const char = line.charAt(at);
    const next = line.charAt(at + 1);
    const top = inside.at(-1);
    if (single) {
      if (singles.includes(char)) single = false;
      else word += char;
    } else if (
      char === "#" &&
      (word === "" || (stuck && !(/^[a-z_]/i.test(word) && /\w/.test(line.charAt(at - 1))))) &&
      top !== '"'
    ) {
      const end = line.indexOf("\n", at);
      at = end === -1 ? line.length : end - 1;
    } else if (powershell && char === "<" && next === "#" && top !== '"') {
      endWord();
      const end = line.indexOf("#>", at + 2);
      at = end === -1 ? line.length : end + 1;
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
      quoted = true;
      if (top === '"') inside.pop();
      else inside.push('"');
    } else if (top === '"') {
      word += char;
    } else if (singles.includes(char)) {
      quoted = true;
      single = true;
    } else if (powershell && (char === "{" || char === "(")) {
      // A bracket ends the word on both its sides, but not braces, which may be of a variable's name.
      if (char === "(") endWord();
      substitute(char);
    } else if (powershell && ((char === "}" && top === "{") || (char === ")" && top === "("))) {
      substituted();
      if (char === ")") endWord();
      mayBegin();
    } else if (powershell && char === "=") {
      word += char;
      mayBegin();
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
    } else if (char === ";" || char === "|" || (char === "&" && next !== ">")) {
      endCommand();
    } else if (/\s/.test(char)) {
      if (powershell && word === "--%" && !quoted) {
        const rest = VERBATIM.exec(line.slice(at))?.[0] ?? "";
        words.push(
          ...(rest.match(/(?:["“”„][^"“”„]*["“”„]?|[^\s"“”„])+/g) ?? []).map((each) => each.replace(/["“”„]/g, "")),
        );
        at += rest.length - 1;
        word = "";
      }
      endWord();
    } else {
      // `<<` and a name begin a here-document: `<<<` gives a text, and is none.
      const begins = heredocs && char === "<" && next === "<" && line.charAt(at - 1) !== "<";
      const named = begins ? /^<<-?\s*(["']?)([\w.-]+)\1/.exec(line.slice(at, at + 200)) : null;
      const redirection = /^(<{1,3}|>{1,2})[&>]?/.exec(line.slice(at, at + 4))?.[0];
      if (named !== null) {
        heredoc = named[2] ?? null;
        at += named[0].length - 1;
      } else if (redirection === undefined) {
        word += char;
      } else {
        // What stands before it is a word of its own, but for the number or the sign of what it sends.
        if (line.charAt(at - 1) === "&") word = word.slice(0, -1);
        if (/^(\d+|\*)$/.test(word)) word = "";
        endWord();
        redirects = true;
        at += redirection.length - 1;
      }
    }
  }
  // A substitution that never closes ends with the line, and so does each command around it.
  while (around.length > 0) substituted();
  endCommand();
  return unread ?? commands;
}

/** Whether the first word names this program, whatever its folder and its ending on Windows. */
function runs(words: string[], program: string): boolean {
  const name =
    literal(words[0] ?? "")
      .split(/[\\/]/)
      .at(-1) ?? "";
  return name.toLowerCase().replace(/\.(exe|cmd|ps1)$/, "") === program;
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
 * Whether the word, as the line gives it, is one of these long options, whole or by the start of its name that git and
 * the starters take for it. No option of `git commit`, of `git config` or of a starter that takes no value is named by
 * the start of one that takes one, and a start that begins two options is refused by the program, so taking a start for
 * the option misses nothing.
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
  const destinations = rest
    .filter((word) => word !== "" && !literal(word).startsWith("-"))
    .map((word) => word.replace(/^.*:/, ""));
  // `HEAD` and `@`, with no `:`, send the branch that the folder is on to its own name.
  const named = new Set([
    defaultBranch,
    `refs/heads/${defaultBranch}`,
    ...(branch === defaultBranch ? ["HEAD", "@"] : []),
  ]);
  // What a command inside the push gives is not known here: on the default branch it may be that one.
  const unsaid = destinations.length <= 1 || destinations.some((each) => each.includes(SUBSTITUTED));
  const toDefault = destinations.some((each) => named.has(literal(each))) || (branch === defaultBranch && unsaid);
  return toDefault ? `Only the person moves ${defaultBranch}: you never push to it.` : null;
}

/** A word as a host's `refuses` takes it: an option that a command inside the line goes on may have its value from it. */
const forHost = (word: string): string =>
  /^-[^=]*$/.test(word) && word.includes(SUBSTITUTED) ? `${literal(word)}=` : literal(word);

/**
 * Why a command of a host's own program is refused, or null. Every host that the plugin knows is asked, whichever the
 * profile names: a name written wrong there lifts no guard.
 */
function hostRefusal(words: string[]): string | null {
  for (const host of hosts()) {
    const { program } = host;
    if (program === undefined || !runs(words, program)) continue;
    const does = host.refuses?.(words.map(forHost)) ?? null;
    if (does === "merges") return "The person merges: you never do. Tell them that the change is ready.";
    if (does === "approves")
      return "The person approves a pull request: you never do. Say what you found, and leave the approval to them.";
    if (does === "settings")
      return (
        "The person changes the settings of the repository on the host, with the rules that protect its branches, its " +
        "secrets and its collaborators: you never do. Tell them what to change and why. Where it is a setting that the " +
        "plugin asks for, `honsha host` gives them its line."
      );
    if (does === "account")
      return (
        "The person chooses the account that you work as on the host, and the rights of its sign-in: you never change " +
        "them, and never have a token printed, or what may print one. Tell them which command needs their account or the " +
        "right, and why, and give them its line."
      );
    if (does === "unlisted")
      return (
        `This command of \`${program}\`, as the line gives it, is not on the list of what a session runs: ${host.runs?.()}. ` +
        "Whatever else is the person's, and you take no other way to it. Where the change is ready to be merged or approved, " +
        "say so; for a setting that the plugin asks for, `honsha host` gives them its line; for the rest that the work " +
        "needs, tell them why, and give them the line."
      );
  }
  return null;
}

/** What the words give to the plugin's own command: by a launcher of `bin/`, or by the script that each one starts. */
function ownArguments(words: string[]): string[] {
  if (runs(words, "honsha")) return words.slice(1).map(literal);
  const script = words.findIndex((word) => /(^|[\\/])start\.mjs$/i.test(literal(word)));
  return runs(words, "node") && script !== -1 && literal(words[script + 1] ?? "") === "cli"
    ? words.slice(script + 2).map(literal)
    : [];
}

/** Why a command of the plugin's is refused, or null: every module is asked, whichever is on. */
function ownRefusal(words: string[]): string | null {
  const given = ownArguments(words).filter((word) => word !== "");
  for (const { commands = [] } of allModules())
    for (const { name, persons } of commands)
      if (persons === true && given.slice(0, name.split(" ").length).join(" ") === name)
        return `\`honsha ${name}\` is the person's alone to run: you never do. Give them its line, and wait.`;
  return null;
}

/**
 * Why a shell's line is refused, in words for the session, or null where it may go on: it would run a command of the
 * host's program that is not on the host's list of what a session runs, move the default branch on the remote or run a
 * command of the plugin that is the person's, or it would skip the plugin's git hooks, on a commit, a merge or a push or
 * by setting `core.hooksPath`; or its commands cannot be told apart. It reads the line as text, so it stops a mistake
 * and is no boundary.
 */
export function shellRefusal(attempt: ShellAttempt): string | null {
  const { line, powershell } = attempt;
  const refusal = refusalOf(commandsOf(line, powershell), attempt);
  if (refusal !== null || powershell !== true || !/\S#/.test(line)) return refusal;
  return refusalOf(commandsOf(line, powershell, true), attempt);
}

/**
 * Whether a `git switch` or a `git checkout` names a branch to leave this one for, in this folder. A `checkout` of a path,
 * or of more words than one with no new branch, restores files. One word may be a file's name too, and is taken for a
 * branch.
 */
function leavesBranch(subcommand: string, options: string[], rest: string[]): boolean {
  if (options.some((option) => option.includes(SUBSTITUTED) || /^(-C|--git-dir|--work-tree)/.test(option)))
    return false;
  const named = rest.filter((word) => word === "-" || !literal(word).startsWith("-"));
  if (subcommand === "switch" || rest.some((word) => /^(-[bB]|--orphan)/.test(word))) return named.length > 0;
  return named.length === 1 && !rest.includes("--") && !/^\.{0,2}\/|^\.|\/$/.test(named[0] ?? "");
}

/** Why one of the commands of a line is refused, or null where all of them may go on, one after the other. */
function refusalOf(commands: Reading[] | string, attempt: ShellAttempt): string | null {
  if (typeof commands === "string") return commands;
  const { branch, defaultBranch } = attempt;
  // Whether a command may be on the default branch: it is taken to be until it is certain that the line has left it.
  let onDefault = branch === defaultBranch;
  for (const reading of commands) {
    const command = commandIn(reading);
    if (command === null) continue;
    const { words, certain } = command;
    const onHost = hostRefusal(words);
    if (onHost !== null) return onHost;
    const own = ownRefusal(words);
    if (own !== null) return own;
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
      return `The person merges into ${defaultBranch}: you never do.`;
    if (subcommand === "switch" || subcommand === "checkout")
      onDefault = written.has(defaultBranch) || (onDefault && !(certain && leavesBranch(subcommand, options, rest)));
  }
  return null;
}

/** Why a line that a session runs in a folder of the project is refused there, or null where it may go on. */
export function lineRefused(root: string, line: string, folder: string, powershell: boolean): string | null {
  // The guard stands on the profile's default branch and on the one that each remote names as its own, where git
  // knows it: a profile that names another branch does not move the guard off the one that the person merges into.
  const ofRemotes = git(root, "for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD") ?? "";
  const guarded = new Set([guardedKeys(root).defaultBranch, ...ofRemotes.split(/\r?\n/).filter(isBranchName)]);
  // The line runs in the session's folder, on the branch of the worktree there, which may be another than the root's.
  // Git starts in the root, which is there, and is sent to the folder: one that is gone gives no branch, not an error.
  const branch = git(root, "-C", folder, "branch", "--show-current") ?? "";
  for (const defaultBranch of guarded) {
    const refused = shellRefusal({ line, branch, defaultBranch, powershell });
    if (refused !== null) return refused;
  }
  return null;
}
