// `honsha models`: which model each level of the plugin's agents is on this machine. The plugin names no model, and
// a level with none runs on the session's. What the commands write is kept in the plugin's folder of the person's
// home, for every project on the machine.

import { join } from "node:path";
import { JUDGING, type Level, LEVELS, MODELS_FILE, readModels, writeModels } from "../lib/models.ts";
import { homeFolder } from "../lib/paths.ts";
import type { Log } from "../lib/project.ts";

const SESSION = "the session's model";

function levelOf(word: string): Level {
  const level = LEVELS.find((each) => each === word);
  if (level === undefined) throw new Error(`"${word}" is no level: the levels are ${LEVELS.join(", ")}`);
  return level;
}

function fileOf(home: string): string {
  return join(home, MODELS_FILE).replaceAll("\\", "/");
}

export function models(log: Log, home = homeFolder()): void {
  const given = readModels(home);
  log(`The models of the plugin's agents on this machine, by ${fileOf(home)}:`);
  for (const level of LEVELS) log(`${level.padEnd(8)} ${given[level] === undefined ? SESSION : `\`${given[level]}\``}`);
  log("");
  log(`The reviewers and the assessors are \`${JUDGING}\`.`);
}

export function modelsSet(word: string, model: string, log: Log, home = homeFolder()): void {
  const level = levelOf(word);
  const name = model.trim();
  if (name === "") throw new Error("models set takes the name of a model after the level");
  writeModels(home, { ...readModels(home), [level]: name });
  log(`ok       \`${level}\` is \`${name}\` on this machine, by ${fileOf(home)}`);
  log(
    "The platform is given this name as it is: one that it does not take for an agent's model makes the agent's start fail.",
  );
}

export function modelsUnset(word: string, log: Log, home = homeFolder()): void {
  const level = levelOf(word);
  const { [level]: gone, ...kept } = readModels(home);
  if (gone !== undefined) writeModels(home, kept);
  log(`ok       \`${level}\` is ${SESSION} on this machine`);
}
