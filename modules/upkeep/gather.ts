// What a review of the upkeep takes from a text: the files and the parts of the plugin that it names, and the
// sentences that it says after another text. It judges nothing: whoever reads the list does. Everything here works on
// text alone.

import { fencesIn } from "../../base/markdown.ts";
import { bareText, BULLET, ITEM, oneLine } from "../../base/text.ts";

/** A path from the project's root whose last name ends as a file's does: no pattern, no address, no drive. */
const FILE_PATH = /^(?:[\p{L}\p{N}_.-]+\/)+[\p{L}\p{N}_.-]*\.\p{L}[\p{L}\p{N}]*$/u;

/** A word of a text without the marks of its sentence and of emphasis around it, and without the lines of a file. */
function bareWord(word: string): string {
  let end = word.length;
  while (end > 0 && "*_.:!?".includes(word.charAt(end - 1))) end -= 1;
  // An underscore opens emphasis only where one closes it: `__tests__` is a folder's name.
  const opening = word.slice(end).includes("_") ? "*_" : "*";
  let start = 0;
  while (start < end && opening.includes(word.charAt(start))) start += 1;
  return word.slice(start, end).replace(/:\d+(?:-\d+)?$/, "");
}

/**
 * The files that a text names by their path from the project's root, each once. Only a name under one of these
 * folders, the ones at the root that git tracks, is taken for one: a text names files of other places too, and
 * folders that a command makes.
 */
export function filesNamed(text: string, folders: Set<string>): string[] {
  const names = text
    .split(/[\s`"'()[\],;|]+/)
    .map(bareWord)
    .filter((word) => FILE_PATH.test(word))
    .filter((word) => {
      const parts = word.split("/");
      return folders.has(parts[0] ?? "") && !parts.includes("..");
    });
  return [...new Set(names)];
}

/** The fewest words of a sentence that is looked for: a shorter one comes back without being a rule said twice. */
const FEWEST_WORDS = 6;

/**
 * The lines of a text in Markdown, each trimmed: those outside its blocks of code, those inside one, and those of the
 * frontmatter that opens the file of a skill or an agent, which is its settings and its description.
 */
function linesAround(text: string): { prose: string[]; code: string[]; settings: string[] } {
  const all = text.split(/\r?\n/).map((line) => line.trim());
  const body = all[0] === "---" ? all.indexOf("---", 1) + 1 : 0;
  const lines = { prose: [] as string[], code: [] as string[], settings: all.slice(0, body) };
  const written = all.slice(body);
  const fences = fencesIn(written);
  for (const [at, line] of written.entries()) {
    if (fences[at] === null) lines.prose.push(line);
    else if (fences[at] === "inside") lines.code.push(line);
  }
  return lines;
}

/** The sentences of a text in Markdown: of each paragraph, item, heading and cell, on one line, and of no code block. */
function sentencesOf(text: string): string[] {
  const parts: string[][] = [[]];
  for (const said of linesAround(text).prose) {
    if (said.startsWith("|")) {
      for (const cell of said.split("|")) parts.push([cell]);
      parts.push([]);
    } else {
      if (said === "" || said.startsWith("#") || ITEM.test(said)) parts.push([]);
      parts.at(-1)?.push(said.replace(BULLET, ""));
    }
  }
  return parts
    .flatMap((lines) => oneLine(lines.join("\n")).split(/(?<=[.:;!?]) /))
    .filter((sentence) => bareText(sentence).split(" ").length >= FEWEST_WORDS);
}

/**
 * The sentences that stand more than once in these texts, by their letters and digits alone, each as the first text
 * that holds it writes it, with the texts that hold it. A rule that two texts say in other words is not found.
 */
export function saidTwice(texts: { path: string; text: string }[]): { sentence: string; places: string[] }[] {
  const held = Map.groupBy(
    texts.flatMap(({ path, text }) => sentencesOf(text).map((sentence) => ({ path, sentence }))),
    ({ sentence }) => bareText(sentence),
  );
  return [...held.values()]
    .filter((group) => group.length > 1)
    .map((group) => ({ sentence: group[0]?.sentence ?? "", places: [...new Set(group.map(({ path }) => path))] }));
}

/** What the plugin has: its commands, as `work new`, and its skills and agents, by the name after `honsha:`. */
export interface PluginNames {
  commands: string[];
  parts: string[];
}

/**
 * The commands `honsha <word>` that a text's code names, and the skills and agents `honsha:<name>` that it names
 * anywhere, which the plugin does not have, each once. In prose the plugin's name is followed by any word.
 */
export function notOfPlugin(text: string, { commands, parts }: PluginNames): string[] {
  const { prose, code: blocks, settings } = linesAround(text);
  // A mark of code that nothing closes changes its own paragraph alone, and each setting is one.
  const inline = [...settings.flatMap((line) => [line, ""]), ...prose]
    .join("\n")
    .split(/\n\n+/)
    .flatMap((paragraph) => paragraph.split(/`+/).filter((_, at) => at % 2 === 1));
  // A setting names a command as a permission does, `Bash(honsha work:*)`, with no mark of code around it.
  const allowed = [...settings.join("\n").matchAll(/\b(?:Bash|PowerShell)\(([^)\n]*)\)/g)].map(([, rule = ""]) => rule);
  const code = [...blocks, ...inline, ...allowed.map((rule) => rule.replaceAll(":", " "))].join("\n");
  const firsts = new Set(commands.map((command) => command.split(" ")[0] ?? ""));
  const gone = [...code.matchAll(/(?:^|[;&|($])[ \t]*honsha ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?/gm)]
    .filter(([, first = "", second]) => {
      if (commands.includes(first) || commands.includes(`${first} ${second}`)) return false;
      return second !== undefined || !firsts.has(first);
    })
    .map(([, first = "", second]) => `honsha ${firsts.has(first) ? `${first} ${second}` : first}`);
  const others = [...text.matchAll(/(?<![\w./@:-])\/?honsha:([a-z][a-z-]*)/g)]
    .map(([, name = ""]) => name)
    .filter((name) => !parts.includes(name))
    .map((name) => `honsha:${name}`);
  return [...new Set([...gone, ...others])];
}
