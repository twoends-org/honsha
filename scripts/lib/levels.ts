// The levels of the plugin's agents. The plugin names no model and no effort: it gives each of its agents a level, and
// a file in the plugin's folder of the person's home, which `honsha levels` writes, says which model and which effort
// a level is on that machine. An agent runs as the platform would start it in what its level leaves unsaid.

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const LEVELS = ["light", "standard", "strong"] as const;
export type Level = (typeof LEVELS)[number];

/** What a level can say of an agent's start, by the names that the platform's tool gives them. */
export const PARTS = ["model", "effort"] as const;
export type Part = (typeof PARTS)[number];

/** The file of the plugin's folder in the person's home that says what the levels are. */
export const LEVELS_FILE = "levels.json";

/** The level of whoever judges the work of another: a judgement is not given to less than the strongest. */
export const JUDGING: Level = "strong";

/** Every agent of the plugin is a reviewer or an assessor. */
const AGENT_LEVEL: Record<string, Level> = {
  "honsha:reviewer": JUDGING,
  "honsha:security-reviewer": JUDGING,
  "honsha:security-assessor": JUDGING,
  "honsha:quality-assessor": JUDGING,
};

export type Setting = Partial<Record<Part, string>>;
export type Levels = Partial<Record<Level, Setting>>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the file's text: one JSON object, from a level to its model, its effort, or both. */
export function parseLevels(text: string): Levels {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `${LEVELS_FILE} is not JSON: ${(error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ")}`,
      {
        cause: error,
      },
    );
  }
  if (!isObject(parsed)) throw new Error(`${LEVELS_FILE} must hold one JSON object, from a level to what it is`);
  const levels: Levels = {};
  for (const [key, value] of Object.entries(parsed)) {
    const level = LEVELS.find((each) => each === key);
    if (level === undefined)
      throw new Error(`${LEVELS_FILE}: "${key}" is no level: the levels are ${LEVELS.join(", ")}`);
    if (!isObject(value)) throw new Error(`${LEVELS_FILE}: "${key}" must hold an object, with ${PARTS.join(", ")}`);
    const setting: Setting = {};
    for (const [name, said] of Object.entries(value)) {
      const part = PARTS.find((each) => each === name);
      if (part === undefined)
        throw new Error(`${LEVELS_FILE}: "${key}" holds "${name}", and a level holds ${PARTS.join(", ")} alone`);
      if (typeof said !== "string" || said.trim() === "")
        throw new Error(`${LEVELS_FILE}: the ${part} of "${key}" must be a name`);
      setting[part] = said.trim();
    }
    if (Object.keys(setting).length > 0) levels[level] = setting;
  }
  return levels;
}

/** What the file of this folder says of the levels, and nothing where the folder holds no such file. */
export function readLevels(folder: string): Levels {
  const file = join(folder, LEVELS_FILE);
  return existsSync(file) ? parseLevels(readFileSync(file, "utf8")) : {};
}

/** Writes the file of this folder, without the levels that say nothing, and removes it where none says anything. */
export function writeLevels(folder: string, levels: Levels): void {
  const file = join(folder, LEVELS_FILE);
  const saying = Object.entries(levels).filter(([, setting]) => Object.keys(setting).length > 0);
  if (saying.length === 0) {
    rmSync(file, { force: true });
    return;
  }
  mkdirSync(folder, { recursive: true });
  writeFileSync(file, `${JSON.stringify(Object.fromEntries(saying), null, 2)}\n`);
}

/** What an agent's level says of its start, which is nothing for another's agent and for a level that says nothing. */
export function settingOf(agent: string, levels: Levels): Setting {
  const level = AGENT_LEVEL[agent];
  return level === undefined ? {} : (levels[level] ?? {});
}
