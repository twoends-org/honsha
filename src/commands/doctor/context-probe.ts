// Once a day, a headless session proves that the installed plugin delivers the context (design §4, §18 O1).
//
// The session starts in a temporary project (a git repository with honsha.json: outside a project `context` says
// nothing) with no tools and no MCP servers, and is asked to repeat the marker that `context` puts in its first line.
// The marker is a hash of the installed plugin's core, so the session cannot guess it. A pass is remembered in the
// host folder; a failure is tried again on the next run.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { contextMarker } from "../../lib/context.ts";
import { isRecord, readJsonFileIfExists, writeJsonFile } from "../../lib/json.ts";
import type { InstalledPlugin } from "../../lib/kit.ts";
import { withTempDir } from "../../lib/paths.ts";
import { quoted } from "../../lib/quoted.ts";
import { parseStandard } from "../../lib/standards.ts";
import { check, type Check } from "./checklist.ts";
import { DAY, type DoctorIo } from "./checks.ts";

const PROMPT =
  "Write down the exact Honsha context marker you received at session start (a string starting with " +
  "honsha-context-), or NONE.";
// The prompt goes on standard input: `--tools` takes a list and would swallow a prompt after it. The default model,
// not haiku: on 2026-12-02 haiku answered NONE while the hook's output held the marker.
export const PROBE_ARGS = [
  "-p",
  "--output-format",
  "text",
  "--strict-mcp-config",
  "--no-session-persistence",
  "--tools",
  "",
];

export async function checkContext(
  io: DoctorIo,
  plugin: InstalledPlugin | undefined,
  hostDir: string,
  force: boolean,
): Promise<Check> {
  if (!plugin) return check("fail", "context", "not checked: the plugin is not installed");
  const stateFile = path.join(hostDir, "doctor.json");
  const last = lastArrival(stateFile);
  const now = io.now();
  if (!force && last !== undefined && now.getTime() - last.getTime() < DAY) {
    return check("ok", "context", `arrived ${last.toISOString()}; checked once a day (doctor --context checks now)`);
  }
  const marker = contextMarker(
    parseStandard(readFileSync(path.join(plugin.installPath, "standards", "core.md"), "utf8")).body,
  );
  const answer = await askHeadless(io);
  if (!answer.includes(marker)) {
    const said = quoted(answer.trim());
    return check("fail", "context", "a headless session did not receive the context", [
      `expected ${marker}; it answered: ${said === "" ? "(nothing)" : said}`,
    ]);
  }
  writeJsonFile(stateFile, { contextArrivedAt: now.toISOString() });
  return check("ok", "context", `a headless session received it (${marker})`);
}

async function askHeadless(io: DoctorIo): Promise<string> {
  return withTempDir("honsha-doctor-", async (dir) => {
    const init = await io.run("git", ["init", "--quiet"], { cwd: dir });
    if (init.code !== 0) throw new Error(`git init failed in ${dir}`);
    writeFileSync(path.join(dir, "honsha.json"), `${JSON.stringify({ stacks: ["typescript"], verify: {} })}\n`, "utf8");
    const result = await io.run("claude", PROBE_ARGS, { cwd: dir, input: PROMPT, timeoutMs: 300_000 });
    if (result.timedOut) return "(timed out)";
    return result.stdout === "" ? result.stderr : result.stdout;
  });
}

function lastArrival(stateFile: string): Date | undefined {
  const value = readJsonFileIfExists(stateFile);
  const at = isRecord(value) ? value["contextArrivedAt"] : undefined;
  const date = typeof at === "string" ? new Date(at) : undefined;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}
