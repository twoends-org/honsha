import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";
import { defaultProfile } from "./profile.ts";
import { allModules } from "./registry.ts";
import { test } from "node:test";

/** The file of each agent that a module names, and of each that its folder holds. */
const declared = allModules().flatMap(({ name, agents }) =>
  (agents ?? []).map((agent) => join(PLUGIN_ROOT, "modules", name, "agents", `${agent}.md`)),
);
const held = allModules().flatMap(({ name }) => {
  const folder = join(PLUGIN_ROOT, "modules", name, "agents");
  return existsSync(folder) ? readdirSync(folder).map((file) => join(folder, file)) : [];
});

test("a module names each agent that its folder holds, and no other", () => {
  assert.deepEqual(declared.toSorted(), held.toSorted());
});

test("the file of each agent asks for the effort that `review` has by default, and for no model", () => {
  // An agent that the hook could not give its effort, as with a profile that cannot be read, starts at its file's.
  const { review } = defaultProfile().activities;
  for (const file of held) {
    const header = readFileSync(file, "utf8").split("\n---")[0] ?? "";
    assert.match(header, new RegExp(`^effort: ${review.effort}$`, "m"), file);
    assert.doesNotMatch(header, /^model:/m, file);
  }
});

test("each agent that reviews or assesses is one of its own module's", () => {
  for (const { agents = [], reviewers = [], assessors = [] } of allModules())
    for (const { agent } of [...reviewers, ...assessors]) assert.ok(agents.includes(agent), agent);
});
