import assert from "node:assert/strict";
import { test } from "node:test";
import { isolateGit, joinedProject, placeHub, removeHub, temporaryFolder } from "../lib/testing.ts";
import { topics } from "./topics.ts";

isolateGit();

function shown(folder: string, card?: string): string {
  const lines: string[] = [];
  topics(folder, card, (line) => lines.push(line));
  return lines.join("\n");
}

test("alone it names the cards of the project, its packs among them, and prints the index", () => {
  placeHub();
  const project = joinedProject({ packs: ["beta", "alpha"] });
  const text = shown(project);
  assert.match(
    text,
    /^Cards: code, security, beta, alpha\. `honsha topics <card>` prints one\.\n\n# When to consider what\n/,
  );
  assert.match(text, /## Law \(the person decides\)/);
  assert.doesNotMatch(text, /not found/);
});

test("a pack that the profile names and the machine lacks is said, and is none of the cards", () => {
  placeHub();
  const project = joinedProject({ packs: ["alpha", "python"] });
  assert.match(
    shown(project),
    /^Cards: code, security, alpha\. `honsha topics <card>` prints one\.\nThe pack `python`, which the profile names, is not found on this machine: its card is not read here\. `honsha doctor` says which hub the machine has\.\n\n# When to consider what\n/,
  );
  assert.throws(
    () => shown(project, "python"),
    /"python" is no card on this machine: the cards are code, security, alpha, beta$/,
  );

  // A machine that names no hub has the core's cards alone, and says so of every pack.
  removeHub();
  const text = shown(project);
  assert.match(text, /^Cards: code, security\. /);
  assert.match(text, /^The pack `alpha`, which the profile names, is not found on this machine/m);
  assert.match(text, /^The pack `python`, which the profile names, is not found on this machine/m);
});

test("outside a project it names the core's cards", () => {
  placeHub();
  assert.match(shown(temporaryFolder()), /^Cards: code, security\. `honsha topics <card>` prints one\.\n\n# When/);
});

test("with a name it prints that card, also a pack that the project does not name", () => {
  placeHub();
  const project = joinedProject();
  assert.match(shown(project, "security"), /^# Security\n\nWhen: /);
  assert.equal(shown(project, "alpha"), "# Alpha\n\nWhen: the project is of alpha.\n\n1. A rule.");
  assert.throws(() => shown(project, "python"), /"python" is no card/);
});
