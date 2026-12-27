// The standard: what a project that has joined is best like, point by point, as docs/standard.md says it. Nothing asks for
// a point: `honsha doctor` names the ones that the project lacks, with the way to each, and one that the person gave up
// with its reason (`pointsOff`) is proposed no more. Each module says the points that it is competent for; here are the
// ones on the documents and on the instructions.

import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { kindIn } from "../../base/files.ts";
import { mustGitNames } from "../../base/git.ts";
import type { Project } from "../../base/project.ts";
import { type Line, lineOf, point, pointIn } from "../../base/report.ts";
import { shownName, slashes } from "../../base/text.ts";
import { worktrees } from "../../base/worktrees.ts";
import { DOCUMENTS, isTemplate, PROJECT_DOCS } from "./init.ts";
import { givenUp, unmergedLines } from "./settings.ts";

/** The most lines of the instructions that every session reads: Claude Code advises to stay under them. */
const MOST_LINES = 200;

/** The folders of `docs/` that the plugin's modules write in. */
const PLUGIN_FOLDERS = new Set(["lessons", "project", "quality", "security", "work"]);

const readme = (root: string): string | null =>
  kindIn(root, "README.md") === null
    ? "there is none. It says to whoever arrives what the project is for, how it is started and how it is changed"
    : null;

function instructions(root: string): string | null {
  const kind = kindIn(root, "CLAUDE.md");
  if (kind === null)
    return "there is none. It holds, in a few lines, what every session has to know here and the code does not say";
  if (kind !== "file") return null;
  const lines = readFileSync(join(root, "CLAUDE.md"), "utf8").trimEnd().split("\n").length;
  return lines <= MOST_LINES
    ? null
    : `it is ${lines} lines long, and every session reads them all: ${MOST_LINES} at most. What holds for some files alone goes in \`.claude/rules/\`, under their paths`;
}

function documents(root: string): string | null {
  const missing = DOCUMENTS.filter((name) => kindIn(root, `${PROJECT_DOCS}/${name}`) === null);
  const unwritten = DOCUMENTS.filter((name) => isTemplate(root, `${PROJECT_DOCS}/${name}`));
  const said = [
    ...(missing.length === 0
      ? []
      : [
          `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} not there, and \`honsha init\` places each as a template to fill in`,
        ]),
    ...(unwritten.length === 0 ? [] : [`${unwritten.join(", ")} still hold the note of the template`]),
  ];
  return said.length === 0 ? null : said.join("; ");
}

function folders(root: string): string | null {
  const own = new Set<string>();
  for (const file of mustGitNames(root, "ls-files", "--", "docs")) {
    const [, folder, ...rest] = file.split("/");
    if (folder !== undefined && rest.length > 0 && file.endsWith(".md") && !PLUGIN_FOLDERS.has(folder)) own.add(folder);
  }
  if (own.size === 0) return null;
  const named = [...own].slice(0, 5).map(shownName).join(", ");
  return `${named}${own.size > 5 ? ` and ${own.size - 5} more` : ""} ${own.size === 1 ? "holds" : "hold"} documents. What a session has to know is in \`${PROJECT_DOCS}/\`, and any other document is a file straight in \`docs/\`; of a research stays the decision with its reason, and git keeps the text`;
}

/**
 * The folder where Claude Code keeps what the sessions noted of a repository, by its name for the repository's main folder: the
 * worktrees share it.
 */
function notesFolder(root: string): string {
  const main = worktrees(root)?.find((each) => each.main)?.folder ?? root;
  const settings = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
  return join(settings, "projects", main.replaceAll(/[^A-Za-z0-9]/g, "-"), "memory");
}

function knowledge(root: string): string | null {
  const folder = notesFolder(root);
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    // No session noted a thing here, or the folder is not to be read: nothing is known to be kept there.
    return null;
  }
  const count = names.filter((name) => name.endsWith(".md") && name !== "MEMORY.md").length;
  if (count === 0) return null;
  return `Claude Code keeps ${count} ${count === 1 ? "note" : "notes"} on this machine alone, in ${slashes(folder)}. What holds of the project goes in \`${PROJECT_DOCS}/\` or in a lesson, and the rest is deleted, both on the person's yes`;
}

export const standardLines = ({ root }: Project): Line[] => [
  pointIn(root, ["README.md"], "readme", "README.md", readme(root)),
  pointIn(root, ["CLAUDE.md"], "instructions", "CLAUDE.md, short", instructions(root)),
  pointIn(
    root,
    DOCUMENTS.map((name) => `${PROJECT_DOCS}/${name}`),
    "documents",
    `the four documents of \`${PROJECT_DOCS}/\``,
    documents(root),
  ),
  point("folders", "the documents, in no folder of their own", folders(root)),
  point("knowledge", "what the sessions learnt, in the repository", knowledge(root)),
];

/** Said under the lines, where a point is lacking. */
export const NOTHING_ASKED =
  "ok       nothing asks for a point of the standard, which are the lines on what the project is best like: one that does not serve it the person gives up, with the reason, under `pointsOff` in honsha.json";

/** Has the lines say which points the person gave up, and why, in place of how they stand. */
export function withoutGivenUp(lines: Line[], project: Project): Line[] {
  const given = givenUp(project);
  const { off } = given;
  const looked = new Set<string>();
  const said = lines.map((line): Line => {
    if (typeof line === "string" || line.about !== "standard") return line;
    const name = String(line.name);
    looked.add(name);
    const why = Object.hasOwn(off, name) ? off[name] : undefined;
    if (why === undefined || lineOf(line).startsWith("ok ")) return line;
    return { ...line, line: `off      ${String(line.title)}: the person gave it up (\`${name}\`): ${why}` };
  });
  const others = Object.keys(off).filter((name) => !looked.has(name));
  return [
    ...said,
    ...unmergedLines(given),
    ...others.map(
      (name) =>
        `unknown  \`${name}\`, under \`pointsOff\` in honsha.json: no point that is looked at here has that name. Correct it where it is mistyped; the name of a point of a module that is off, or of another host, may stay`,
    ),
  ];
}
