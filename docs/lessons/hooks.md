# Lessons: hooks

## 2026-12-12, 0015-checked-records-and-hook-input

- Symptom: a test that gave a hook an input it cannot read saw the guard refuse, though the test made no project: the hook ran in this repository, which has joined.
- Cause: spawnSync without cwd starts the hook in the folder the tests run in, this plugin's own repository, and a hook that cannot read its input judges by the folder that it runs in.
- Do: give every hook that a test starts a folder of its own with cwd, a temporary repository or folder, wherever the input names no folder or cannot be read.
