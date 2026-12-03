import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { CliError } from "../../src/lib/errors.ts";
import { readJsonFile } from "../../src/lib/json.ts";
import { makeTempDir } from "../helpers/repo.ts";

// A broken settings file may hold a token: the error says where the text breaks, never what it holds.
const TOKEN = "ghp_FAKE0000000000000000000000000000TEST";

test("a JSON parse error names the file and the place only, never the content", (t) => {
  const dir = makeTempDir(t);
  const cases = [
    ["truncated.json", `{ "env": { "GH_TOKEN": "${TOKEN}" `, " (line 1, column 67)"],
    // V8 quotes the text around an unexpected token, with no position: only the file is named.
    ["unquoted.json", `{ "env": { "GH_TOKEN": ${TOKEN} } }`, ""],
    ["trailing-comma.json", `{\n  "env": {\n    "GH_TOKEN": "${TOKEN}",\n  }\n}`, " (line 4, column 3)"],
  ] as const;
  for (const [name, text, place] of cases) {
    const file = path.join(dir, name);
    writeFileSync(file, text);
    assert.throws(
      () => readJsonFile(file),
      (error: unknown) => error instanceof CliError && error.message === `${file} is not valid JSON${place}`,
      name,
    );
  }
});
