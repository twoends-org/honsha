// Who can read the repository, as its host or the profile says it, and what follows for what is written in it.

import { git } from "./git.ts";
import { hostOf } from "./host.ts";
import type { Host, Said } from "./module.ts";
import { guardedIn } from "./profile.ts";
import { mergedProfile, type Project } from "./project.ts";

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
 * undefined where `readersFor` gives it so.
 */
export function heldBecause(saidPublic: boolean | null, readers: ReadersKept | undefined): string | null {
  if (saidPublic) return "anyone can read this repository (`public` in `honsha.json`, or in the one merged before it)";
  if (readers === "anyone") return "anyone can read this repository on its host, which the profile does not say";
  if (readers === "unknown") {
    return "the repository's host could not be asked who can read it, and what is not known is taken as if anyone could";
  }
  if (readers === "unsaid") {
    return "the profile here and a merged one do not both say whether anyone can read this repository (`public`), and what is not known is taken as if anyone could";
  }
  return null;
}

export type Readers = Said<"anyone" | "some">;

/** The one that the merged profile names comes first: a branch that names another is held to it until it is merged. */
function hostToAsk({ root, profile }: Project): Host | null {
  const merged = mergedProfile(root, profile.defaultBranch);
  const provider = merged === null ? null : (guardedIn(merged)?.provider ?? null);
  return (provider === null ? null : hostOf({ provider })) ?? hostOf(profile);
}

export const askReaders = (project: Project): Readers | undefined => hostToAsk(project)?.asked(project.root).readers();

/**
 * Whether git answers for a remote called `origin`. It does for one that only its old files describe too, and for one of
 * which the repository sets a key and no address.
 */
export const hasOrigin = (root: string): boolean => git(root, "remote", "get-url", "origin") !== null;

/**
 * Whether any configuration that git reads here gives a remote an address, by whatever name: `git remote` alone also
 * names one that has none. Where git does not say, there is one: `git config` ends with an error where it finds nothing
 * too, so `git remote` tells the two apart.
 */
export const hasRemoteAddress = (root: string): boolean =>
  git(root, "remote") === null ||
  git(root, "config", "--name-only", "--get-regexp", "^remote\\..*\\.(push)?url$") !== null;

/**
 * Undefined where the profile says that anyone can read the repository, or where the plugin knows no host to ask and the
 * repository counts as private. It counts so where both profiles say that not everyone can read it, or where the profile
 * names no host and there is neither an `origin` nor the address of another remote: a profile may be older than these.
 */
export function readersFor(project: Project, ask = askReaders): Readers | "unsaid" | undefined {
  const { root, profile } = project;
  if (profile.public === true) return undefined;
  if (hostToAsk(project) !== null) return ask(project);
  const elsewhere = profile.provider !== "none" || hasOrigin(root) || hasRemoteAddress(root);
  return elsewhere && profile.public === null ? "unsaid" : undefined;
}

export const UNSAID =
  "warning  the profile here and a merged one do not both say whether anyone can read this repository, and the plugin does not know its host. The person says it, `public` true or false, and has that merged";

export const keptReaders = (readers: Readers | "unsaid"): ReadersKept =>
  typeof readers === "string" ? readers : "unknown";

/** Only opens the warning: the caller goes on with what is then committed as its count alone. */
export const unknownReaders = (why: string): string =>
  `warning  whether anyone can read the repository on its host is not known: it could not be read (${why}). What is not known is taken as if anyone could`;

export const NOT_SAID_PUBLIC =
  "anyone can read the repository on its host, and the profile does not say so: what a security reviewer or assessor " +
  'finds and nobody corrects would be committed for everyone to read. The person sets `"public": true` in the profile, as a change of the project';
