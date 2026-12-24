# Lessons: hooks

## 2026-12-24

- Symptom: a test that gave a hook an input it cannot read saw the guard refuse, though the test made no project: the hook ran in this repository, which has joined.
- Cause: such a hook judges by the folder it runs in, which spawnSync without cwd makes the tests' own, this repository.
- Do: give every hook that a test starts a folder of its own with cwd, wherever the input names no folder or cannot be read.

## 2026-12-24

- Symptom: once findProjectRoot stopped its climb at the first .git, a .git that a shell line made inside a project's own git folder would end the climb there and let the edit tools write in that folder.
- Cause: to a climb that stops on a marker, git's own folder is a folder like any other, and nothing keeps a line from making the marker inside it.
- Do: judge a file under a folder .git from the folder that holds the first one, as base/hook-edit.ts does; a climb that stops on a marker is tested with the marker made inside git's own folder too.

## 2026-12-24

- Symptom: a shell guard that asked git for the branch in the session's folder ended with an error, and let the line through, where that folder was gone.
- Cause: git() in base/git.ts starts git with the folder as its working directory, and a spawn in a folder that is not there throws, where a question that git answers no gives null.
- Do: in a hook, start git in a folder that is there, the project's root, and send it elsewhere with -C, as the shell hook asks for the branch; ask git nothing in a folder that may be gone.

## 2026-12-24

- Symptom: honsha init --hooks replace took the person's hook away and then could not write the plugin's, and an old copy that another program held open made a session's start throw.
- Cause: a hook was replaced by removing the old file and writing the new one in its place, two steps of which the second can fail after the first did, and neither was guarded.
- Do: write the new text beside the hook under a name of its own and rename it over the hook, as put in base/git-hooks.ts does; move the person's hook only once the plugin's is written, and give a state where the disk refuses a step.
