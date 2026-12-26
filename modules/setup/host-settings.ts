// `honsha host` and `honsha host apply`: what the plugin wants of the repository's settings on its host, where they
// differ, and how the person puts them right. The words are the same for every host, whose module reads and writes.

import { hostOf } from "../../base/host.ts";
import type { Asking, Host, NotDone, Setting, Settings } from "../../base/module.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";

/** How long all that `honsha host apply` asks may take together: it writes each setting, and reads it again. */
const APPLY_SECONDS = 60;

/** A vulnerability that is found in what the project holds already comes with time, and no work brings it in. */
export const BETWEEN =
  "between two reviews of the upkeep nothing else tells of a vulnerability that is found in a dependency the project holds already";

/** A rule may name some that it does not hold, and a host does not say of a branch's rules which these are. */
const PASSED = "Whom a rule there lets pass is not seen";

interface Wanted {
  setting: Setting;
  /** What it is, as a name. */
  name: string;
  /** What the project goes without where it is not so. */
  without: string;
  /** What the host does not say of it where it is so. */
  unseen?: string;
}

/** What the plugin wants there: a pull request only where a module that is on takes every change in by one. */
export function wantedOf({ warnings }: Pick<Host, "warnings">, { profile }: Project, asked: Asking): Wanted[] {
  const branch = `\`${profile.defaultBranch}\``;
  const settings = asked.settings(profile.defaultBranch);
  const words: Record<keyof Settings, Omit<Wanted, "setting">> = {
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
      unseen: PASSED,
    },
    pullRequest: {
      name: `the rule that a change goes into ${branch} by a pull request alone`,
      without: "nothing there stops a push that the guards here miss",
      unseen: PASSED,
    },
    warnings: { name: `the warnings of vulnerable dependencies (${warnings})`, without: BETWEEN },
  };
  const byPullRequest = modulesOn(profile).some(({ pullRequests }) => pullRequests === true);
  return (["squash", "deletion", "history", "pullRequest", "warnings"] as const)
    .filter((each) => each !== "pullRequest" || byPullRequest)
    .map((each) => ({ setting: settings[each], ...words[each] }));
}

/** One setting in a line, after a word of the doctor's. */
export function settingLine(
  host: string,
  { name, without, unseen }: Omit<Wanted, "setting">,
  is: "yes" | "no" | NotDone,
) {
  if (is === "yes") return `ok       on ${host}: ${name}${unseen === undefined ? "" : `. ${unseen}`}`;
  if (is === "no") return `missing  on ${host}: ${name}. Without it ${without}`;
  if ("refused" in is)
    return `missing  on ${host}: ${name}, which it does not offer to this repository (${is.refused}). Without it ${without}`;
  return `unknown  whether ${host} has ${name}: it could not be read (${is.unknown})`;
}

const slashed = (path: string): string => path.replaceAll("\\", "/");

/**
 * The line that the person runs. `honsha` is on the PATH in a session alone; and Node.js is named by its whole path,
 * since cmd would take a `node` that the project's folder holds before the one of the PATH. PowerShell runs a quoted
 * name after `&` alone, which cmd refuses.
 */
export function applyLine(platform = process.platform, node = process.execPath): string {
  return `${platform === "win32" ? "& " : ""}"${slashed(node)}" "${slashed(PLUGIN_ROOT)}/base/start.mjs" cli host apply`;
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

/** Says where the settings differ from what the plugin wants, and changes nothing. */
export function showSettings(folder: string, log: Log, hostFor = hostOf): void {
  const { project, host } = known(folder, hostFor);
  let differ = 0;
  for (const wanted of wantedOf(host, project, host.asked(project.root))) {
    const is = wanted.setting.read();
    if (is === "no") differ += 1;
    log(settingLine(host.label, wanted, is));
  }
  if (differ === 0) return;
  log("");
  log(
    `${differ === 1 ? "One of them" : `${differ} of them`} can be put right, by the person alone: no session does it.`,
  );
  log(
    `Give them this line, for a terminal of theirs${process.platform === "win32" ? " with PowerShell" : ""}, in ${slashed(project.root)}:`,
  );
  log(`  ${applyLine()}`);
}

/** Puts one setting right and says how it stands then. Gives whether nothing is left to look at. */
function put(host: string, wanted: Wanted, log: Log): boolean {
  const { setting, name, without } = wanted;
  const before = setting.read();
  if (before !== "no") {
    log(settingLine(host, wanted, before));
    return before === "yes" || "refused" in before;
  }
  const why = setting.write();
  // Read again whatever the write said: one that was stopped at its limit may have been made.
  const after = setting.read();
  if (after === "yes") {
    log(`ok       on ${host}: ${name}, set now`);
    return true;
  }
  if (why !== null && "refused" in why) {
    log(settingLine(host, wanted, why));
    return true;
  }
  const said = why === null ? "it took the change" : `it did not say yes to the change: ${why.unknown}`;
  log(
    after === "no"
      ? `missing  on ${host}: ${name} (${said}${why === null ? ", and still says that it is not so" : ""}). Without it ${without}`
      : `unknown  whether ${host} has ${name} now (${said}, and it could not be read again: ${"refused" in after ? after.refused : after.unknown})`,
  );
  return false;
}

/**
 * Puts right each setting that differs. One that cannot be does not stop the next. It ends with an error where one
 * could not be read or set, and not for what the host does not offer to the repository: there nothing is left to try.
 */
export function applySettings(folder: string, log: Log, hostFor = hostOf): void {
  const { project, host } = known(folder, hostFor);
  const wanted = wantedOf(host, project, host.asked(project.root, APPLY_SECONDS));
  const left = wanted.filter((each) => !put(host.label, each, log)).length;
  if (left > 0) throw new Error(`${left} of ${wanted.length} settings could not be read or set: their lines say why`);
}
