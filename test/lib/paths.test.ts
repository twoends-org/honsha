import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { cacheDir, claudeDir, hostDir } from "../../src/lib/paths.ts";

test("the host folder follows each platform's convention; an empty variable counts as unset", () => {
  const home = os.homedir();
  assert.equal(hostDir({ LOCALAPPDATA: path.join("L", "local") }, "win32"), path.join("L", "local", "honsha"));
  assert.equal(hostDir({ LOCALAPPDATA: "" }, "win32"), path.join(home, "AppData", "Local", "honsha"));
  assert.equal(hostDir({ XDG_CONFIG_HOME: "/x/config" }, "linux"), path.join("/x/config", "honsha"));
  assert.equal(hostDir({ XDG_CONFIG_HOME: "" }, "darwin"), path.join(home, ".config", "honsha"));
});

test("the download cache is the user's cache on every platform, never under %LOCALAPPDATA%", () => {
  const home = os.homedir();
  assert.equal(cacheDir({ LOCALAPPDATA: path.join("L", "local") }), path.join(home, ".cache", "honsha"));
  assert.equal(cacheDir({ XDG_CACHE_HOME: "/x/cache" }), path.join("/x/cache", "honsha"));
  assert.equal(cacheDir({ XDG_CACHE_HOME: "" }), path.join(home, ".cache", "honsha"));
});

test("Claude Code's folder is CLAUDE_CONFIG_DIR when set, else ~/.claude", () => {
  assert.equal(claudeDir({ CLAUDE_CONFIG_DIR: path.join("C", "claude") }), path.join("C", "claude"));
  assert.equal(claudeDir({ CLAUDE_CONFIG_DIR: "" }), path.join(os.homedir(), ".claude"));
  assert.equal(claudeDir({}), path.join(os.homedir(), ".claude"));
});
