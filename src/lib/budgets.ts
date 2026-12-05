// Size limits that scripts check (design §2 principle 8, §8). One place, so every command uses the same numbers.

export const BUDGET = {
  /** standards/core.md, delivered at every session start. */
  coreChars: 6_000,
  /**
   * Each of the two SessionStart strings, the kit's and the repository's: Claude Code caps each hook's string on its
   * own, even when several hooks run for the same event (docs: hooks; two probed on 2.1.335, design §8).
   */
  contextChars: 10_000,
  /** The item's intent in the repository's string: its start, with the issue's link. The review pack holds all of it. */
  intentChars: 1_500,
  /** Each standards/areas/<area>.md body. */
  areaChars: 4_000,
  /** Each standards/stacks/<stack>.md body. */
  stackChars: 4_000,
  /** Each standards/hosts/<host>.md body. */
  hostChars: 4_000,
  /** A PR above this many changed lines is flagged. */
  prFlagLines: 400,
  /** Review rounds before what is left goes to the person: provisional, until the rounds the work takes are known. */
  reviewRounds: 10,
  /**
   * The kit's code (src/ and scripts/), in lines laid out as Prettier prints them at kitLineChars: O1's quota, set once
   * when an objective starts. A signal, not a wall: past it `kit-check` warns and `pr` flags the growth (design §20).
   */
  kitCodeLines: 4_901,
  /** Each line of that code, in characters: kitCodeLines counts lines, so joining them must not make room. */
  kitLineChars: 120,
} as const;
