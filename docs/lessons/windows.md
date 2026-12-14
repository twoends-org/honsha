# Lessons: windows

## 2026-12-11, 0004-launcher-node-lookup

- Symptom: an assessment asks whether a node.exe, node.cmd or node.bat that a project holds runs in place of Node.js when Claude Code starts the hooks of hooks/hooks.json on Windows, which name node without a folder.
- Cause: Claude Code sets NoDefaultCurrentDirectoryInExePath when it starts and hands it to the hooks: started without it, Claude Code 2.1.340 ran no planted node.exe, node.cmd or node.bat from the session's folder, through args or the shell. cmd looks there unless it is set, so bin/honsha.cmd sets it.
- Do: leave hooks/hooks.json naming node, which the plugin cannot name by a path anyway. To check a newer Claude Code, start it without the variable from a folder that holds a copy of node.exe, with a SessionStart hook that writes down process.execPath.

## 2026-12-11, 0004-launcher-node-lookup

- Symptom: called in cmd as "honsha", with the name in quotes, bin/honsha.cmd started the scripts/start.mjs of the parent of the current folder, not the plugin's.
- Cause: cmd works %~dp0 out from the name that the batch file was called by, and a bare name in quotes makes it the current folder; in a subroutine that call reaches, %~dp0 names the batch file's own folder whatever the call.
- Do: in a .cmd, read %~dp0 in a subroutine that call reaches with no argument, keep the line that starts the program the last that runs (an exit /b after it lost the status), and test the .cmd called by its name in quotes too.

## 2026-12-12, 0018-missing-pipeline-and-lcov-names

- Symptom: a test of a file whose name ends with a space could not commit it on Windows: Node.js made the file, and git add failed with open("trail.js "): No such file or directory.
- Cause: Node.js opens a path in its long form, which keeps a space at a name's end; Git for Windows opens it through the Win32 API, which drops spaces and dots at the end of a name. A space at the start stays for both.
- Do: test on disk a name that starts with a space, as the coverage gate's test of " lead.js" in measures.test.ts does; hold a name that ends with a space in a unit test of the parser, or build its commit from a blob with update-index, as the git lesson says.

## 2026-12-14, 0026-work-update

- Symptom: on Windows, path.relative from a project's root to a file that git named from --show-toplevel climbed out of the repository in a test, though both were in it.
- Cause: the temporary folder that Node.js gives may hold the 8.3 short name of a folder of its path, where git's --show-toplevel gives the long one: the two name one folder and share no prefix.
- Do: take a path that git names from the top of the repository to the project's root with git rev-parse --show-prefix, as workUpdate in scripts/commands/work.ts does; never compare a folder that git gives with one that Node.js gives.
