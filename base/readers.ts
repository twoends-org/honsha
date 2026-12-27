// Who can read the repository, as its host or the profile says it, and what follows for what is written in it.

import { git } from "./git.ts";
import { hostOf } from "./host.ts";
import type { Said } from "./module.ts";
import type { Project } from "./project.ts";

/**
 * What a round and an assessment keep of the host's answer. `unknown`: it could not be asked. `unsaid`: the plugin does
 * not know the host, and the profile does not say it either.
 */
export type ReadersKept = "anyone" | "some" | "unknown" | "unsaid";

export const isReadersKept = (value: unknown): value is ReadersKept =>
  value === "anyone" || value === "some" || value === "unknown" || value === "unsaid";

/**
 * Why what a security reviewer or assessor found is committed as its count alone, in words that follow `since`, or null
 * where it is committed whole. What is not known is taken as if anyone could read the repository; `readers` is
 * undefined where the host was not asked.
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

export type Readers = Said<"anyone" | "some">;

export const askReaders = ({ root, profile }: Project): Readers | undefined => hostOf(profile)?.asked(root).readers();

/**
 * Undefined where the profile settles it, or where nobody else has the repository. A profile that names no host settles
 * nothing: it may be older than the repository's origin.
 */
export function readersFor(project: Project, ask = askReaders): Readers | "unsaid" | undefined {
  const { root, profile } = project;
  if (profile.public === true) return undefined;
  if (hostOf(profile) !== null) return ask(project);
  const elsewhere = profile.provider !== "none" || git(root, "remote", "get-url", "origin") !== null;
  return elsewhere && profile.public === null ? "unsaid" : undefined;
}

export const UNSAID =
  "warning  the profile does not say whether anyone can read this repository, and the plugin does not know its host. The person says it: `public`, true or false";

export const keptReaders = (readers: Readers | "unsaid"): ReadersKept =>
  typeof readers === "string" ? readers : "unknown";

/** Only opens the warning: the caller goes on with what is then committed as its count alone. */
export const unknownReaders = (why: string): string =>
  `warning  whether anyone can read the repository on its host is not known: it could not be read (${why}). What is not known is taken as if anyone could`;

export const NOT_SAID_PUBLIC =
  "anyone can read the repository on its host, and the profile does not say so: what a security reviewer or assessor " +
  'finds and nobody corrects would be committed for everyone to read. The person sets `"public": true` in the profile, as a change of the project';
