# Windows

Given once, before the session's first shell command. Each line is a rule to apply before acting.

## The Bash tool (Git Bash)
- The command reaches `bash -c` through the Windows command line, so every `\\` arrives as `\`, inside single quotes and quoted heredocs too. Text with backslashes (a regex, an escaped string) goes into a file through the editor tool.
- Write paths as `C:/dir/file`. An unquoted `C:\dir` loses its backslashes; a `/c/…` or `/tmp/…` inside a script, a string or a config file reaches a native program unchanged and points elsewhere.
- Git Bash rewrites arguments and variables that look like POSIX paths before a native program sees them: `origin/main:src/a.ts` becomes a Windows path list (git: "unknown revision"), `/c` and `/PID` become paths. Prefix such a command with `MSYS_NO_PATHCONV=1` and give its paths as `C:/…`, or double the slash (`cmd //c`, `taskkill //PID`).
- A folder added to `PATH` is written as `cygpath -u` prints it: a `C:/…` entry splits at its `:` and the real command still runs. Check with `command -v`.
- `sed -i` rewrites a CRLF file with LF endings: add `-b`, or edit with the editor tool.

## The PowerShell tool (Windows PowerShell 5.1)
- A native program loses the double quotes inside an argument, and empty arguments: `node -e 'console.log("x")'` runs `console.log(x)`. Put the code in a file, or use the Bash tool.
- Write files with the editor tool. `-Encoding utf8` writes a BOM, which `JSON.parse` refuses, and so do `>` and `Out-File` in Claude Code's tool (plain 5.1 writes UTF-16 there); `Set-Content` without `-Encoding` writes the ANSI code page.

## Files
- Names ignore case: an import or path whose case differs from the file's works here and fails on Linux CI. Change a name's case with `git mv`; git does not see a plain rename.
- Never create a name `con`, `prn`, `aux`, `nul`, `com1`-`com9` or `lpt1`-`lpt9` (with or without an extension), a name with `<>:"|?*`, or one ending in a space or a dot: Windows tools mangle such files or cannot delete them.
- Text may be checked out with CRLF (`core.autocrlf=true` in Git for Windows' system config): code and tests split lines on `/\r?\n/`.
- A file open in a process, or a folder that is a process's working directory, cannot be deleted or renamed ("in use", "Permission denied"): end the process or leave the folder first.
- `git worktree remove` of a folder a process still uses fails with "Permission denied" after git has unregistered and emptied it: take the removal as done, and remove the empty folder once that process has ended.
- In a session of the Claude desktop app, new files under `%LOCALAPPDATA%` go to the app's own copy, which a link made through the real path cannot reach: a `pnpm dlx` you run whose cache entry was made outside the app fails with MODULE_NOT_FOUND. Give it `--config.cache-dir=` a folder outside `%LOCALAPPDATA%`, such as the kit's `~/.cache/honsha/pnpm`.

## Processes
- Ending a process does not end its children: TaskStop on a background `npm run …` or `pnpm …` leaves the script's `cmd` and `node` running. Find them by command line (`Get-CimInstance Win32_Process`), `Stop-Process` them, and check they are gone.

## Node.js and Python
- `import()` refuses a `C:/…` or `C:\…` path (ERR_UNSUPPORTED_ESM_URL_SCHEME): pass `pathToFileURL(path).href`.
- `spawn` and `execFile` cannot start a `.cmd` shim such as `npm` or `pnpm` (ENOENT without the extension, EINVAL with it): run the tool's JavaScript entry with `process.execPath`, or its `.exe`.
- `os.tmpdir()` and `%TEMP%` can hold 8.3 short names (`NAME~1`) that `fs.realpathSync` keeps, while git prints long `C:/…` paths: compare paths as `path.resolve(fs.realpathSync.native(p))`.
- Python before 3.15 writes piped output in the ANSI code page and fails on other characters (UnicodeEncodeError): run it with `-X utf8` or `PYTHONUTF8=1`.
- Never run `python` or `python -` without a script: the tool's stdin is `NUL`, which Python takes for a console, and its REPL spins until the timeout. Run a script file by path, or pipe the code in.

## Sources

- https://code.claude.com/docs/en/setup
- https://www.msys2.org/docs/filesystem-paths/
- https://github.com/git-for-windows/build-extra/blob/main/ReleaseNotes.md
- https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_parsing
- https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_character_encoding
- https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file
- https://git-scm.com/docs/git-config
- https://learn.microsoft.com/en-us/windows/win32/procthread/terminating-a-process
- https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes
- https://pnpm.io/settings/other
- https://nodejs.org/api/esm.html
- https://nodejs.org/api/child_process.html
- https://nodejs.org/api/fs.html
- https://docs.python.org/3/using/windows.html
- https://peps.python.org/pep-0686/
- https://docs.python.org/3/using/cmdline.html
