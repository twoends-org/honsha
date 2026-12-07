// `honsha levels`: which model and which effort each level of the plugin's agents is on this machine. The plugin
// names neither, and an agent runs as the platform would start it in what its level leaves unsaid. What the commands
// write is kept in the plugin's folder of the person's home, for every project on the machine.

import { join } from "node:path";
import {
  JUDGING,
  type Level,
  LEVELS,
  LEVELS_FILE,
  type Part,
  PARTS,
  readLevels,
  type Setting,
  writeLevels,
} from "../lib/levels.ts";
import { homeFolder } from "../lib/paths.ts";
import type { Log } from "../lib/project.ts";

/** What an agent runs on where its level says nothing of it. */
const UNSAID: Record<Part, string> = { model: "the session's", effort: "the platform's own" };

function levelOf(word: string): Level {
  const level = LEVELS.find((each) => each === word);
  if (level === undefined) throw new Error(`"${word}" is no level: the levels are ${LEVELS.join(", ")}`);
  return level;
}

function partOf(word: string): Part {
  const part = PARTS.find((each) => each === word);
  if (part === undefined) throw new Error(`"${word}" is nothing that a level says: a level says ${PARTS.join(", ")}`);
  return part;
}

function fileOf(home: string): string {
  return join(home, LEVELS_FILE).replaceAll("\\", "/");
}

/** A level in a few words: `model: \`x\`, effort: the platform's own`. */
export function settingLine(setting: Setting): string {
  return PARTS.map((part) => `${part}: ${setting[part] === undefined ? UNSAID[part] : `\`${setting[part]}\``}`).join(
    ", ",
  );
}

export function levels(log: Log, home = homeFolder()): void {
  const given = readLevels(home);
  log(`The levels of the plugin's agents on this machine, by ${fileOf(home)}:`);
  for (const level of LEVELS) log(`${level.padEnd(8)} ${settingLine(given[level] ?? {})}`);
  log("");
  log(`The reviewers and the assessors are \`${JUDGING}\`.`);
}

export function levelsSet(levelWord: string, partWord: string, value: string, log: Log, home = homeFolder()): void {
  const level = levelOf(levelWord);
  const part = partOf(partWord);
  const name = value.trim();
  if (name === "") throw new Error(`levels set takes the ${part}'s name after it`);
  const given = readLevels(home);
  writeLevels(home, { ...given, [level]: { ...given[level], [part]: name } });
  log(`ok       the ${part} of \`${level}\` is \`${name}\` on this machine, by ${fileOf(home)}`);
  log(
    `The platform is given this name as it is: one that it does not take for an agent's ${part} makes the agent's start fail.`,
  );
}

export function levelsUnset(levelWord: string, partWord: string, log: Log, home = homeFolder()): void {
  const level = levelOf(levelWord);
  const part = partOf(partWord);
  const given = readLevels(home);
  const { [part]: gone, ...kept } = given[level] ?? {};
  if (gone !== undefined) writeLevels(home, { ...given, [level]: kept });
  log(`ok       the ${part} of \`${level}\` is ${UNSAID[part]} on this machine`);
}
