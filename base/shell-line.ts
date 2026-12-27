// Reads the commands of a line of a session's shell, for the guards that refuse some of them. A line is read as text,
// so what stands on this stops a mistake and is no boundary.

export interface ShellCommand {
  /** Its words, from its name on. */
  words: string[];
  /** Whether it is certain that no other command starts it: whether the shell comes to run it is not known. */
  certain: boolean;
  /** It then takes words, of the input of `xargs` or of a file, that the line does not show. */
  startedByXargs: boolean;
}

/** What may come before a command's name and is not it: a variable set for it alone, a word or a sign of the shell's. */
const BEFORE_NAME = /^(\w+=[^]*|[{!.]|if|while|until|then|do|else|elif|return)$/i;

/**
 * The programs that start another after options of their own: `letters` and `names` are the options that take a value,
 * `own` is how many words come before the other's name, as how long `timeout` waits.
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

/**
 * A bundle of short options takes the next word only where the first letter that takes a value is its last, since what
 * comes after that letter is the value.
 */
function takesNext(option: string, letters: RegExp, names: readonly string[]): boolean {
  if (option.startsWith("--")) return namesLong(option, names);
  return option.length > 1 && option.search(letters) === option.length - 1;
}

/** `name` is the place of the command's name among the words. Null where they hold none. */
function nameIn(words: string[]): { name: number; startedByXargs: boolean } | null {
  let at = 0;
  let startedByXargs = false;
  while (at < words.length) {
    const word = words[at] ?? "";
    at++;
    // A word that a command inside the line gives alone is passed over, as a variable set before the name is.
    if (withoutSubstituted(word) === "" || BEFORE_NAME.test(word)) continue;
    // `command -v` says where the programs that it names are, and starts none.
    if (runs([word], "command") && /^-[a-z]*v/i.test(withoutSubstituted(words[at] ?? ""))) return null;
    const starter = STARTERS.find(({ program }) => runs([word], program));
    if (starter === undefined) return { name: at - 1, startedByXargs };
    if (starter.program === "xargs") startedByXargs = true;
    for (; withoutSubstituted(words[at] ?? "").startsWith("-"); at++)
      if (takesNext(words[at] ?? "", starter.letters, starter.names)) at++;
    at += starter.own;
  }
  return null;
}

/** The end of the line that is `last` alone, which closes a here-document, or null where no line is. */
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
export const SUBSTITUTED = "\u0000";

/**
 * What a command inside a word gives can be anything: a line is refused, and an option known, by the rest of the word.
 * Whether an option takes the next word is read of the whole word instead, since what the command gives may be the
 * value.
 */
export function withoutSubstituted(word: string): string {
  return word.replaceAll(SUBSTITUTED, "");
}

function commandIn(words: string[]): ShellCommand | null {
  const found = nameIn(words);
  return found === null
    ? null
    : { words: words.slice(found.name), certain: found.name === 0, startedByXargs: found.startedByXargs };
}

const UNREAD_LINE =
  "The guard cannot tell where a `$( )` that holds `case` or `esac` ends, so it cannot read the commands of this " +
  "line, and the line is not run. Write the `case` outside the `$( )`, and pass its result on through a variable.";

/**
 * The words of each command of a line of `sh`, or why they cannot be told apart. A command between `$(` and `)` or
 * backticks is one of its own, and stands as `SUBSTITUTED` in a word of the one around it.
 * In bash a `)` also ends a pattern of a `case`, a grammar that the guard does not copy: with `case` or `esac` as a
 * word in an open `$(`, however it is quoted, the commands cannot be told apart.
 */
function commandsOf(line: string): string[][] | string {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  // A word with nothing between its quotes is a word all the same.
  let quoted = false;
  let redirects = false;
  // What the place is inside of, the innermost last: `"` for double quotes, a bracket, `$(`, or a pair of backticks.
  const inside: string[] = [];
  // Each command that a substitution stands inside, the innermost last, taken up where it closes.
  const around: { words: string[]; word: string; redirects: boolean }[] = [];
  let single = false;
  let unread: string | null = null;
  // The last line of a here-document that begins at the next line end. One that has no end is no here-document, and
  // after it none is looked for, so that the text is read once.
  let heredoc: string | null = null;
  let heredocs = true;
  const endWord = (): void => {
    if (word === "" && !quoted) return;
    quoted = false;
    // The quotes are out of the word already; a backslash that stands between double quotes may still be in it.
    if (inside.includes("$(") && /^(case|esac)$/.test(withoutSubstituted(word).replaceAll("\\", "")))
      unread = UNREAD_LINE;
    if (!redirects) words.push(word);
    redirects = false;
    word = "";
  };
  const endCommand = (): void => {
    endWord();
    commands.push(words);
    words = [];
    redirects = false;
  };
  const substitute = (opens: string): void => {
    around.push({ words, word, redirects });
    redirects = false;
    words = [];
    word = "";
    quoted = false;
    inside.push(opens);
  };
  const substituted = (): void => {
    endCommand();
    inside.pop();
    ({ words, word, redirects } = around.pop() ?? { words: [], word: "", redirects: false });
    word += SUBSTITUTED;
  };
  for (let at = 0; at < line.length; at++) {
    const char = line.charAt(at);
    const next = line.charAt(at + 1);
    const top = inside.at(-1);
    if (single) {
      if (char === "'") single = false;
      else word += char;
    } else if (char === "#" && word === "" && top !== '"') {
      const end = line.indexOf("\n", at);
      at = end === -1 ? line.length : end - 1;
    } else if (char === "\\") {
      // In double quotes a backslash stays before a sign that means nothing there; before a line end, the line goes on.
      const lineEnd = /^\r?\n/.exec(line.slice(at + 1, at + 3));
      if (lineEnd === null) word += top !== '"' || /["`$\\]/.test(next) ? next : char + next;
      at += lineEnd === null ? 1 : lineEnd[0].length;
    } else if (char === "`") {
      if (top === "`") substituted();
      else substitute("`");
    } else if (char === "$" && next === "(") {
      substitute("$(");
      at++;
    } else if (char === '"') {
      quoted = true;
      if (top === '"') inside.pop();
      else inside.push('"');
    } else if (top === '"') {
      word += char;
    } else if (char === "'") {
      quoted = true;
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
    } else if (char === ";" || char === "|" || (char === "&" && next !== ">")) {
      endCommand();
    } else if (/\s/.test(char)) {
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
        // A `*` too, by which PowerShell sends all: Bash takes it for the names of the files, and no session means that.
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
export function runs(words: string[], program: string): boolean {
  const name =
    withoutSubstituted(words[0] ?? "")
      .split(/[\\/]/)
      .at(-1) ?? "";
  return name.toLowerCase().replace(/\.(exe|cmd|ps1)$/, "") === program;
}

/**
 * Git and the starters take the start of a long option's name for the option. Reading it so misses nothing: no option
 * without a value of `git commit`, of `git config` or of a starter is the start of one with a value, and the program
 * refuses a start that fits two.
 */
export function namesLong(word: string, names: readonly string[]): boolean {
  return /^--[a-z]/.test(word) && names.some((name) => name.startsWith(word.slice(2)));
}

/** A text in place of the commands says why they cannot be told apart. */
export function commandsIn(line: string): ShellCommand[] | string {
  const commands = commandsOf(line);
  return typeof commands === "string" ? commands : commands.flatMap((words) => commandIn(words) ?? []);
}
