import assert from "node:assert/strict";
import { test } from "node:test";
import { asSection, cardNames, CORE_CARDS, knownPacks, readCard, readIndex } from "./cards.ts";

/** The most lines of a card: it is read whole, by a session and by a reviewer, so it stays a card. */
const CARD_LINES = 70;

test("the plugin has the packs of TypeScript and Node.js", () => {
  assert.deepEqual(knownPacks(), ["node", "typescript"]);
  assert.deepEqual(cardNames(["typescript"]), ["code", "security", "typescript"]);
});

test("every card opens with its title and says when it is due, and stays short", () => {
  for (const name of cardNames(knownPacks())) {
    const card = readCard(name);
    assert.match(card, /^# .+\n\nWhen: /, name);
    assert.equal(card.match(/^# /gm)?.length, 1, name);
    assert.ok(card.split("\n").length <= CARD_LINES, `${name} is ${card.split("\n").length} lines long`);
  }
});

test("a card that does not exist is named with the cards that do", () => {
  assert.throws(() => readCard("python"), /"python" is no card: the cards are code, security, node, typescript/);
  assert.throws(() => readCard("../core/index"), /is no card/);
});

test("the index names every card of the core and says where the person decides", () => {
  const index = readIndex();
  assert.match(index, /^# When to consider what\n/);
  for (const card of CORE_CARDS) assert.match(index, new RegExp(`^## ${card}, beyond its card$`, "mi"), card);
  assert.match(index, /the person decides/);
});

test("a card becomes a section of a larger document", () => {
  assert.equal(
    asSection("# Code\n\nWhen: always.\n\n## Names\n\n1. One.\n", "Card: "),
    "## Card: Code\n\nWhen: always.\n\n### Names\n\n1. One.",
  );
});
