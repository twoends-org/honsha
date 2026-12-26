// The files of dependencies by their names, in any ecosystem: the one list for the scans and for the security review.

/** The lockfiles by name, in any ecosystem: the files that hold the versions which a package manager chose. */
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

/** The manifests, and the package manager's own settings, which choose where its packages come from. */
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
 * The files that decide what an install brings in, by name and in any ecosystem: manifests, lockfiles, the package
 * manager's own settings, and pnpm's hooks, which can write a package's dependencies and the settings again. A work
 * that changes one has the project's dependencies scanned, and is read for security: this is the one list for both.
 * It holds what OSV-Scanner's documentation, and that of the library by which it reads, name as a lockfile or a
 * manifest, and `deno.lock`; a test has the names.
 */
export const DEPENDENCY_FILE = ofNames([...LOCKFILES, ...MANIFESTS]);

const LOCKFILE = ofNames(LOCKFILES);

/** Whether a file has the name of a lockfile. */
export const isLockfile = (file: string): boolean => LOCKFILE.test(file);

/** Whether a path is a file that names the project's dependencies. */
export function isDependencyFile(path: string): boolean {
  return DEPENDENCY_FILE.test(path);
}
