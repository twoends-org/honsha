// What the module of a host gives the tests that every host passes: its `testing.ts` exports one of these as `EXAMPLES`.

export interface HostExamples {
  addresses: string[];
  /** Addresses that look like the host's and are not. */
  others: string[];
  /** Lines of a shell that merge with the program's own command for it: none where the host has no program. */
  merges: string[];
  approves: string[];
  /** Lines that change the repository's settings or its secrets. */
  settings: string[];
  /**
   * Lines that change the account that the program works as or the rights of its sign-in, or may print a token:
   * null where it holds no account.
   */
  accounts: string[] | null;
  /** Lines that wait for what happens on the host: none where the program has no such command. */
  follows: string[];
  /**
   * Lines of whatever else is not on the host's list: a command or a direct call to its interface that changes
   * something, one that may stand for another, and one of which the line does not say what it does.
   */
  unlisted: string[];
  allowed: string[];
}
