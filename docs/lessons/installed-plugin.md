# Lessons: installed-plugin

## 2026-12-24

- Symptom: In the plugin's own repository, honsha review passed the gates in their old order and old words after a change of both, and a live trial of a change showed the plugin as it was before it.
- Cause: The honsha on the path is the installed plugin, from Claude Code's plugin cache, and not the scripts of the working folder: the version that a change makes does not judge it.
- Do: Try a changed command with node <working folder>/base/start.mjs cli <command>, a live trial of it in a temporary repository with a home of its own; leave the review and the close to the installed honsha.

## 2026-12-24

- Symptom: Neither the start context nor honsha doctor said which version of the plugin ran, and the manifest names no version: each commit is one.
- Cause: Claude Code installs a copy with no .git, in a folder named by the commit's first 12 hex digits, ~/.claude/plugins/cache/<marketplace>/<plugin>/<12 hex digits>; git, asked there, would give the commit of a repository that holds the folder.
- Do: Read the commit that runs in the first line of honsha doctor under "On this machine:": it takes the folder's name, or git only where the folder holds its own .git, and says unknown otherwise.

## 2026-12-24

- Symptom: a new key of the profile, put in this repository's own honsha.json by the change that brings it in, would have stopped every command and the start context of its sessions.
- Cause: the sessions here run the installed plugin, a commit of main, which refuses a key that it does not know until the change is merged and the plugin updated.
- Do: leave honsha.json without the key in the change that brings it in, where its default serves; set it once that change is merged and installed.
