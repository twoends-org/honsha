# Decisions

Decisions and traps of this repository, one line each, newest last. Every session working on it receives this file; `verify` fails
when it no longer fits the context budget. A line leaves once a standard states it or a check enforces it. The design is in
`docs/design.md`.

- 2026-12-02: TypeScript run directly by Node ≥ 26.13 (type stripping), no runtime dependencies.
- 2026-12-02: Each command is `src/commands/<name>.ts` exporting `summary` and `run`; the CLI loads it by name, so no shared registry.
- 2026-12-02: Exit codes 0 ok, 1 failed or refused, 64 usage, 70 internal; never 2, which Claude Code reads from a hook as a block.
- 2026-12-02: Programs run without a shell (`run`, `runSync`; pnpm through `src/lib/pnpm.ts`, on Windows pnpm's own JS entry with this Node); only command lines declared in `honsha.json` go through one (`runShell`).
- 2026-12-02: Command state lives in the worktree's git folder (`<git-dir>/honsha/`), never in the working tree.
- 2026-12-02: Path patterns use `src/lib/glob.ts`: `**` matches dot folders; a pattern without a slash matches at any depth.
- 2026-12-02: A command's helpers live in `src/commands/<name>/`; only `src/commands/<name>.ts` is a command.
- 2026-12-02: Secret scanner: Betterleaks 1.10.1, pinned by download URL and SHA-256.
- 2026-12-02: TypeScript import graph: dependency-cruiser 18.9.0 with typescript 6.0.3, through a pinned `pnpm dlx`; TypeScript 7.0 has no compiler API.
- 2026-12-02: `doctor`'s context probe runs on the default model: haiku answered NONE while the hook's output held the marker.
- 2026-12-03: Installed from its own folder (a local marketplace), the kit is copied with `node_modules`, whose pnpm links fail on Windows (EPERM): install with `node_modules` moved aside. The copy is a snapshot: a change reaches sessions after a reinstall.
- 2026-12-03: The kit's commits carry the agent's identity (repository-local git config, its noreply address).
- 2026-12-03: `HONSHA_NAMES` is the host's list as the agent sees it, as `pr` uses it; the person's login would match the org's name.
- 2026-12-03: Organisation actions policy: GitHub's own actions plus `pnpm/action-setup`, pinned to a full commit SHA.
- 2026-12-03: A repository Actions policy allows `pull_request_target` for `names.yml` alone; public repositories block it without one.
- 2026-12-03: No edit of a pull request's title or body has been seen to start a `names` run (5 with `gh pr edit`, none in policy insights), though GitHub documents `edited` for `pull_request_target`; cause unknown. A push starts one.
