// `honsha host` and `honsha host apply`: what the plugin wants of the repository's settings on its host, where they
// differ, and how the person puts them right. The words are the same for every host, whose module reads and writes.

import { dayOf } from "../../base/days.ts";
import { hostOf } from "../../base/host.ts";
import type { Asking, Host, NotDone, Rule, Setting, Settings, Unknown } from "../../base/module.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { slashes } from "../../base/text.ts";
import { lastSeen, recordSeen, type Seen } from "./host-seen.ts";
import { givenUp, unmergedLines } from "./settings.ts";

/** How long all that `honsha host apply` asks may take together: it writes each setting, and reads it again. */
const APPLY_SECONDS = 60;

/** A vulnerability that is found in what the project holds already comes with time, and no work brings it in. */
export const BETWEEN =
  "between two reviews of the upkeep nothing else tells of a vulnerability that is found in a dependency the project holds already";

interface Wanted {
  key: keyof Settings;
  setting: Setting | Rule;
  /** What it is, as a name. */
  name: string;
  /** What the project goes without where it is not so. */
  without: string;
}

/** How a setting stands: on the host now, or where the host hides it, as the person's last `honsha host apply` saw it. */
interface State {
  is: "yes" | "no" | NotDone;
  /** Of a rule that is there, whom it lets pass. */
  passing?: string[] | Unknown;
  /** The day that it was seen, where it is not read now. */
  day?: string;
}

/** What the plugin wants there: a pull request only where a module that is on takes every change in by one. */
export function wantedOf({ warnings }: Pick<Host, "warnings">, { profile }: Project, asked: Asking): Wanted[] {
  const branch = `\`${profile.defaultBranch}\``;
  const settings = asked.settings(profile.defaultBranch);
  const words: Record<keyof Settings, Pick<Wanted, "name" | "without">> = {
    squash: {
      name: "the merge by a squash alone, under the title of the pull request",
      without: `a merge can bring each commit of a branch into ${branch}, under any title`,
    },
    deletion: {
      name: "the deletion of a branch once its pull request is merged",
      without: "the branches of what is merged stay there",
    },
    history: {
      name: `the protection of ${branch} from being deleted or rewritten`,
      without: "nothing there stops a push that does either and that the guards here miss",
    },
    pullRequest: {
      name: `the rule that a change goes into ${branch} by a pull request alone`,
      without: "nothing there stops a push that the guards here miss",
    },
    warnings: { name: `the warnings of vulnerable dependencies (${warnings})`, without: BETWEEN },
  };
  const byPullRequest = modulesOn(profile).some(({ pullRequests }) => pullRequests === true);
  return (["squash", "deletion", "history", "pullRequest", "warnings"] as const)
    .filter((each) => each !== "pullRequest" || byPullRequest)
    .map((key) => ({ key, setting: settings[key], ...words[key] }));
}

/** The same without what the person gave up of the standard, which is said, and which no run sets on the host. */
function askedFor(host: Host, project: Project, asked: Asking, log: Log): Wanted[] {
  const given = givenUp(project);
  for (const line of unmergedLines(given)) log(line);
  return wantedOf(host, project, asked).filter(({ key, name }) => {
    if (!Object.hasOwn(given.off, key)) return true;
    log(`off      on ${host.label}: ${name}. The person gave it up (\`${key}\`): ${given.off[key]}`);
    return false;
  });
}

/** Whether the host keeps a thing from this account, and shows it to `whom`. */
const isKept = (said: State["is"] | State["passing"], whom: Unknown["shownTo"]): boolean =>
  typeof said === "object" && "shownTo" in said && said.shownTo === whom;

const isHidden = (said: State["is"] | State["passing"]): boolean => isKept(said, "administrators");

/** Whether the host shows some of it to whoever administers the repository alone, and nobody saw it here before. */
export const hides = ({ is, passing }: State): boolean => isHidden(is) || isHidden(passing);

