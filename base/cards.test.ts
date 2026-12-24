import assert from "node:assert/strict";
import { test } from "node:test";
import { cardsFor, cardsOf, readCard } from "./cards.ts";
import { defaultProfile } from "./profile.ts";
import { allModules } from "./registry.ts";
import { asSection } from "./text.ts";

const cards = cardsOf(allModules(), "card");

test("a card opens with its one title and says when it is due, and stays short", () => {
  assert.ok(cards.length > 0);
  for (const card of cards) {
    const text = readCard(card);
    // Its title and its headings are how it becomes a section of the pack that a reviewer reads.
    assert.match(text, /^# .+\n\nWhen: /, card.name);
    assert.equal(text.match(/^# /gm)?.length, 1, card.name);
    // It is read whole, by a session and by a reviewer, so it stays a card.
    assert.ok(text.replace(/\n$/, "").split("\n").length <= 70, card.name);
  }
});

test("no two cards have one name", () => {
  const names = allModules().flatMap((module) => (module.cards ?? []).map(({ name }) => name));
  assert.equal(new Set(names).size, names.length);
});

test("the index says what goes beyond a card, and where the person decides", () => {
  const [index, ...others] = cardsOf(allModules(), "index").map(readCard);
  assert.equal(others.length, 0);
  assert.match(index ?? "", /^# When to consider what\n/);
  assert.match(index ?? "", /the person decides/);
});

const titles = (agents: string[], off: string[] = []): string[] =>
  cardsFor({ ...defaultProfile(), modulesOff: off }, agents).map((text) => text.split("\n")[0] ?? "");

test("an agent receives the cards that name it, of the modules that are on, with those of every session", () => {
  assert.deepEqual(titles(["reviewer"]), ["# First principles", "# Code"]);
  assert.deepEqual(titles(["reviewer", "security-reviewer"]), ["# First principles", "# Code", "# Security"]);
  assert.deepEqual(titles(["security-reviewer"], ["quality"]), ["# Security"]);
});

test("a card becomes a section of a larger document", () => {
  assert.equal(
    asSection("# Code\n\nWhen: always.\n\n## Names\n\n1. One.\n", "Card: "),
    "## Card: Code\n\nWhen: always.\n\n### Names\n\n1. One.",
  );
});
