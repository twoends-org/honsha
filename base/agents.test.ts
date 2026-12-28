import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";
import { startLines } from "./agents.ts";
import { defaultProfile, parseProfile } from "./profile.ts";
import { allModules } from "./registry.ts";
import { test } from "node:test";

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
  // An agent that the hook gives no effort, as outside a project, starts at its file's.
  const { review } = defaultProfile().activities;
  for (const file of held) {
    const header = readFileSync(file, "utf8").split("\n---")[0] ?? "";
    assert.match(header, new RegExp(`^effort: ${review.effort}$`, "m"), file);
    assert.doesNotMatch(header, /^model:/m, file);
  }
});

test("the lines that start the agents ask for what the hook would give them: the effort of `review`, and its model where it has one", () => {
  const onModel = parseProfile('{"activities": {"review": {"model": "modelx"}}}');
  assert.equal(
    startLines(onModel, [{ agent: "reviewer", pack: "/one/pack.md" }])[0],
    "Start this agent at the effort `xhigh` on the model `modelx`, with this prompt and nothing more:",
  );
  const profile = parseProfile('{"activities": {"code": {"effort": "low"}, "review": {"effort": "max"}}}');
  const agents = [
    { agent: "reviewer", pack: "/one/pack.md" },
    { agent: "security-reviewer", pack: "/one/pack.md" },
  ];
  assert.deepEqual(startLines(profile, agents.slice(0, 1)), [
    "Start this agent at the effort `max`, with this prompt and nothing more:",
    "  honsha:reviewer   Pack: /one/pack.md",
  ]);
  assert.deepEqual(startLines(profile, agents), [
    "Start these agents together at the effort `max`, each with this prompt and nothing more:",
    "  honsha:reviewer   Pack: /one/pack.md",
    "  honsha:security-reviewer   Pack: /one/pack.md",
  ]);
});

test("each agent that reviews or assesses is one of its own module's", () => {
  for (const { agents = [], reviewers = [], assessors = [] } of allModules())
    for (const { agent } of [...reviewers, ...assessors]) assert.ok(agents.includes(agent), agent);
});
