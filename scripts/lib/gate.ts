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
      `Follow the skill \`honsha:work\` from its first step; \`honsha work new\`, from ${defaultBranch}, opens the work.`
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
}

/** The commands of a shell's line, each as its words: one for each part between `&&`, `||`, `;`, `|` and line ends. */
function commandsOf(line: string): string[][] {
  return line
    .split(/&&|\|\||[;|\n]/)
    .map((part) => {
      const words = part
        .trim()
        .replace(/^[({]\s*/, "")
        .split(/\s+/)
        .map((word) => word.replace(/^["']|["']$/g, ""));
      // A variable that is set for the command alone comes before its name.
      while (/^\w+=/.test(words[0] ?? "")) words.shift();
      return words;
    })
    .filter((words) => words.length > 0 && words[0] !== "");
}

/** Whether the first word names this program, whatever its folder and its ending on Windows. */
function runs(words: string[], program: string): boolean {
  const name = (words[0] ?? "").split(/[\\/]/).at(-1) ?? "";
  return name.toLowerCase().replace(/\.exe$/, "") === program;
}

/** What comes after git's own options: the subcommand, and its arguments. */
function gitCommand(words: string[]): { subcommand: string; rest: string[] } {
  let index = 1;
  while (index < words.length && words[index]?.startsWith("-"))
    index += words[index] === "-c" || words[index] === "-C" ? 2 : 1;
  return { subcommand: words[index] ?? "", rest: words.slice(index + 1) };
}

function pushRefusal(words: string[], rest: string[], { branch, defaultBranch }: ShellAttempt): string | null {
  if (rest.includes("--no-verify") || words.some((word) => /core\.hookspath/i.test(word)))
    return "A push never skips the pre-push guard.";
  if (rest.some((word) => /^(--force.*|-[a-z]*f[a-z]*|\+.+)$/i.test(word)))
    return "A push never rewrites what the remote holds: a forced push is the person's to make, if they want it.";
  const named = rest.filter((word) => !word.startsWith("-"));
  const toDefault =
    named.some((word) => [defaultBranch, `refs/heads/${defaultBranch}`].includes(word.replace(/^.*:/, ""))) ||
    (branch === defaultBranch && named.length <= 1);
  return toDefault ? `Only the person moves ${defaultBranch}: you never push to it.` : null;
}

/**
 * Why a shell's line is refused, in words for the session, or null where it may go on: it would do what is the
 * person's alone, to merge, to move the default branch on the remote, or to push past the guard. It reads the line as
 * text, so it stops a mistake and is no boundary.
 */
export function shellRefusal(attempt: ShellAttempt): string | null {
  const { branch, defaultBranch } = attempt;
  let onDefault = branch === defaultBranch;
  for (const words of commandsOf(attempt.line)) {
    if (runs(words, "gh") && words[1] === "pr" && words[2] === "merge")
      return "The person merges: you never do. Tell them that the work is ready.";
    if (!runs(words, "git")) continue;
    const { subcommand, rest } = gitCommand(words);
    if (subcommand === "push") {
      const refusal = pushRefusal(words, rest, { ...attempt, branch: onDefault ? defaultBranch : branch });
      if (refusal !== null) return refusal;
    }
    if (subcommand === "merge" && onDefault && !rest.includes("--abort"))
      return `The person merges into ${defaultBranch}: you never do. \`honsha work new\` follows what they merged on the host by itself.`;
    if (subcommand === "switch" || subcommand === "checkout") onDefault = rest.includes(defaultBranch);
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
