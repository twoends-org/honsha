// `honsha monitor`: the PreToolUse hook on the desktop app's `set_monitor`, Auto-fix's switch (design §7 step 6).
//
// The kit's rules allow that tool by name (host/permissions.ts), so auto mode's classifier never sees the call. A
// hook's deny decides even over a matching allow rule (docs: permissions, "Extend permissions with hooks"), so this
// hook keeps the rule to the four parameters that switch only Auto-fix and auto-archive, with their values: a call
// that carries any other, whose switches are not booleans, whose url is not a pull request of the session's own
// repository (its origin), or whose parameters cannot be read, is refused. So is every call while the hook fails, also
// when it cannot read the origin for a url: hooks.json sets `"onFailure": "block"`, and an internal error here exits 70
// rather than 0.
import { EXIT } from "../lib/errors.ts";
import { originRepo } from "../lib/gh.ts";
import { deny, runHook, type HookInput } from "./rules/hook.ts";

export const summary =
  "PreToolUse hook: refuses a set_monitor call beyond Auto-fix's four parameters and their values.";

const PARAMETERS = new Set(["auto_fix", "address_comments", "auto_archive_on_close", "url"]);
const REFUSED = `Honsha refused this call: set_monitor may carry only ${[...PARAMETERS].join(", ")}.`;
const PULL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/[1-9]\d{0,9}$/;

export function run(): Promise<number> {
  return runHook("monitor", decide, EXIT.internal);
}

function decide({ cwd, toolInput }: HookInput): object | undefined {
  if (toolInput === undefined || !Object.keys(toolInput).every((key) => PARAMETERS.has(key))) return deny(REFUSED);
  const { url, ...switches } = toolInput;
  if (!Object.values(switches).every((value) => typeof value === "boolean"))
    return deny("Honsha refused this call: set_monitor switches with true or false.");
  // Without a url the app switches the session's own pull request, and the origin is not read.
  if (url === undefined) return undefined;
  // GitHub's owner and repository names ignore case.
  const repo = originRepo(cwd);
  if (typeof url === "string" && PULL.exec(url)?.[1]?.toLowerCase() === repo.toLowerCase()) return undefined;
  return deny(`Honsha refused this call: set_monitor's url must be a pull request of ${repo}.`);
}
