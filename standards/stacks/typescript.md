# TypeScript

(tool) marks what `verify` enforces; the rest is the reviewer's, on the diff.

## Runtime: Node.js ≥ 26, running `.ts` by type stripping
- No build step, so only erasable syntax: no `enum`, no `namespace` with code, no parameter properties, no `import x = require()` (tool).
- A type-only import says so (`import type`, `import { type X }`): Node keeps every other import and fails at run time (tool).
- ES modules only: `"type": "module"` (tool); relative imports end in `.ts`.
- Trap: Node ignores tsconfig (no `paths`) and refuses `.ts` under `node_modules`: a package publishes JavaScript.

## Package manager: pnpm
- `pnpm-lock.yaml` is committed; CI installs with `--frozen-lockfile`. Dev tools are pinned exactly.
- `minimumReleaseAge: 10080` in `pnpm-workspace.yaml` (tool). Trap: the value is in minutes, not days.
- A security fix younger than that goes in `minimumReleaseAgeExclude` as `<pkg>@<exact version>`, with the advisory, in the same PR.
- A tool not in `package.json` runs as `pnpm dlx --package <pkg>@<exact>`, never `npx`. Trap: outside the project dlx skips the release age: pass `--config.minimumReleaseAge=10080`.

## Type checker: TypeScript 7.0.2 (`tsc`, native)
- `typescript` pinned exactly; `tsc --noEmit` covers code and tests.
- `tsconfig.json` sets `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly` and `verbatimModuleSyntax` (tool). It sets them itself, not through `extends`: `verify` reads that file only.
- A compiler error is silenced only by `// @ts-expect-error <reason>`; never `@ts-ignore` or `@ts-nocheck` (tool).
- Trap: 7.0 ships no compiler API. A tool that imports `typescript` (typescript-eslint, TypeDoc, dependency-cruiser) breaks or quietly degrades: it runs through `pnpm dlx` with its own `typescript@6.0.3`.
- Trap: options 6.0 deprecated are errors (`baseUrl`, `moduleResolution: node10`, `target: es5`); `types` defaults to `[]`, so list `["node"]`.

## Linter: Oxlint 1.95.0 with oxlint-tsgolint 7.0.2008
- Why: type-aware rules without the compiler API; tsgolint embeds TypeScript 7.0, as `tsc`. Not Biome: its type rules are nursery, on promises only. Not ESLint: typescript-eslint needs TypeScript < 6.1.
- The config is the kit's (`rulesets/typescript/oxlintrc.jsonc`), run by `verify` on changed files. A project keeps no lint config and does not depend on oxlint, oxlint-tsgolint or tsrs.
- Enforced (tool): every promise awaited or `void`ed; only `Error`s thrown; no `any`, `!` or unchecked `as`; `??` for absence, no truthiness test of a string or number; exhaustive `switch`; exported functions typed; no import cycle or `eval`; complexity ≤ 20, depth ≤ 4, ≤ 4 parameters.
- A suppression is `// oxlint-disable-next-line <rule> -- <reason>`. The lint fails one without a rule or unused; a file-wide disable or a missing reason is the reviewer's to refuse.
- Trap: a tsconfig that fails to load (a missing `types` package, a removed option) gives one `tsconfig-error` and hides every type-aware finding: fix it, then expect more.
- Trap: an unsafe-* finding on an `error` type means missing type packages: `pnpm install`.
- Trap: type-aware and nursery rules are outside Oxlint's semver. Upgrade oxlint and tsgolint together, as a change of its own.

## Tests: node:test
- `node --test` with `node:assert/strict`, files `*.test.ts`; no runner dependency.
- Trap: the runner strips types and checks nothing; tests pass only with `tsc` too.
- Trap: quote the glob (`"test/**/*.test.ts"`) so Node expands it, not the shell.

## Unused code
- Unused locals, parameters and imports: the lint (tool).
- Unused exports and files: no tool yet. A change that removes an export's last use removes the export.

## Import graph, for the review's blast radius
- dependency-cruiser 18.9.0 with typescript 6.0.3 through pinned `pnpm dlx`, with `tsPreCompilationDeps: true`, which keeps `import type` edges.
- Trap: with TypeScript 7.0 it runs but loses tsconfig aliases: its `typescript` is 6.0.x or ≥ 7.1.

## Sources

- https://nodejs.org/api/typescript.html
- https://pnpm.io/settings/dependency-resolution
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- https://oxc.rs/docs/guide/usage/linter/type-aware.html
- https://oxc.rs/docs/guide/usage/linter/versioning.html
- https://github.com/oxc-project/tsgolint
- https://biomejs.dev/linter/rules/no-floating-promises/
- https://typescript-eslint.io/users/dependency-versions/
- https://nodejs.org/api/test.html
- https://github.com/sverweij/dependency-cruiser
