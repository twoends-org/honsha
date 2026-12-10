// `honsha levels`: which model and which effort each level of the plugin's agents is on this machine. The plugin
// names no model, and its agents' own files ask for an effort: that is what an agent runs on where its level says
// nothing. What the commands write is kept in the plugin's folder of the person's home, for every project on the
// machine.

import { join } from "node:path";
import {
  AGENTS_EFFORT,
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

/**
 * What an agent runs on where its level says nothing of it. The plugin's agents are all of one level, and their own
 * files ask for an effort; the other levels have no agent yet, and one of theirs would start as the platform starts it.
 */
function unsaid(level: Level, part: Part): string {
  if (part === "model") return "the session's";
  return level === JUDGING ? `the agents' own (\`${AGENTS_EFFORT}\`)` : "the platform's own";
}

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
export function settingLine(level: Level, setting: Setting): string {
  return PARTS.map(
    (part) => `${part}: ${setting[part] === undefined ? unsaid(level, part) : `\`${setting[part]}\``}`,
  ).join(", ");
}

export function levels(log: Log, home = homeFolder()): void {
  const given = readLevels(home);
  log(`The levels of the plugin's agents on this machine, by ${fileOf(home)}:`);
  for (const level of LEVELS) log(`${level.padEnd(8)} ${settingLine(level, given[level] ?? {})}`);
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
  log(`ok       the ${part} of \`${level}\` is ${unsaid(level, part)} on this machine`);
}
