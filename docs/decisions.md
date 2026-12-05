# Decisions

Decisions and traps of this repository, one line each, newest last. Every session working on it receives this file; `verify` fails
when it no longer fits beside a full-size work item. The change that grows it, or core, makes room: it merges lines, or retires those
a standard states or a check enforces. The design is in `docs/design.md`.

- 2026-12-02: TypeScript run directly by Node ≥ 26.13 (type stripping), no runtime dependencies.
- 2026-12-02: Exit codes 0 ok, 1 failed or refused, 64 usage, 70 internal; never 2, which Claude Code reads from a hook as a block.
- 2026-12-02: Programs run without a shell (`run`, `runSync`; pnpm through `src/lib/pnpm.ts`); only command lines declared in `honsha.json` go through one (`runShell`).
- 2026-12-02: Command state lives in the worktree's git folder (`<git-dir>/honsha/`), never in the working tree.
- 2026-12-02: Path patterns use `src/lib/glob.ts`: `**` matches dot folders; a pattern without a slash matches at any depth.
- 2026-12-03: Installed from its own folder (a local marketplace), the kit is copied with `node_modules`, whose pnpm links fail on Windows (EPERM): move `node_modules` aside first. The copy is a snapshot: a change reaches sessions after a reinstall.
- 2026-12-03: Actions policies: the organisation's allows GitHub's own actions plus `pnpm/action-setup`, pinned to a full commit SHA; the repository's allows `pull_request_target` for `names.yml` alone, which public repositories block without one.
- 2026-12-04: The kit's rules allow `mcp__ccd_pr__set_monitor` (Auto-fix; cannot merge): auto mode refused it.
- 2026-12-05: A finding is a bug, a hole exploitable on a path that exists today, or a core violation in the diff; a threat needing a case never met is neither a finding nor an issue (principle 6).
- 2026-12-05: A core line that a check enforces leaves core, as a decision line does.
- 2026-12-05: The kit's rules reach the host with the plugin: `context` adds the missing ones to the user settings at each session's start, so a rule change is approved once in its PR; `host setup` keeps only trust (first install, sign-in, token renewal).
