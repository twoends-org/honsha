import assert from "node:assert/strict";
import { test } from "node:test";
import { asSection, CARDS, readCard, readIndex } from "./cards.ts";

test("a card opens with its one title and says when it is due, and stays short", () => {
  for (const name of CARDS) {
    const card = readCard(name);
    // Its title and its headings are how it becomes a section of the pack that a reviewer reads.
    assert.match(card, /^# .+\n\nWhen: /, name);
    assert.equal(card.match(/^# /gm)?.length, 1, name);
    // It is read whole, by a session and by a reviewer, so it stays a card.
    assert.ok(card.replace(/\n$/, "").split("\n").length <= 70, name);
  }
});

test("a card is read by its name, and one that does not exist is named with those that do", () => {
  assert.match(readCard("code"), /^# Code\n/);
  assert.match(readCard("security"), /^# Security\n/);
  assert.throws(() => readCard("gamma"), /"gamma" is no card: the cards are code, security$/);
  // A name leads to no file outside the folder of the cards.
  assert.throws(() => readCard("index"), /is no card/);
  assert.throws(() => readCard("../core/code"), /is no card/);
});

test("the index names every card and says where the person decides", () => {
  const index = readIndex();
  assert.match(index, /^# When to consider what\n/);
  for (const card of CARDS) assert.match(index, new RegExp(`^## ${card}, beyond its card$`, "mi"), card);
  assert.match(index, /the person decides/);
});

test("a card becomes a section of a larger document", () => {
  assert.equal(
    asSection("# Code\n\nWhen: always.\n\n## Names\n\n1. One.\n", "Card: "),
    "## Card: Code\n\nWhen: always.\n\n### Names\n\n1. One.",
  );
});
