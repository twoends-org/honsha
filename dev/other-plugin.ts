// A small plugin that stands for the one that the page shows beside this one, for the tests of the page: one module, with
// its documents.

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const README = `# Other

## What you can ask

| You say          | What happens    |
| ---------------- | --------------- |
| "How are they?" | It says \`all\` |

## Start

You need nothing.

\`\`\`
/plugin install other
\`\`\`

## The modules

| Module | What it does   | Without it |
| ------ | -------------- | ---------- |
| \`one\`  | Does <one> thing | Nobody does |
`;
export const REFERENCE = `# Reference

## Commands

| Command                | Module | What it does   |
| ---------------------- | ------ | -------------- |
| \`honsha-hub do <a\\|b>\` | \`one\`  | Does it. |
`;

/** The folder of a plugin with one module, whose documents are these. */
export function otherPlugin(readme = README, reference = REFERENCE): string {
  const folder = mkdtempSync(join(tmpdir(), "honsha-test-site-"));
  mkdirSync(join(folder, "base"));
  mkdirSync(join(folder, "docs"));
  writeFileSync(join(folder, "package.json"), '{ "type": "module" }');
  writeFileSync(join(folder, "README.md"), readme);
  writeFileSync(join(folder, "docs", "reference.md"), reference);
  writeFileSync(
    join(folder, "base", "registry.ts"),
    'export const allModules = () => [{ name: "one", title: "the one", competences: ["<b>"], commands: [{ name: "do" }], keeps: ["a.json"] }];\n',
  );
  return folder;
}
