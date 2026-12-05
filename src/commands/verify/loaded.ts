// What the session's context holds that changed since the session loaded it (design §8), named so that the session
// reads it again; never a failure. Claude Code gives a shell command no session id, so two signs stand in: the
// standards of the plugin copy the session loaded, which handed this command over to the installed one (lib/kit.ts),
// against the installed ones; and the decision log, when main changed it after the item started, as far as this
// branch has main.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { runOk } from "../../lib/exec.ts";
import { toPosix } from "../../lib/paths.ts";
import { readWorkItem } from "../../lib/state.ts";
import { passed, type Context, type StepResult } from "./step.ts";

export function checkLoaded(ctx: Context, loaded: string | undefined): StepResult {
  const changed = loaded === undefined ? [] : changedStandards(loaded, ctx.kitRoot);
  const since = readWorkItem(ctx.root)?.startedAt;
  const log = (from: string) => ["log", "-1", "--format=%H", `--since=${from}`, ctx.base, "--", "docs/decisions.md"];
  if (since !== undefined && runOk("git", log(since), { cwd: ctx.root }).trim() !== "")
    changed.push("docs/decisions.md");
  if (changed.length === 0) return passed("context", "nothing the session loaded has changed since");
  return passed("context", "changed since the session loaded it: read it again", changed);
}

/** The installed standards that differ from the loaded copy's, by their installed path. */
function changedStandards(loaded: string, installed: string): string[] {
  const folder = path.join(installed, "standards");
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".md"))
    .map((file) => [path.join(loaded, "standards", file), path.join(folder, file)] as const)
    .filter(([old, now]) => existsSync(old) && readFileSync(old, "utf8") !== readFileSync(now, "utf8"))
    .map(([, now]) => toPosix(now));
}
