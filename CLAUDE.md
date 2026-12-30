# What is of this plugin alone

Every project of a person uses this plugin. `.claude/rules/plugin.md` says how it is changed, as it does for each plugin of
theirs. What is below holds here alone.

- **The documents that a test holds**: the README names every module and skill, `docs/reference.md` every command, agent and
  key of the profile.
- **The checks of a round** run while the reviewers read, and the end finds them passed: the suite in Linux, in a container,
  and on this machine the tests of Windows alone (`*.windows.test.ts`). The script starts a Docker Desktop that is off.
  Where Docker does not run all the same, the whole suite runs on this machine.
- **The commands here run the installed version**, to which `honsha work clear` brings each merge: `node base/start.mjs cli <command>` runs
  the one that you are changing. A new key of the profile goes in this repository's own `honsha.json` once the version that
  knows it is merged and installed.
- **A form that other programs read** (`docs/programs.md`) changes only where it has to, and the title of the work says so, as that file asks.
- **A way past a guard** is no weakness by itself: `SECURITY.md` says what it is.

| To                                        | Run                                                |
| ----------------------------------------- | -------------------------------------------------- |
| Run the tests                             | `node --test`                                      |
| Run them in Linux, on what is committed   | `node dev/linux.ts`                                |
| Run on this machine the tests of Windows  | `node --test "**/*.windows.test.ts"`               |
| Install what checks the scripts           | `pnpm install --frozen-lockfile`                   |
| Check types, lint, unused code and format | `pnpm check`                                       |
| Try a checkout for a session              | `claude --plugin-dir <this folder>`                |
| Try what a session does with the plugin   | `pnpm evals --runs 1 --ablation none` (a paid run) |
