// What `honsha init` and `honsha doctor` say alike of a git hook that the plugin did not put in its place.

import { hookTemplate, ownHookName } from "../../base/git-hooks.ts";
import { shownName, slashes } from "../../base/text.ts";

/** What the lines of `foreign-unmoved` say of the hook, the doctor's and `honsha init`'s alike. */
export const unmoved = (name: string): string =>
  `what stands under the name ${name} in the repository's hooks folder cannot be read or moved, or is no file, so ` +
  "the plugin cannot place its hook there whatever the person chooses";

/** What the lines of `unplaced` say, the doctor's and `honsha init`'s alike. */
export const UNPLACED = "the repository's hooks folder refuses a new file, so the plugin cannot place its hook there";

/** What the lines of `old-held` say, the doctor's and `honsha init`'s alike. */
export const OLD_HELD =
  "the copy of it in the repository's hooks folder is not the plugin's text of today, and cannot be renewed: another " +
  "program holds it, or the folder refuses a new file. It stays as it is";

/**
 * What `honsha init` and `honsha doctor` say alike of a repository where git looks for its hooks elsewhere than in
 * its own folder. `where` is that place, as `core.hooksPath` names it, empty where the value is: it is shown as a name
 * is shown, on one line whatever it holds.
 */
export function elsewhereWords(name: string, where: string): { folder: string; none: string; own: string } {
  const folder = `\`${shownName(where)}\` (\`core.hooksPath\`)`;
  const looks =
    where === ""
      ? "`core.hooksPath` is empty, so git looks for the hooks nowhere, and"
      : `git looks for the hooks in ${folder}, where the plugin writes nothing, and`;
  const t = slashes(hookTemplate(name));
  const runnable =
    "as a file that can be run (where git tracks it, `git update-index --chmod=+x`, with its path, has it so in every clone)";
  const unset = "where `git config --show-origin core.hooksPath` says that it is set, and the plugin places its own";
  return {
    folder,
    none: `${looks} no ${name} hook is there. The person ${
      where === ""
        ? `takes that key away ${unset}`
        : `copies \`${t}\` into that folder as \`${name}\`, ${runnable}; or, where that is no folder of hooks, takes the key away ${unset}`
    }`,
    own: `${looks} what is there as ${name} is not the plugin's text of today in a file that git runs, or cannot be read. The person copies \`${t}\` over it, ${runnable}, with a hook of their own renamed \`${ownHookName(name)}\`, which it runs after itself; or leaves theirs, where it runs the plugin's`,
  };
}
