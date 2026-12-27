// What a command says of this machine and of a project, line by line: whoever runs it reads it as text, and another
// program asks for it with `--json`, as one object, whose form is in docs/programs.md. A line opens with a word, eight
// letters at most, that says how the thing stands.

import { kindIn } from "./files.ts";
import { noProfileAt } from "./paths.ts";
import type { Log } from "./project.ts";
import { shownName, slashes } from "./text.ts";

/** A line with what a program is to know of it without reading its text: `about` says what it is of. */
export interface Fact {
  line: string;
  about: string;
  [fact: string]: string | boolean | null;
}

export type Line = string | Fact;

/** A line on a point of the standard, by its name: docs/standard.md says what each is. The project may have given it up. */
export const onPoint = (name: string, title: string, line: string): Fact => ({ line, about: "standard", name, title });

/** The same, of a point that is met where it `lacks` nothing, and that nothing asks for where it does. */
export const point = (name: string, title: string, lacks: string | null): Fact =>
  onPoint(name, title, lacks === null ? `ok       ${title}` : `missing  ${title}: ${lacks}`);

/**
 * The same, of a point that is looked for in these files of a project. The plugin follows no symbolic link: where one of
 * them is a link, and the others lack nothing, whether the point is met is not known.
 */
export function pointIn(root: string, files: string[], name: string, title: string, lacks: string | null): Fact {
  const linked = files.filter((file) => kindIn(root, file) === "link").map(shownName);
  if (lacks !== null || linked.length === 0) return point(name, title, lacks);
  return onPoint(name, title, `unknown  ${title}: the plugin follows no symbolic link, as ${linked.join(", ")}`);
}

export const lineOf = (said: Line): string => (typeof said === "string" ? said : said.line);

/** What a command that looks at the machine and at a project says, in the order in which it does. */
export interface Report {
  /** Opens the part of this machine: what is said next is of it. */
  machine(): void;
  /** Opens the part of the project at this root. */
  project(root: string): void;
  /** Says that no project is at this folder or above it. */
  nowhere(folder: string): void;
  say(line: Line): void;
  /** What only whoever reads the text needs, as how to take what it quotes. */
  note(line: string): void;
}

function asText(log: Log): Report {
  let isFirst = true;
  const open = (heading: string): void => {
    if (!isFirst) log("");
    isFirst = false;
    log(heading);
  };
  return {
    machine: () => open("On this machine:"),
    project: (root) => open(`In this project, ${slashes(root)}:`),
    nowhere: (folder) => open(`No project to look at: ${noProfileAt(slashes(folder))}.`),
    say: (line) => log(lineOf(line)),
    note: log,
  };
}

/** Where the text of a line begins: its word is written in the signs before, and spaces fill them. */
const TEXT_AT = 9;

function inObject(): { report: Report; held: object } {
  type Item = Record<string, string | boolean | null>;
  const held = {
    root: null as string | null,
    looked: null as string | null,
    project: [] as Item[],
    machine: [] as Item[],
  };
  let part = held.machine;
  const report: Report = {
    machine() {
      part = held.machine;
    },
    project(root) {
      held.root = slashes(root);
      part = held.project;
    },
    nowhere(folder) {
      held.looked = slashes(folder);
    },
    say(said) {
      const { line, ...facts } = typeof said === "string" ? { line: said } : said;
      part.push({ word: line.slice(0, TEXT_AT).trimEnd(), text: line.slice(TEXT_AT), ...facts });
    },
    note() {},
  };
  return { report, held };
}

/** Has a command say what it finds: as text, line by line, or as one object, which is whole: an error leaves none. */
export function reported(log: Log, json: boolean, say: (report: Report) => void): void {
  if (!json) return say(asText(log));
  const { report, held } = inObject();
  say(report);
  log(JSON.stringify(held));
}
