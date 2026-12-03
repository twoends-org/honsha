// Exit codes and the error a command throws to stop with a message.
//
// Exit code 2 is never used: Claude Code reads exit code 2 from a hook as "block this tool call",
// so a usage mistake in a hook command must not look like a deliberate block.

export const EXIT = {
  ok: 0,
  /** A check failed, or the command refused to act. */
  failed: 1,
  /** Wrong arguments or unknown command. */
  usage: 64,
  /** A bug or an unexpected environment. */
  internal: 70,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

export class CliError extends Error {
  readonly code: ExitCode;

  constructor(message: string, code: ExitCode = EXIT.failed) {
    super(message);
    this.name = "CliError";
    this.code = code;
  }
}

export function usageError(message: string): CliError {
  return new CliError(message, EXIT.usage);
}

/** An error's message, for any thrown value. */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
