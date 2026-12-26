import assert from "node:assert/strict";
import { test } from "node:test";
import { parseShared } from "./shared.ts";

test(
  "on Windows a shared folder is named with its drive: one without is read from the drive of where a command runs",
  { skip: process.platform !== "win32" && "elsewhere a path has no drive" },
  () => {
    assert.deepEqual(parseShared('{"folders": ["C:/one"]}'), ["C:/one"]);
    for (const path of ["/one", "\\one"])
      assert.throws(
        () => parseShared(JSON.stringify({ folders: [path] })),
        /must be a list of the whole paths of folders/,
        path,
      );
  },
);
