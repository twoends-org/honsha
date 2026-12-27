// The commands of a line of a session's shell, for whoever refuses some of them: the module of the guards reads git's, and
// that of a host those of the host's own program. A line is read as text, so what stands on this stops a mistake and is no
// boundary.

/** A command of a line. */
export interface ShellCommand {
  /** Its words, from its name on. */
  words: string[];
  /** Whether it is certain that no other command starts it: whether the shell comes to run it is not known. */
  certain: boolean;
  /** Whether `xargs` starts it, which gives it words of its input or of a file that the line does not show. */
  fed: boolean;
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

/**
 * Whether an option, as the line gives it, takes the next word as its value: a long one by its name, and a bundle of
 * short ones where the first letter that takes a value is its last, since what comes after that letter is the value.
 */
function takesNext(option: string, letters: RegExp, names: readonly string[]): boolean {
  if (option.startsWith("--")) return namesLong(option, names);
  return option.length > 1 && option.search(letters) === option.length - 1;
}

/**
 * Where the name of a command stands among its words, after what may come before it, and whether `xargs` is one of the
 * programs that start it: null where it has none.
 */
function nameIn(words: string[]): { name: number; fed: boolean } | null {
  let at = 0;
  let fed = false;
  while (at < words.length) {
    const word = words[at] ?? "";
    at++;
    // A word that a command inside the line gives alone is passed over, as a variable set before the name is.
    if (literal(word) === "" || BEFORE_NAME.test(word)) continue;
    // `command -v` says where the programs that it names are, and starts none.
    if (runs([word], "command") && /^-[a-z]*v/i.test(literal(words[at] ?? ""))) return null;
    const starter = STARTERS.find(({ program }) => runs([word], program));
    if (starter === undefined) return { name: at - 1, fed };
    if (starter.program === "xargs") fed = true;
    for (; literal(words[at] ?? "").startsWith("-"); at++)
      if (takesNext(words[at] ?? "", starter.letters, starter.names)) at++;
    at += starter.own;
  }
  return null;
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
export const SUBSTITUTED = "\u0000";

/**
 * A word as it is written, without what a command inside it gives: that can be anything, so a word is read by what
 * is written of it wherever it is read to refuse the line, and an option is known by it. Whether the next word is an
 * option's value is read of the word as the line gives it: one that holds more than the option, a command inside it
 * included, may carry its value, and the next word is read on its own.
 */
export function literal(word: string): string {
  return word.replaceAll(SUBSTITUTED, "");
}

/** The command that these words are, or null where it has no name. */
function commandIn(words: string[]): ShellCommand | null {
  const found = nameIn(words);
  return found === null ? null : { words: words.slice(found.name), certain: found.name === 0, fed: found.fed };
}

/** Why a line is refused whose commands the guard cannot tell apart, with how to write it instead. */
const UNREAD_LINE =
  "The guard cannot tell where a `$( )` that holds `case` or `esac` ends, so it cannot read the commands of this " +
  "line, and the line is not run. Write the `case` outside the `$( )`, and pass its result on through a variable.";

/**
 * The commands of a line of `sh`, each by its words: one for each part between `&&`, `||`, `;`, `|`, `&` and line
 * ends, and one for a command that stands inside another, between brackets or backticks. The command around one
 * between `$(` and `)` or backticks goes on after it, where the inner one stands as `SUBSTITUTED` in a word. What is
 * between quotes is one word and is not read for commands, but for one inside `"` that the shell would run; a comment,
 * and the text of a here-document, are not read at all. Where the output goes and where the input comes from, as `2>&1`
 * and `> log`, is none of the words.
 *
 * A `)` closes the innermost `$(`, as in bash but at the end of a pattern of a `case`. Where `case` and `esac` are
 * words of bash's own is a grammar that the guard does not copy: a word that reads one of them, however it is
 * quoted, while a `$(` is open makes a line whose commands it cannot tell apart, and it gives the reason for the
 * session in their place.
 */
function commandsOf(line: string): string[][] | string {
  const commands: string[][] = [];
  let words: string[] = [];
  let word = "";
  // Whether the word has a quote in it, so that one with nothing between its quotes is a word all the same.
  let quoted = false;
  // Whether the word is where the output goes, or where the input comes from.
  let redirects = false;
  // What the place is inside of, the innermost last: `"` for double quotes, a bracket, `$(`, or a pair of backticks.
  const inside: string[] = [];
  // Each command that a substitution stands inside, the innermost last, taken up where it closes.
  const around: { words: string[]; word: string; redirects: boolean }[] = [];
  let single = false;
  // Why the commands cannot be told apart, once it is so.
  let unread: string | null = null;
  // The last line of a here-document that begins at the next line end. One that has no end is no here-document, and
  // after it none is looked for, so that the text is read once.
  let heredoc: string | null = null;
  let heredocs = true;
  const endWord = (): void => {
    if (word === "" && !quoted) return;
    quoted = false;
    // The quotes are out of the word already; a backslash that stands between double quotes may still be in it.
    if (inside.includes("$(") && /^(case|esac)$/.test(literal(word).replaceAll("\\", ""))) unread = UNREAD_LINE;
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
      // It takes the next sign as it is, no quote and the start of no command; before a line end, the line goes on. Between
      // double quotes it stays before a sign that means nothing there.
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
    literal(words[0] ?? "")
      .split(/[\\/]/)
      .at(-1) ?? "";
  return name.toLowerCase().replace(/\.(exe|cmd|ps1)$/, "") === program;
}

/**
 * Whether the word, as the line gives it, is one of these long options, whole or by the start of its name that git and
 * the starters take for it. No option of `git commit`, of `git config` or of a starter that takes no value is named by
 * the start of one that takes one, and a start that begins two options is refused by the program, so taking a start for
 * the option misses nothing.
 */
export function namesLong(word: string, names: readonly string[]): boolean {
  return /^--[a-z]/.test(word) && names.some((name) => name.startsWith(word.slice(2)));
}

/** The commands of a line that have a name, one after the other, or why they cannot be told apart. */
export function commandsIn(line: string): ShellCommand[] | string {
  const commands = commandsOf(line);
  return typeof commands === "string" ? commands : commands.flatMap((words) => commandIn(words) ?? []);
}
