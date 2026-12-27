// What a command says of this machine and of a project: lines of text, or with `--json` one object, whose form is in
// docs/programs.md. A line opens with a word of eight letters at most that says how the thing stands.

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

/** `name` is the point's name in docs/standard.md. */
export const onPoint = (name: string, title: string, line: string): Fact => ({ line, about: "standard", name, title });

export const point = (name: string, title: string, lacks: string | null): Fact =>
  onPoint(name, title, lacks === null ? `ok       ${title}` : `missing  ${title}: ${lacks}`);

/**
 * The plugin follows no symbolic link: where one of these files is a link, and the others lack nothing, whether the
 * point is met is not known.
 */
export function pointIn(root: string, files: string[], name: string, title: string, lacks: string | null): Fact {
  const linked = files.filter((file) => kindIn(root, file) === "link").map(shownName);
  if (lacks !== null || linked.length === 0) return point(name, title, lacks);
  return onPoint(name, title, `unknown  ${title}: the plugin follows no symbolic link, as ${linked.join(", ")}`);
}

export const lineOf = (said: Line): string => (typeof said === "string" ? said : said.line);

export interface Report {
  /** Opens the part of this machine: what is said next is of it. */
  machine(): void;
  project(root: string): void;
  /** Says that no project is at this folder or above it. */
  nowhere(folder: string): void;
  say(line: Line): void;
  /** For whoever reads the text alone: the object leaves it out. */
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

/** Where the text of a line begins, after its word and the spaces that fill it. */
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

/** The object is logged once `say` has ended: an error leaves none. */
export function reported(log: Log, json: boolean, say: (report: Report) => void): void {
  if (!json) return say(asText(log));
  const { report, held } = inObject();
  say(report);
  log(JSON.stringify(held));
}
