import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  absentLines,
  asSection,
  cardNames,
  cardProblem,
  CORE_CARDS,
  detectedPacks,
  factsProblem,
  knownPacks,
  oldFiles,
  packFacts,
  packsFolder,
  packsHere,
  readCard,
  readIndex,
} from "./cards.ts";
import { placeHub, temporaryFolder, TEST_PACKS } from "./testing.ts";

/** The folder of the packs of a new hub that holds these, which is the hub of a home that no other test reads. */
function packsOf(packs: Record<string, object | null> = TEST_PACKS): string {
  return join(placeHub(packs, temporaryFolder()), "packs");
}

test("the packs are in the hub that the machine names, and a machine that names none has none", () => {
  const home = temporaryFolder();
  assert.equal(packsFolder(home), null);
  assert.deepEqual(knownPacks(null), []);

  const hub = placeHub(TEST_PACKS, home);
  assert.equal(packsFolder(home), join(hub, "packs"));
  assert.deepEqual(knownPacks(packsFolder(home)), ["alpha", "beta"]);

  // A hub that is gone, and one that holds no folder of packs, have none.
  rmSync(join(hub, "packs"), { recursive: true });
  assert.deepEqual(knownPacks(packsFolder(home)), []);
  rmSync(hub, { recursive: true });
  assert.deepEqual(knownPacks(packsFolder(home)), []);

  // A file that cannot be read names no hub here: `honsha doctor` says what is wrong with it.
  writeFileSync(join(home, "hub.json"), "folder = here\n");
  assert.equal(packsFolder(home), null);
});

test("a pack is a card whose name a profile can hold: no other file of the folder is one", () => {
  const folder = packsOf({ alpha: null, "beta-2": null });
  writeFileSync(join(folder, "README.md"), "# The packs\n");
  writeFileSync(join(folder, "notes.txt"), "\n");
  writeFileSync(join(folder, "code.md"), "# Code\n\nWhen: never.\n");
  mkdirSync(join(folder, "gamma.md"));
  assert.deepEqual(knownPacks(folder), ["alpha", "beta-2"]);
  assert.deepEqual(cardNames(["alpha"]), ["code", "security", "alpha"]);
});

test("the packs that a project names are those that the machine has and those that it lacks, each said in a line", () => {
  const folder = packsOf();
  assert.deepEqual(packsHere(["beta", "gamma", "alpha"], folder), { found: ["beta", "alpha"], absent: ["gamma"] });
  assert.deepEqual(packsHere(["alpha"], null), { found: [], absent: ["alpha"] });
  assert.deepEqual(packsHere([], folder), { found: [], absent: [] });
  assert.deepEqual(absentLines([]), []);
  assert.deepEqual(absentLines(["gamma"]), [
    "The pack `gamma`, which the profile names, is not found on this machine: its card is not read here. `honsha doctor` says which hub the machine has.",
  ]);
});

test("a card opens with its one title and says when it is due, and stays short: the core's do", () => {
  for (const name of CORE_CARDS) assert.equal(cardProblem(readCard(name, null)), null, name);
  assert.equal(cardProblem("# Alpha\n\nWhen: always.\n\n## Names\n\n1. One.\n"), null);
  for (const card of ["Alpha\n\nWhen: always.\n", "# Alpha\nWhen: always.\n", "# Alpha\n\n1. One.\n", "\n# Alpha\n"]) {
    assert.match(
      cardProblem(card) ?? "",
      /^it must open with its title, `# <title>`, and after an empty line say/,
      card,
    );
  }
  assert.match(
    cardProblem("# Alpha\n\nWhen: always.\n\n# Beta\n") ?? "",
    /^it must hold one title, with its headings one level down$/,
  );
  // The lines are those of the file as an editor counts them: the newline that ends the last one opens no other.
  for (const end of ["", "\n"]) {
    assert.equal(cardProblem(`# Alpha\n\nWhen: always.\n${"\n1. One.".repeat(66)}${end}`), null);
    assert.equal(
      cardProblem(`# Alpha\n\nWhen: always.\n${"\n1. One.".repeat(67)}${end}`),
      "it is 71 lines long, and a card is 70 at most",
    );
  }
});

test("a file of the hub is read as its author wrote it, whatever their editor put around the text", () => {
  const folder = packsOf({ alpha: null });
  writeFileSync(join(folder, "alpha.md"), "﻿# Alpha\r\n\r\nWhen: always.\r\n");
  writeFileSync(join(folder, "alpha.json"), '﻿{\r\n  "detect": [{ "file": "alpha.toml" }]\r\n}\r\n');
  assert.equal(readCard("alpha", folder), "# Alpha\n\nWhen: always.\n");
  assert.equal(cardProblem(readCard("alpha", folder)), null);
  assert.equal(factsProblem("alpha", folder), null);
  assert.deepEqual(packFacts("alpha", folder).detect, [{ file: "alpha.toml" }]);
});

