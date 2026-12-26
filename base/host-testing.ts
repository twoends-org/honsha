// What the module of a host gives the tests that every host passes: its `testing.ts` exports one of these as `EXAMPLES`.

export interface HostExamples {
  /** Addresses of remotes that are of the host. */
  addresses: string[];
  /** Addresses that look like the host's and are not. */
  others: string[];
  /** Lines of a shell that merge there with a command that the host's program has for it: none where it has no program. */
  merges: string[];
  /** Lines that approve a change. */
  approves: string[];
  /** Lines that change the repository's settings or its secrets with a command that the program has for it. */
  settings: string[];
  /**
   * Lines that change the account that the program works as or the rights of its sign-in, or may print a token:
   * null where it holds no account.
   */
  accounts: string[] | null;
  /**
   * Lines of whatever else is not on the host's list of what a session may run: a command that changes something, a direct
   * call to the host's interface that does, a merge among them, one that
   * may stand for another, and one of which the line does not say what it does.
   */
  unlisted: string[];
  /** Lines of the same program that a session may run: to read, to open a change and to work on it. */
  allowed: string[];
}
