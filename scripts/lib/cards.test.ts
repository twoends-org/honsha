import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { asSection, cardNames, CORE_CARDS, knownPacks, oldFiles, packFacts, readCard, readIndex } from "./cards.ts";
import { PLUGIN_ROOT } from "./paths.ts";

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

test("what a pack knows of a repository is in its own file, with the keys that the commands read and patterns that compile", () => {
  for (const pack of knownPacks()) {
    const file = join(PLUGIN_ROOT, "packs", `${pack}.json`);
    if (existsSync(file)) {
      const keys = Object.keys(JSON.parse(readFileSync(file, "utf8")) as object);
      assert.deepEqual(
        keys.filter((key) => key !== "detect" && key !== "old"),
        [],
        pack,
      );
    }
    const { detect, old } = packFacts(pack);
    for (const { file: shown, holds } of detect) {
      assert.match(shown, /^[\w.-]+$/, pack);
      if (holds !== undefined) assert.doesNotThrow(() => new RegExp(holds), pack);
    }
    for (const { files, says } of old) {
      assert.doesNotThrow(() => new RegExp(files), pack);
      assert.ok(says.trim() !== "", pack);
    }
  }
});

test("a pack calls old the tracked files that it would not have, and a project without the pack hears nothing", () => {
  const tracked = ["package-lock.json", "web/yarn.lock", "pnpm-lock.yaml", "src/yarn.lock.md"];
  const lines = oldFiles(["node"], tracked);
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /^package-lock\.json: with the `node` pack the package manager is pnpm alone\. /);
  assert.match(lines[1] ?? "", /^web\/yarn\.lock: with the `node` pack/);
  assert.deepEqual(oldFiles(["typescript"], tracked), []);
  assert.deepEqual(oldFiles([], tracked), []);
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