test("what a pack knows of a repository is in its own file, and a pack without the file knows nothing", () => {
  const folder = packsOf({ ...TEST_PACKS, gamma: null, delta: {} });
  assert.deepEqual(packFacts("alpha", folder), TEST_PACKS.alpha);
  assert.deepEqual(packFacts("beta", folder), { ...TEST_PACKS.beta, old: [] });
  for (const pack of ["gamma", "delta", "nowhere"]) {
    assert.deepEqual(packFacts(pack, folder), { detect: [], old: [] }, pack);
    assert.equal(factsProblem(pack, folder), null, pack);
  }
  assert.deepEqual(packFacts("alpha", null), { detect: [], old: [] });
});

test("a file that is wrong knows nothing, and what is wrong with it is said by its name", () => {
  const wrongs: [object | string, RegExp][] = [
    ["detect = alpha.toml", /^packs\/alpha\.json is not JSON: /],
    [[], /^packs\/alpha\.json must hold one JSON object, with `detect`, `old` or both$/],
    [{ detects: [] }, /^packs\/alpha\.json holds "detects", and it holds `detect` and `old` alone$/],
    [{ detect: {} }, /^packs\/alpha\.json: `detect` must be a list of \{"file", "holds"\}/],
    [{ detect: [{ file: "src/alpha.toml" }] }, /`detect` must be/],
    [{ detect: [{ file: ".." }] }, /`detect` must be/],
    [{ detect: [{ file: "alpha.toml", holds: "(" }] }, /`detect` must be/],
    [{ detect: [{ file: "alpha.toml", hold: "beta" }] }, /`detect` must be/],
    [{ old: [{ files: "(", says: "old" }] }, /^packs\/alpha\.json: `old` must be a list of \{"files", "says"\}/],
    [{ old: [{ files: "alpha", says: " " }] }, /`old` must be/],
    // What is said of a file is one line that a session reads: it holds nothing that would write another.
    [{ old: [{ files: "alpha", says: "old\nok       the pre-push guard" }] }, /what is said of each, in one line$/],
    [{ old: [{ files: "alpha" }] }, /`old` must be/],
  ];
  for (const [facts, says] of wrongs) {
    const folder = packsOf({ alpha: null });
    writeFileSync(join(folder, "alpha.json"), typeof facts === "string" ? facts : JSON.stringify(facts));
    assert.match(factsProblem("alpha", folder) ?? "", says, JSON.stringify(facts));
    assert.deepEqual(packFacts("alpha", folder), { detect: [], old: [] }, JSON.stringify(facts));
  }
});

test("a pack is shown by a file at a project's root that is there, or by one whose text matches", () => {
  const folder = packsOf();
  const root = temporaryFolder();
  assert.deepEqual(detectedPacks(root, folder), []);

  writeFileSync(join(root, "alpha.toml"), "name = 1\n");
  assert.deepEqual(detectedPacks(root, folder), ["alpha"]);
  writeFileSync(join(root, "alpha.toml"), "beta = 1\n");
  assert.deepEqual(detectedPacks(root, folder), ["alpha", "beta"]);
  // A machine that names no hub has no pack to show.
  assert.deepEqual(detectedPacks(root, null), []);

  // A folder of the name of a file whose text is asked shows nothing.
  const other = temporaryFolder();
  mkdirSync(join(other, "alpha.toml"));
  assert.deepEqual(detectedPacks(other, folder), ["alpha"]);
});

test("a pack calls old the tracked files that it would not have, and a project without the pack hears nothing", () => {
  const folder = packsOf();
  const tracked = ["alpha.lock", "web/alpha.lock", "alpha.sum", "src/alpha.lock.md"];
  const lines = oldFiles(["alpha"], tracked, folder);
  assert.deepEqual(lines, [
    "alpha.lock: with the `alpha` pack the lockfile is `alpha.sum` alone",
    "web/alpha.lock: with the `alpha` pack the lockfile is `alpha.sum` alone",
  ]);
  assert.deepEqual(oldFiles(["beta"], tracked, folder), []);
  assert.deepEqual(oldFiles([], tracked, folder), []);
  assert.deepEqual(oldFiles(["alpha"], tracked, null), []);
});

test("a card is the core's or a pack's of the machine, and one that does not exist is named with those that do", () => {
  const folder = packsOf();
  assert.match(readCard("code", folder), /^# Code\n/);
  assert.equal(readCard("alpha", folder), "# Alpha\n\nWhen: the project is of alpha.\n\n1. A rule.\n");
  assert.throws(
    () => readCard("gamma", folder),
    /"gamma" is no card on this machine: the cards are code, security, alpha, beta$/,
  );
  assert.throws(() => readCard("alpha", null), /"alpha" is no card on this machine: the cards are code, security$/);
  // A name leads to no file outside the two folders of the cards.
  assert.throws(() => readCard("../core/index", folder), /is no card/);
  assert.throws(() => readCard("../packs/alpha", folder), /is no card/);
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
