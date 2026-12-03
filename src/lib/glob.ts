// Path patterns for areas and stacks.
//
// The rules, on POSIX paths relative to the repository root:
// - `*` matches any characters within one segment, `?` one character, `{a,b}` either alternative;
// - `**` as a whole segment matches zero or more segments;
// - dot files and dot folders match like any other (unlike Node's path.matchesGlob, where `**/*.yml`
//   misses `.github/workflows/ci.yml`);
// - a pattern without a slash matches at any depth (`*.pem` is `**/*.pem`); a leading slash anchors it to
//   the root (`/package.json`).

const cache = new Map<string, RegExp>();

export function globToRegExp(glob: string): RegExp {
  const cached = cache.get(glob);
  if (cached) return cached;
  if (glob === "") throw new Error("empty path pattern");
  const anchored = glob.startsWith("/") ? glob.slice(1) : glob.includes("/") ? glob : `**/${glob}`;
  const segments = anchored.split("/");
  let source = "^";
  segments.forEach((segment, index) => {
    const last = index === segments.length - 1;
    if (segment === "**") {
      source += last ? ".*" : "(?:[^/]+/)*";
    } else {
      source += segmentToRegExp(segment, glob) + (last ? "" : "/");
    }
  });
  const regExp = new RegExp(`${source}$`);
  cache.set(glob, regExp);
  return regExp;
}

export function matchGlob(posixPath: string, glob: string): boolean {
  return globToRegExp(glob).test(posixPath);
}

export function matchAny(posixPath: string, globs: readonly string[]): boolean {
  return globs.some((glob) => matchGlob(posixPath, glob));
}

function segmentToRegExp(segment: string, glob: string): string {
  let out = "";
  for (let i = 0; i < segment.length; i++) {
    const char = segment.charAt(i);
    if (char === "*") {
      out += "[^/]*";
    } else if (char === "?") {
      out += "[^/]";
    } else if (char === "{") {
      const close = segment.indexOf("}", i);
      if (close === -1) throw new Error(`unclosed { in path pattern: ${glob}`);
      const options = segment.slice(i + 1, close).split(",");
      if (options.some((option) => option.includes("{"))) throw new Error(`nested { in path pattern: ${glob}`);
      out += `(?:${options.map((option) => segmentToRegExp(option, glob)).join("|")})`;
      i = close;
    } else if (char === "}") {
      throw new Error(`unopened } in path pattern: ${glob}`);
    } else {
      out += char.replace(/[.+^$()|[\]\\]/g, "\\$&");
    }
  }
  return out;
}
