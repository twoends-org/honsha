import assert from "node:assert/strict";
import { test } from "node:test";
import { filesNamed, notOfPlugin, saidTwice } from "./gather.ts";

test("a long line of marks is read in no more time than another", () => {
  const start = performance.now();
  assert.deepEqual(filesNamed(`docs/${".".repeat(200_000)}a!${"*_".repeat(100_000)}a`, new Set(["docs"])), []);
  assert.ok(performance.now() - start < 2000);
});

test("a file that a text names by its path is found, whatever marks stand around it", () => {
  const text =
    "Read `base/cli.ts`, [the plan](docs/plan.md), **docs/bold.md**, base/git.ts:12 and base/git.ts:3-9; then .github/check.yml, __tests__/a.ts and _docs/slanted.md_.";
  assert.deepEqual(filesNamed(text, new Set(["base", "docs", ".github", "__tests__"])), [
    "base/cli.ts",
    "docs/plan.md",
    "docs/bold.md",
    "base/git.ts",
    ".github/check.yml",
    "__tests__/a.ts",
    "docs/slanted.md",
  ]);
});

test("a name is no path of the project's where it is a pattern, a folder, an address or outside its folders", () => {
  const text = [
    "scripts/hook-*.ts scripts/hook-<event>.ts scripts/{a,b}.ts scripts/lib scripts/lib/ docs/v1.2",
    "https://example.com/docs/a.md other/a.ts ../docs/a.md docs/../../a.ts /docs/a.md a.ts C:/docs/a.md",
  ].join("\n");
  assert.deepEqual(filesNamed(text, new Set(["scripts", "docs"])), []);
});

const SENTENCE = "The person merges, and the session never does.";

test("a sentence that stands in two texts is found with both, whatever its lines, its case and its marks", () => {
  const texts = [
    { path: "a.md", text: `# A\n\nFirst this one stands here alone today. ${SENTENCE}\nMore.\n` },
    { path: "b.md", text: "- the person **merges**, and the\n  session never does; so be it.\n" },
    { path: "c.md", text: "| Who | What |\n| --- | --- |\n| x | The person merges, and the session never does |\n" },
  ];
  assert.deepEqual(saidTwice(texts), [{ sentence: SENTENCE, places: ["a.md", "b.md", "c.md"] }]);
});

test("a sentence that one text holds twice is found with its one place, and a short one is none", () => {
  assert.deepEqual(
    saidTwice([{ path: "a.md", text: `${SENTENCE}\n\n${SENTENCE} Ask the person first. Ask the person first.\n` }]),
    [{ sentence: SENTENCE, places: ["a.md"] }],
  );
  assert.deepEqual(
    saidTwice([
      { path: "a.md", text: `${SENTENCE}\n` },
      { path: "b.md", text: "Another one.\n" },
    ]),
    [],
  );
});

/** How many sentences two texts that hold this one alone say twice. */
const twice = (sentence: string): number =>
  saidTwice([
    { path: "a.md", text: sentence },
    { path: "b.md", text: sentence },
  ]).length;

test("a sentence has six words at least", () => {
  assert.equal(twice("Ask the person before each one."), 1);
  assert.equal(twice("Ask the person before one."), 0);
});

test("the frontmatter of a file is no sentence, and what follows it is", () => {
  const text = `---\nname: one\ntools: Read, Grep, Glob, Bash, Edit, Write\nmodel: any\n---\n\n${SENTENCE}\n`;
  const texts = [
    { path: "a.md", text },
    { path: "b.md", text },
  ];
  assert.deepEqual(saidTwice(texts), [{ sentence: SENTENCE, places: ["a.md", "b.md"] }]);
});

test("what stands in a block of code is no sentence", () => {
  // A block ends by the marks that opened it, as many of them at least, and not by others that it quotes.
  for (const [opens, quotes] of [
    ["```", "~~~"],
    ["~~~", "```"],
    ["````", "```"],
  ] as const) {
    const text = `${opens}sh\n${quotes}\n${SENTENCE}\n${opens}\n`;
    const texts = [
      { path: "a.md", text },
      { path: "b.md", text },
    ];
    assert.deepEqual(saidTwice(texts), [], opens);
  }
});

const PLUGIN = { commands: ["verify", "work new", "work close", "lesson add"], parts: ["work", "reviewer"] };

test("a command or a part of the plugin that a text names and that the plugin does not have is found, each once", () => {
  const text = [
    "Run `honsha kit-check` and `honsha work merge 12`, `honsha verify`, `honsha work`, `honsha work new a --lane`.",
    "`honsha` alone, honsha takes no part in prose, `honsha <command>`, `honsha lesson add project x`.",
    "The skills `honsha:work` and /honsha:deploy, the agent honsha:reviewer, honsha:deploy again.",
    "```sh",
    "$ honsha verify && honsha kit-check",
    "# honsha is a tool",
    "honsha publish",
    "```",
  ].join("\n");
  assert.deepEqual(notOfPlugin(text, PLUGIN), [
    "honsha kit-check",
    "honsha publish",
    "honsha work merge",
    "honsha:deploy",
  ]);
});

test("what the frontmatter of a skill or an agent names as the plugin's is looked for too", () => {
  const text = "---\nname: one\ndescription: Runs `honsha kit`, then `honsha verify`.\n---\n\nIts `honsha drop`.\n";
  assert.deepEqual(notOfPlugin(text, PLUGIN).toSorted(), ["honsha drop", "honsha kit"]);
});

test("a command that a skill's permissions name is looked for, with no mark of code around it", () => {
  const text =
    "---\nname: one\nallowed-tools: Read, Bash(honsha kit:*), Bash(honsha verify)\ndescription: honsha is a tool\n---\n";
  assert.deepEqual(notOfPlugin(text, PLUGIN), ["honsha kit"]);
});

test("a long text is read for sentences and names in no more time than another", () => {
  const start = performance.now();
  for (const text of [
    "git ".repeat(50_000),
    "`".repeat(200_000),
    " ".repeat(200_000),
    "honsha ".repeat(30_000),
    "a. ".repeat(60_000),
    "|".repeat(400_000),
    // Signs after which a line begins to a pattern, and that end none of the text's.
    `\`a${"\u2028".repeat(200_000)}b\``,
    `\`a${"\r".repeat(200_000)}b\``,
    `\`a${"\u2029".repeat(200_000)}b\``,
  ]) {
    saidTwice([{ path: "a.md", text }]);
    notOfPlugin(text, PLUGIN);
  }
  assert.ok(performance.now() - start < 3000, String(performance.now() - start));
});
