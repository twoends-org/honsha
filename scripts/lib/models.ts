// The models of the plugin's agents. The plugin names no model: it gives each of its agents a level, and a file in the
// machine's folder, which the person writes, says which model a level is on that machine. An agent whose level has no
// model there runs on the session's.

const LEVELS = ["light", "standard", "strong"] as const;
type Level = (typeof LEVELS)[number];

/** The file of the machine's folder that gives levels their models. */
export const MODELS_FILE = "models.json";

/** The level of whoever judges the work of another: a judgement is not given to less than the strongest. */
export const JUDGING: Level = "strong";

/** Every agent of the plugin is a reviewer or an assessor. */
const AGENT_LEVEL: Record<string, Level> = {
  "honsha:reviewer": JUDGING,
  "honsha:security-reviewer": JUDGING,
  "honsha:security-assessor": JUDGING,
  "honsha:quality-assessor": JUDGING,
};

export type Models = Partial<Record<Level, string>>;

/** Reads the file's text: one JSON object, whose keys are levels and whose values are the names of models. */
export function parseModels(text: string): Models {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `${MODELS_FILE} is not JSON: ${(error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ")}`,
      {
        cause: error,
      },
    );
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    throw new Error(`${MODELS_FILE} must hold one JSON object, from a level to the name of a model`);
  const models: Models = {};
  for (const [key, value] of Object.entries(parsed)) {
    const level = LEVELS.find((each) => each === key);
    if (level === undefined)
      throw new Error(`${MODELS_FILE}: "${key}" is no level: the levels are ${LEVELS.join(", ")}`);
    if (typeof value !== "string" || value.trim() === "")
      throw new Error(`${MODELS_FILE}: "${key}" must be the name of a model`);
    models[level] = value.trim();
  }
  return models;
}

/** The model that an agent starts on, or null where it is the session's: for another's agent, and for a level with no model. */
export function modelOf(agent: string, models: Models): string | null {
  const level = AGENT_LEVEL[agent];
  return level === undefined ? null : (models[level] ?? null);
}
