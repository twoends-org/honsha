// What the module of a host gives the tests that every host passes: its `testing.ts` exports one of these as `EXAMPLES`.

export interface HostExamples {
  /** Addresses of remotes that are of the host. */
  addresses: string[];
  /** Addresses that look like the host's and are not. */
  others: string[];
  /** Lines of a shell that merge there with the host's program, by each way that it has: none where it has no program. */
  merges: string[];
  /** Lines that approve a change. */
  approves: string[];
  /** Lines that change the repository's settings, its branches' rules, its secrets or its collaborators. */
  settings: string[];
  /**
   * Lines that change the account that the program works as or the rights of its sign-in, or print the secret of another:
   * null where it holds no account.
   */
  accounts: string[] | null;
  /** Lines of the same program that a session needs, to open a change and to read one. */
  allowed: string[];
}
