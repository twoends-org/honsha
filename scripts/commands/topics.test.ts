import assert from "node:assert/strict";
import { test } from "node:test";
import { isolateGit, joinedProject, temporaryFolder } from "../lib/testing.ts";
import { topics } from "./topics.ts";

isolateGit();

function shown(folder: string, card?: string): string {
  const lines: string[] = [];
  topics(folder, card, (line) => lines.push(line));
  return lines.join("\n");
}

test("alone it names the cards of the project, its packs among them, and prints the index", () => {
  const project = joinedProject({ packs: ["typescript", "node"] });
  const text = shown(project);
  assert.match(
    text,
    /^Cards: code, security, typescript, node\. `honsha topics <card>` prints one\.\n\n# When to consider what\n/,
  );
  assert.match(text, /## Law \(the person decides\)/);
});

test("outside a project it names the core's cards", () => {
  assert.match(shown(temporaryFolder()), /^Cards: code, security\. /);
});

test("with a name it prints that card, also a pack that the project does not name", () => {
  const project = joinedProject();
  assert.match(shown(project, "security"), /^# Security\n\nWhen: /);
  assert.match(shown(project, "node"), /^# Node\.js\n/);
  assert.throws(() => shown(project, "python"), /"python" is no card/);
});
