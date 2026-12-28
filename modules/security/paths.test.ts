import assert from "node:assert/strict";
import { test } from "node:test";
import { shownName } from "../../base/text.ts";
import { sensitiveReasons } from "./paths.ts";

test("a path shows a sensitive change by a whole word of it", () => {
  const sensitive = [
    "src/auth/login.ts",
    "lib/session-store.js",
    "app/user_permissions.py",
    ".env.local",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "package.json",
    "api/pnpm-lock.yaml",
    "pom.xml",
    "service/build.gradle.kts",
    "worker/uv.lock",
    "db/migrations/0003_users.sql",
    "hooks/hooks.json",
    ".husky/pre-commit",
    ".claude/settings.json",
    "packages/one/.claude/settings.json",
    ".mcp.json",
    "packages/one/.mcp.json",
    "CLAUDE.md",
    "CLAUDE.local.md",
    "packages/one/AGENTS.md",
    "skills/deploy/SKILL.md",
    ".claude-plugin/plugin.json",
    "honsha.json",
    "CODEOWNERS",
    ".gitmodules",
    // What chooses where the packages come from.
    "bunfig.toml",
    ".cargo/config.toml",
    "tools/pip.conf",
  ];
  for (const path of sensitive) assert.equal(sensitiveReasons([path], []).length, 1, path);
});

test("a link or a file that bears the name of a sensitive folder is as sensitive, in any capitals", () => {
  const folders = [".claude", ".claude-plugin", "hooks", ".husky", ".githooks", ".github", "deploy", "db/migrations"];
  for (const path of [...folders, "packages/one/.claude", "Hooks"])
    assert.equal(sensitiveReasons([path], []).length, 1, path);
  for (const path of ["src/hooks", "src/a.claude", "hooks.md", "deployed"])
    assert.deepEqual(sensitiveReasons([path], []), [], path);
});

