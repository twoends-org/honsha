// Who can read the repository, as its host or the profile says it, and what follows for what is written in it.

import { git } from "./git.ts";
import { hostOf } from "./host.ts";
import type { Said } from "./module.ts";
import type { Project } from "./project.ts";

/**
 * What the host said of who can read the repository, as a round and an assessment keep it: anyone, not everyone, or
 * that it could not be asked. Why it could not is said once, where it is asked, and is not kept. `unsaid` is of a
 * host that the plugin does not know, where the profile does not say it either.
 */
export type ReadersKept = "anyone" | "some" | "unknown" | "unsaid";

export const isReadersKept = (value: unknown): value is ReadersKept =>
  value === "anyone" || value === "some" || value === "unknown" || value === "unsaid";

/**
 * Why what a security reviewer or assessor found is committed as its count alone, and kept whole on the machine, in
 * words that follow `since`; null where it is committed whole. It is held where the profile says that anyone can read
 * the repository, and where the host was asked and did not answer that not everyone can: what is not known is taken as
 * if anyone could. `readers` is what a record keeps, and nothing where the host was not asked.
 */
export function heldBecause(saidPublic: boolean | null, readers: ReadersKept | undefined): string | null {
  if (saidPublic) return "anyone can read this repository (`public` in `honsha.json`)";
  if (readers === "anyone") return "anyone can read this repository on its host, which the profile does not say";
  if (readers === "unknown") {
    return "the repository's host could not be asked who can read it, and what is not known is taken as if anyone could";
  }
  if (readers === "unsaid") {
    return "the profile does not say whether anyone can read this repository (`public`), and what is not known is taken as if anyone could";
  }
  return null;
}

/** What the host said of who can read the repository. */
export type Readers = Said<"anyone" | "some">;

/** Asks the host that a project's profile names, where the plugin knows it, who can read the repository. */
export const askReaders = ({ root, profile }: Project): Readers | undefined => hostOf(profile)?.asked(root).readers();

/**
 * Who can read the project's repository, where what a security reviewer or assessor finds hangs on it: the host's
 * answer, `unsaid` on one that the plugin does not know where the profile leaves it out, and nothing where the profile
 * settles it or nobody else has the repository. A profile that names no host, as one written before the repository had
 * an origin, settles nothing.
 */
export function readersFor(project: Project, ask = askReaders): Readers | "unsaid" | undefined {
  const { root, profile } = project;
  if (profile.public === true) return undefined;
  if (hostOf(profile) !== null) return ask(project);
  const elsewhere = profile.provider !== "none" || git(root, "remote", "get-url", "origin") !== null;
  return elsewhere && profile.public === null ? "unsaid" : undefined;
}

/** The warning where the profile of a repository on another host does not say who reads it. */
export const UNSAID =
  "warning  the profile does not say whether anyone can read this repository, and the plugin does not know its host. The person says it: `public`, true or false";

/** The host's answer as a record keeps it: why it could not be asked is said once, and not kept. */
export const keptReaders = (readers: Readers | "unsaid"): ReadersKept =>
  typeof readers === "string" ? readers : "unknown";

/**
 * The opening of the warning where the host could not be asked who reads the repository; what follows says what is
 * then committed as its count alone.
 */
export const unknownReaders = (why: string): string =>
  `warning  whether anyone can read the repository on its host is not known: it could not be read (${why}). What is not known is taken as if anyone could`;

/**
 * What a repository that anyone can read asks of its profile: where `public` is not said there, what a security
 * reviewer or assessor finds is committed for everyone to read.
 */
export const NOT_SAID_PUBLIC =
  "anyone can read the repository on its host, and the profile does not say so: what a security reviewer or assessor " +
  'finds and nobody corrects would be committed for everyone to read. The person sets `"public": true` in the profile, as a change of the project';
