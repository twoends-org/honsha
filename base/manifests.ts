// The files of dependencies by their names, in any ecosystem: the one list for the scans and for the security review.

import { folded } from "./text.ts";

const LOCKFILES = [
  // JavaScript
  "package-lock\\.json|npm-shrinkwrap\\.json|pnpm-lock\\.yaml|yarn\\.lock|bun\\.lockb?|deno\\.lock",
  // Python
  "Pipfile\\.lock|poetry\\.lock|pdm\\.lock|uv\\.lock|pylock\\.toml",
  // Java and Kotlin
  "(buildscript-)?gradle\\.lockfile|verification-metadata\\.xml",
  // .NET
  "packages\\.lock\\.json|[^/]*deps\\.json|paket\\.lock|project\\.assets\\.json",
  // Go, Rust, Ruby, PHP, Swift and Objective-C
  "go\\.sum|vendor/modules\\.txt|Cargo\\.lock|Gemfile\\.lock|gems\\.locked|composer\\.lock",
  "Package\\.resolved|Podfile\\.lock",
  // Elixir, Dart, C and C++, R, Haskell
  "mix\\.lock|pubspec\\.lock|package_config\\.json|conan\\.lock|renv\\.lock|cabal\\.project\\.freeze|stack\\.yaml\\.lock",
  // Julia, Gleam
  "Manifest\\.toml|manifest\\.toml",
  // The one that a project writes for OSV-Scanner itself
  "osv-scanner-custom\\.json",
];

/**
 * With the package manager's own settings, which choose where packages come from, and pnpm's hooks, which can write a
 * package's dependencies again.
 */
const MANIFESTS = [
  // JavaScript
  "package\\.json|pnpm-workspace\\.yaml|\\.npmrc|\\.yarnrc[^/]*|\\.pnpmfile\\.[cm]js|deno\\.jsonc?|bunfig\\.toml",
  // Python
  "requirements[^/]*\\.txt|pyproject\\.toml|setup\\.(py|cfg)|Pipfile|uv\\.toml|poetry\\.toml|pip\\.(conf|ini)|\\.pypirc",
  // Java and Kotlin
  "pom\\.xml|(build|settings)\\.gradle(\\.kts)?|libs\\.versions\\.toml|gradle-wrapper\\.properties",
  // .NET
  "[^/]*\\.(cs|fs|vb)proj|Directory\\.(Packages|Build)\\.props|packages\\.config|[Nn]u[Gg]et\\.[Cc]onfig",
  "paket\\.dependencies",
  // Go, Rust, Ruby, PHP, Swift and Objective-C
  "go\\.(mod|work)|Cargo\\.toml|\\.cargo/config(\\.toml)?|Gemfile|gems\\.rb|[^/]*\\.gemspec|\\.bundle/config",
  "composer\\.json|Package\\.swift|Podfile|Cartfile",
  // Elixir, Dart, C and C++, Haskell
  "mix\\.exs|pubspec\\.yaml|conanfile\\.(txt|py)|cabal\\.project|stack\\.yaml",
  // Julia, Gleam, Lua, Nim
  "Project\\.toml|gleam\\.toml|[^/]*\\.rockspec|[^/]*\\.nimble",
];

const ofNames = (names: string[]): RegExp => new RegExp(`(^|/)(${names.join("|")})$`);

/**
 * What OSV-Scanner's documentation, and that of the library by which it reads, name as a lockfile or a manifest, and
 * `deno.lock`. A change of one has the dependencies scanned, and is read for security.
 */
export const DEPENDENCY_FILE = ofNames([...LOCKFILES, ...MANIFESTS]);

/** On a disk that tells no capitals apart, `Package.json` is the file that the package manager reads. */
const inAnyCapitals = (names: RegExp): RegExp => new RegExp(names, "i");

const ANY_LOCKFILE = inAnyCapitals(ofNames(LOCKFILES));
const ANY_DEPENDENCY_FILE = inAnyCapitals(DEPENDENCY_FILE);

export const isLockfile = (path: string): boolean => ANY_LOCKFILE.test(folded(path));

export const isDependencyFile = (path: string): boolean => ANY_DEPENDENCY_FILE.test(folded(path));

/** OSV-Scanner knows a file by its usual name alone, and passes over one written otherwise without a word. */
export const isPassedOver = (path: string): boolean => isDependencyFile(path) && !DEPENDENCY_FILE.test(path);