/** Reads a setting, and whom it lets pass where it is a rule that is there. What the host hides is taken from `seen`. */
export function stateOf({ key, setting }: Pick<Wanted, "key" | "setting">, seen: Seen = {}): State {
  const is = setting.read();
  const before = seen[key];
  const isRule = "passing" in setting;
  if (before === undefined || !isRule) {
    if (isHidden(is) && before !== undefined) return { ...before, is: "yes" };
    return is === "yes" && isRule ? { is, passing: setting.passing() } : { is };
  }
  // Another run would see no more than that one did: it is not known, and asks nothing of the person.
  const saw = before.passing ?? {
    unknown: `the person's \`honsha host apply\` was not shown it on ${before.day} either`,
  };
  if (isHidden(is)) return { is: "yes", passing: saw, day: before.day };
  if (is !== "yes") return { is };
  const passing = setting.passing();
  // Who may change what is above the repository is shown a list that its administrator is not, and may have run it.
  const isSeen = isHidden(passing) || (isKept(passing, "others") && before.passing !== undefined);
  return isSeen ? { is, passing: saw, day: before.day } : { is, passing };
}

/** One setting in a line, after a word of the doctor's. */
export function settingLine(
  host: string,
  { name, without }: Pick<Wanted, "name" | "without">,
  { is, passing, day }: State,
): string {
  if (is === "yes") {
    const saw = day === undefined ? "" : `, as the person's \`honsha host apply\` saw on ${day}`;
    if (passing === undefined) return `ok       on ${host}: ${name}${saw}`;
    if (!Array.isArray(passing))
      return `unknown  whom ${host} lets pass ${name}, which is there: it could not be read (${passing.unknown})`;
    if (passing.length === 0) return `ok       on ${host}: ${name}. It lets nobody pass${saw}`;
    return `wrong    on ${host}: ${name}. It lets pass ${passing.join(", ")}${saw}. The person alone takes them out, in the repository's settings there`;
  }
  if (is === "no") return `missing  on ${host}: ${name}. Without it ${without}`;
  if ("refused" in is)
    return `missing  on ${host}: ${name}, which it does not offer to this repository (${is.refused}). Without it ${without}`;
  return `unknown  whether ${host} has ${name}: it could not be read (${is.unknown})`;
}

/**
 * The line that the person runs. `honsha` is on the PATH in a session alone; and Node.js is named by its whole path,
 * since cmd would take a `node` that the project's folder holds before the one of the PATH. PowerShell runs a quoted
 * name after `&` alone, which cmd refuses.
 */
export function applyLine(platform = process.platform, node = process.execPath): string {
  return `${platform === "win32" ? "& " : ""}"${slashes(node)}" "${slashes(PLUGIN_ROOT)}/base/start.mjs" cli host apply`;
}

/** The project and its host, or the error that says why there is nothing to ask. */
function known(folder: string, hostFor: typeof hostOf): { project: Project; host: Host } {
  const project = projectAt(folder);
  const host = hostFor(project.profile);
  if (host === null)
    throw new Error(
      `the plugin knows no settings of this repository's host (\`provider\` is "${project.profile.provider}"): the person sees to them there`,
    );
  return { project, host };
}

/** The line that says what is wrong with the record of what was seen, or none. */
export const problemLines = (problem: string | undefined): string[] =>
  problem === undefined ? [] : [`wrong    what was seen of the host's settings: ${problem}`];

/** Says where the settings differ from what the plugin wants, and changes nothing. */
export function showSettings(folder: string, log: Log, hostFor = hostOf): void {
  const { project, host } = known(folder, hostFor);
  const { seen, problem } = lastSeen(project);
  const states = askedFor(host, project, host.asked(project.root), log).map((wanted) => {
    const state = stateOf(wanted, seen);
    log(settingLine(host.label, wanted, state));
    return state;
  });
  for (const line of problemLines(problem)) log(line);
  const differ = states.filter(({ is }) => is === "no").length;
  const hidden = states.filter(hides).length;
  if (differ + hidden === 0) return;
  log("");
  if (differ > 0)
    log(
      `${differ === 1 ? "One of them" : `${differ} of them`} can be put right, by the person alone: no session does it.`,
    );
  if (hidden > 0)
    log(
      `The host shows ${hidden === 1 ? "one of them" : `${hidden} of them`} whole only to an administrator of the repository. The person runs the line below as that account, then goes back to the one that the sessions work as: what it sees is noted here for them, with its day.`,
    );
  log(
    `Give them this line, for a terminal of theirs${process.platform === "win32" ? " with PowerShell" : ""}, in ${slashes(project.root)}:`,
  );
  log(`  ${applyLine()}`);
}

