// @ts-check
// What the map says once some modules are off: which modules act at a step, whether the step waits for the person, how a
// change ends, and the line for the profile. It touches no page, so that a test holds it (`dev/site.test.ts`); `page.js`
// shows what it gives.

/**
 * @typedef {object} Step
 * @property {string | undefined} yours The module with which the step waits for the person.
 * @property {Record<string, string[]>} acts The modules that act at it, each with those through which it does: one of
 * them has to be on too. None for a module that acts by itself.
 */

/**
 * The modules that act at a step.
 * @param {Step} step
 * @param {Set<string>} off
 */
export const acting = ({ acts }, off) =>
  Object.entries(acts)
    .filter(([name, through]) => !off.has(name) && (through.length === 0 || through.some((each) => !off.has(each))))
    .map(([name]) => name);

/**
 * Whether a step that waits for the person is there no longer. The plan goes with its module; the merge goes only where
 * neither the workflow nor the guards leave it to them.
 * @param {Step} step
 * @param {Set<string>} off
 */
export const goes = ({ yours }, off) =>
  yours !== undefined && off.has(yours) && (yours !== "guards" || off.has("flow"));

/**
 * The module by which a change ends, or `none`.
 * @param {Set<string>} off
 */
export const endsBy = (off) => ["flow", "guards", "review"].find((name) => !off.has(name)) ?? "none";

/**
 * The key of the profile that turns the modules off, in the order of the map.
 * @param {string[]} names
 * @param {Set<string>} off
 */
export const profileKey = (names, off) =>
  `"modulesOff": [${names
    .filter((name) => off.has(name))
    .map((name) => `"${name}"`)
    .join(", ")}]`;
