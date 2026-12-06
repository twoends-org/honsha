// How a hook that can refuse ends, for the hooks that do nothing else.

/**
 * Ends the hook by what `refusal` gives: a reason ends it with code 2 and the reason on stderr, which the platform
 * gives to the session, and null lets through. An error of the hook itself stops nothing: it ends the hook with code
 * 1 and is shown, after `failed`, which says what failed and what goes on.
 */
export function endHook(failed: string, refusal: () => string | null): void {
  try {
    const reason = refusal();
    if (reason !== null) {
      process.stderr.write(`honsha: ${reason}\n`);
      process.exitCode = 2;
    }
  } catch (error) {
    process.stderr.write(`honsha: ${failed}: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
