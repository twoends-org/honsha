import assert from "node:assert/strict";
import { test } from "node:test";
import { topics } from "./topics.ts";

function shown(card?: string): string {
  const lines: string[] = [];
  topics(card, (line) => lines.push(line));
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