/** Whether another run by this account, or by any that administers no more than the repository, would do or see no more. */
const isDone = ({ is, passing }: State): boolean =>
  is === "yes"
    ? passing === undefined || Array.isArray(passing) || isKept(passing, "others") || isKept(passing, "nobody")
    : typeof is === "object" && "refused" in is;

/** What the host answered to the write of a setting, or undefined where there was nothing to write. */
type Written = NotDone | null | undefined;

/** Says how a setting stands once all was written. Gives that, and whether nothing is left to look at. */
function sayPut(host: string, wanted: Wanted, why: Written, log: Log): { state: State; done: boolean } {
  const { name, without } = wanted;
  // Read again whatever the write said: one that was stopped at its limit may have been made.
  const state = stateOf(wanted);
  const after = state.is;
  if (why === undefined || after === "yes") {
    log(settingLine(host, { name: why === undefined ? name : `${name}, set now`, without }, state));
    return { state, done: isDone(state) };
  }
  if (why !== null && "refused" in why) {
    log(settingLine(host, wanted, { is: why }));
    return { state, done: true };
  }
  const said = why === null ? "it took the change" : `it did not say yes to the change: ${why.unknown}`;
  log(
    after === "no"
      ? `missing  on ${host}: ${name} (${said}${why === null ? ", and still says that it is not so" : ""}). Without it ${without}`
      : `unknown  whether ${host} has ${name} now (${said}, and it could not be read again: ${"refused" in after ? after.refused : after.unknown})`,
  );
  return { state, done: false };
}

/**
 * What was seen before, with what is seen on this day in its place. What this account is shown less of stays as it was; and
 * of a rule whose list the host shows to no administrator, that it is there is noted, so that the sessions do not ask for
 * a run again. Of a host that failed nothing is noted.
 */
function seenNow(before: Seen, states: [keyof Settings, State][], day: string): Seen {
  const seen = { ...before };
  for (const [key, { is, passing }] of states) {
    if (is === "no" || (is !== "yes" && "refused" in is)) delete seen[key];
    if (is !== "yes") continue;
    if (Array.isArray(passing)) seen[key] = { day, passing };
    // What the host answers to nobody is not what a run once saw: the rule is given another way since.
    else if (passing === undefined || isKept(passing, "nobody")) seen[key] = { day };
    else if (isKept(passing, "others") && seen[key]?.passing === undefined) seen[key] = { day };
  }
  return seen;
}

/**
 * Puts right each setting that differs. One that cannot be does not stop the next. It ends with an error where one
 * could not be read or set, and not for what the host does not offer to the repository: there nothing is left to try.
 * What it sees is noted for the sessions, whose account the host may not show it to.
 */
export function applySettings(folder: string, log: Log, hostFor = hostOf, today = dayOf(new Date())): void {
  const { project, host } = known(folder, hostFor);
  const wanted = askedFor(host, project, host.asked(project.root, APPLY_SECONDS), log);
  // All is written before any is said: a rule that is added can change how one that was there already stands. Each is read
  // again before the next is written, since that read waits until the host says what it took: two rules may go in one
  // place, and a write that started from what was there before would take the first out.
  const written = wanted.map(({ setting }): Written => {
    if (setting.read() !== "no") return undefined;
    const why = setting.write();
    setting.read();
    return why;
  });
  const puts = wanted.map((each, at) => ({ key: each.key, ...sayPut(host.label, each, written[at], log) }));
  const states = puts.map(({ key, state }): [keyof Settings, State] => [key, state]);
  for (const line of problemLines(recordSeen(project, seenNow(lastSeen(project).seen, states, today)))) log(line);
  const left = puts.filter(({ done }) => !done).length;
  if (left > 0) throw new Error(`${left} of ${wanted.length} settings could not be read or set: their lines say why`);
}
