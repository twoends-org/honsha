// `honsha monitor`: the PreToolUse hook on the desktop app's `set_monitor`, Auto-fix's switch (design §7 step 6).
//
// `host setup` allows that tool by name, so auto mode's classifier never sees the call. A hook's deny decides even
// over a matching allow rule (docs: permissions, "Extend permissions with hooks"), so this hook keeps the rule to the
// four parameters that switch only Auto-fix and auto-archive: a call that carries any other, or whose parameters
// cannot be read, is refused. So is every call while the hook fails: hooks.json sets `"onFailure": "block"`, and an
// internal error here exits 70 rather than 0.
import { EXIT } from "../lib/errors.ts";
import { deny, runHook, type HookInput } from "./rules/hook.ts";

export const summary = "PreToolUse hook: refuses a set_monitor call with a parameter beyond Auto-fix's four.";

const PARAMETERS = new Set(["auto_fix", "address_comments", "auto_archive_on_close", "url"]);
const REFUSED = `Honsha refused this call: set_monitor may carry only ${[...PARAMETERS].join(", ")}.`;

export function run(): Promise<number> {
  return runHook("monitor", decide, EXIT.internal);
}

function decide({ toolInput }: HookInput): object | undefined {
  const known = toolInput !== undefined && Object.keys(toolInput).every((key) => PARAMETERS.has(key));
  return known ? undefined : deny(REFUSED);
}
