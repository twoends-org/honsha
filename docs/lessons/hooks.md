# Lessons: hooks

## 2026-12-12, 0015-checked-records-and-hook-input

- Symptom: a test that gave a hook an input it cannot read saw the guard refuse, though the test made no project: the hook ran in this repository, which has joined.
- Cause: such a hook judges by the folder it runs in, which spawnSync without cwd makes the tests' own, this repository.
- Do: give every hook that a test starts a folder of its own with cwd, wherever the input names no folder or cannot be read.