test("a word is found however a language names its files, and the pipelines of any host are sensitive", () => {
  const sensitive = [
    "src/main/java/com/acme/AuthService.java",
    "src/main/java/com/acme/LoginController.java",
    "Api/TokenValidator.cs",
    "web/LoginForm.tsx",
    "app/userSession.ts",
    "core/JWTValidator.kt",
    "core/OAuth2Client.go",
    "Jenkinsfile",
    "ci/Jenkinsfile.release",
    "azure-pipelines.yml",
    "bitbucket-pipelines.yml",
    ".circleci/config.yml",
    ".gitlab/ci/build.yml",
    "buildspec.yml",
    "Api/Api.csproj",
    "Directory.Packages.props",
    "NuGet.Config",
    "gradle/libs.versions.toml",
    "mix.exs",
  ];
  for (const path of sensitive) assert.equal(sensitiveReasons([path], []).length, 1, path);
  for (const path of ["src/Author.java", "src/AuthorService.java", "src/Tokenizer.cs", "src/RoleplayGame.kt"]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
});

test("a path that only resembles a sensitive word is not sensitive", () => {
  for (const path of [
    "src/author.ts",
    "docs/tokenizer-notes.md",
    "src/sum.js",
    "README.md",
    "src/roleplay.ts",
    "docs/honsha.json.md",
    "docs/a.mcp.json",
    "src/a.claude/b.ts",
    "docs/ABOUT-CLAUDE.md",
    "docs/skill.md.txt",
  ]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
});

test("a word in the name of prose or of a style sheet, and a framework's hooks, show no sensitive change", () => {
  for (const path of [
    "docs/lessons/auth.md",
    "docs/security/assessment.md",
    "notes/password-reset.md",
    "styles/tokens.css",
    "src/hooks/useCart.ts",
  ]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
  assert.equal(sensitiveReasons(["docs/deploy/Dockerfile"], []).length, 1);
});

test("the profile's paths are sensitive, as files and as folders", () => {
  assert.equal(sensitiveReasons(["src/billing/invoice.ts"], ["src/billing"]).length, 1);
  assert.equal(sensitiveReasons(["src/billing/invoice.ts"], ["src/billing/"]).length, 1);
  assert.equal(sensitiveReasons(["src/pay.ts"], ["src/pay.ts"]).length, 1);
  // A link in the place of the folder, however the profile writes that.
  for (const entry of ["src/billing", "src/billing/"])
    assert.equal(sensitiveReasons(["src/billing"], [entry]).length, 1, entry);
  assert.deepEqual(sensitiveReasons(["src/billing-old/invoice.ts"], ["src/billing"]), []);
});

test("capitals tell no two sensitive paths apart, as on the disks that take them for one", () => {
  for (const path of ["Lessons/deploy.md", "LESSONS/deploy.md", "le\u017f\u017fons/deploy.md", "le\u00dfons/deploy.md"])
    for (const entry of ["lessons", "Lessons/", "lessons/Deploy.md"])
      assert.deepEqual(
        sensitiveReasons([path], [entry]),
        [`listed in the profile's \`sensitivePaths\`: \`${path}\``],
        path,
      );
  assert.deepEqual(sensitiveReasons(["Lessons-old/deploy.md"], ["lessons"]), []);
  // An accent that is one sign, or a letter and the accent after it: a disk of macOS takes the two for one name.
  for (const [path, entry] of [
    ["contabilit\u00e0/iva.ts", "contabilita\u0300"],
    ["CONTABILITA\u0300/iva.ts", "contabilit\u00e0/"],
  ] as const)
    assert.equal(sensitiveReasons([path], [entry]).length, 1, path);
  for (const path of [
    ".ENV",
    ".GitHub/workflows/ci.yml",
    "jenkinsfile",
    "dockerfile",
    "Package.json",
    ".GitModules",
    "Hooks/hooks.json",
    ".Claude/settings.json",
    "Honsha.json",
    "codeowners",
    "src/SignIn.tsx",
    "src/aUth/check.ts",
    "src/PassWord.ts",
    "src/LogIn2.ts",
    "ApiKey.cs",
    "src/SignInForm.tsx",
    "SignUpPage.tsx",
    "LogInView.swift",
    "ApiKeyService.cs",
    "src/aUthService.ts",
    "src/pa\u017f\u017fword.ts",
    "src/Pa\u017f\u017fwordForm2.ts",
    "src/to\u212aen.ts",
    "src/pa\u00dfword.ts",
    "src/PA\u1e9eWORD.ts",
    "src/myPa\u00dfword.ts",
    "src/certi\ufb01cate.ts",
    "Package.json",
    "PACKAGE-LOCK.JSON",
  ])
    assert.equal(sensitiveReasons([path], []).length, 1, path);
  for (const path of [
    "src/LogInfo.ts",
    "src/SignUpdate.ts",
    "src/Author.java",
    "src/ApiKeyboard.ts",
    "src/cost-per-mission.ts",
  ])
    assert.deepEqual(sensitiveReasons([path], []), [], path);
});

test("a word of two parts is found however a name writes it, and in no longer word", () => {
  for (const path of [
    "app/api_key.py",
    "app/API_KEYS.py",
    "src/api-key.ts",
    "src/apikeys.ts",
    "src/sign-in/page.tsx",
    "app/controllers/sign_in_controller.rb",
    "src/Sign-Up.tsx",
    "src/sign-out.ts",
    "src/signin.ts",
    "src/log_in.py",
    "src/log-out-button.tsx",
    // It tells of no sign-in: the two words side by side are enough, at the cost of a reader.
    "src/log-in-production.ts",
  ])
    assert.equal(sensitiveReasons([path], []).length, 1, path);
  for (const path of [
    "src/api_keyboard.ts",
    "src/rapid-keys.ts",
    "src/design-in.ts",
    "src/blog-in-depth.ts",
    "src/log-input.ts",
    "src/sign/in.ts",
  ])
    assert.deepEqual(sensitiveReasons([path], []), [], path);
});

test("a name that holds a control character, a double quote or a backslash is shown quoted, so that it ends no line", () => {
  const paths = ["src/a\n## Forged", "src/b\u001b[2J\u009b", 'src/c"d\\e', "src/plain"];
  assert.deepEqual(sensitiveReasons(paths, ["src/"], 4), [
    'listed in the profile\'s `sensitivePaths`: `"src/a\\n## Forged"`, `"src/b\\u001b[2J\\u009b"`, `"src/c\\"d\\\\e"`, `src/plain`',
  ]);
});

test("a name that holds a format character or a separator of lines is shown quoted, and one in another script as it is", () => {
  const hidden: [string, string][] = [
    ["src/a\u202egpj.exe", '"src/a\\u202egpj.exe"'],
    ["src/b\u200bc", '"src/b\\u200bc"'],
    ["src/d\u2028## Forged", '"src/d\\u2028## Forged"'],
    ["src/e\u2029f", '"src/e\\u2029f"'],
    // These two are of no such category, and nobody sees them either.
    ["src/i\u034fj", '"src/i\\u034fj"'],
    ["src/\u2764\ufe0f.ts", '"src/\u2764\\ufe0f.ts"'],
    // A character outside the first plane is two units, each escaped by itself.
    ["src/g\u{e0001}h", '"src/g\\udb40\\udc01h"'],
  ];
  for (const [name, shown] of hidden) {
    assert.equal(shownName(name), shown);
    assert.equal(JSON.parse(shownName(name)), name);
  }
  assert.equal(shownName("src/привет.ts"), "src/привет.ts");
});

test("the files of one reason share a line, which names three of them at most", () => {
  const reasons = sensitiveReasons(["a/auth.ts", "b/login.ts", "c/session.ts", "d/password.ts", "e/roles.ts"], []);
  assert.deepEqual(reasons, [
    "authentication, sessions or permissions: `a/auth.ts`, `b/login.ts`, `c/session.ts`, and 2 more",
  ]);
});
