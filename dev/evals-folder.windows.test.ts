import assert from "node:assert/strict";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";
import { withGitBash } from "./evals-folder.ts";

test(
  "on Windows the bash that a case starts is the one that comes with git",
  { skip: process.platform !== "win32" && "elsewhere the first bash is the system's" },
  () => {
    const env = withGitBash(process.env, PLUGIN_ROOT) ?? assert.fail("no bash beside git");
    const ran = spawnSync("bash", ["-c", "uname -o; command -v bash"], { env, encoding: "utf8" });
    assert.equal(ran.stdout, "Msys\n/usr/bin/bash\n", ran.stderr);
  },
);
