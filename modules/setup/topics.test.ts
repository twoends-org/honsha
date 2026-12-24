import assert from "node:assert/strict";
import { test } from "node:test";
import { isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { projectAt } from "../../base/project.ts";
import { topics, topicsLine } from "./topics.ts";

isolateGit();

function shown(card?: string, folder = temporaryFolder()): string {
  const lines: string[] = [];
  topics(folder, card, (line) => lines.push(line));
  return lines.join("\n");
}

test("alone it names the cards and prints the index", () => {
  const text = shown();
  assert.match(text, /^Cards: code, security\. `honsha topics <card>` prints one\.\n\n# When to consider what\n/);
  assert.match(text, /## Law \(the person decides\)/);
});

test("with a name it prints that card", () => {
  assert.match(shown("security"), /^# Security\n\nWhen: /);
  assert.throws(() => shown("gamma"), /"gamma" is no card: the cards are code, security$/);
});

test("in a project it has the cards of the modules that are on alone", () => {
  const some = joinedProject({ modulesOff: ["security"] });
  assert.match(shown(undefined, some), /^Cards: code\. /);
  assert.throws(() => shown("security", some), /"security" is no card: the cards are code$/);
  assert.deepEqual(topicsLine(projectAt(some)), [
    "`honsha topics` says when to consider what, and prints a card: code.",
  ]);
  // The index of when to consider what is of the module `quality`.
  const noIndex = joinedProject({ modulesOff: ["quality"] });
  assert.deepEqual(topicsLine(projectAt(noIndex)), ["`honsha topics` prints a card: security."]);
  const none = joinedProject({ modulesOff: ["security", "quality"] });
  assert.throws(() => shown(undefined, none), /no module that has a card is on in this project/);
  assert.deepEqual(topicsLine(projectAt(none)), []);
});
