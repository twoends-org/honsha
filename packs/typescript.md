# TypeScript

When: the project is written in TypeScript.

1. `strict` is on and stays on. No `any`: what comes from outside is `unknown`, and a check narrows it.
2. No assertion (`as`, `!`) to quiet the compiler: prove it with a check, or change the type. `as const` and
   `satisfies` are fine.
3. Alternatives are a union with a field that tells them apart, and a `switch` over it ends with a `never` check, so
   that a new case does not compile until it is handled.
4. A type describes a value that was validated. Data from outside is parsed when the program runs, by a schema or a
   guard written by hand, and never cast.
5. Prefer plain functions and types to a class, unless there is state with rules to guard.
6. `readonly` and `as const` for what does not change; an argument is not changed by the function that receives it.
7. Export only what another module needs, and by name, so that a thing has the same name everywhere.
8. `import type` for types. Where the code runs by type stripping, no syntax that needs a transformation: enums,
   namespaces, parameter properties.
9. A promise is awaited or handled, and none floats. Independent work goes through `Promise.all`; an `await` in a
   loop is for work whose order matters.
10. No `@ts-ignore`. `@ts-expect-error` with its reason, where a library's type is wrong.
11. Let inference work inside a function; write the types of what a module exports.
12. The type checker and the linter are among the project's checks, which `honsha verify` runs.
