# Lessons: windows

## 2026-12-24

- Symptom: an assessment asks whether a node.exe, node.cmd or node.bat that a project holds runs in place of Node.js when Claude Code starts the hooks of hooks/hooks.json on Windows, which name node without a folder.
- Cause: Claude Code sets NoDefaultCurrentDirectoryInExePath when it starts and hands it to the hooks: started without it, Claude Code 2.1.340 ran no planted node.exe, node.cmd or node.bat from the session's folder, through args or the shell. cmd looks there unless it is set, so bin/honsha.cmd sets it.
- Do: leave hooks/hooks.json naming node, which the plugin cannot name by a path anyway. To check a newer Claude Code, start it without the variable from a folder that holds a copy of node.exe, with a SessionStart hook that writes down process.execPath.

## 2026-12-24

- Symptom: called in cmd as "honsha", with the name in quotes, bin/honsha.cmd started the base/start.mjs of the parent of the current folder, not the plugin's.
- Cause: cmd works %~dp0 out from the name that the batch file was called by, and a bare name in quotes makes it the current folder; in a subroutine that call reaches, %~dp0 names the batch file's own folder whatever the call.
- Do: in a .cmd, read %~dp0 in a subroutine that call reaches with no argument, keep the line that starts the program the last that runs (an exit /b after it lost the status), and test the .cmd called by its name in quotes too.

## 2026-12-24

- Symptom: a test of a file whose name ends with a space could not commit it on Windows: Node.js made the file, and git add failed with open("trail.js "): No such file or directory.
- Cause: Node.js opens a path in its long form, which keeps a space at a name's end; Git for Windows opens it through the Win32 API, which drops spaces and dots at the end of a name. A space at the start stays for both.
- Do: test on disk a name that starts with a space, as the coverage gate's test of " lead.js" in coverage.test.ts does; hold a name that ends with a space in a unit test of the parser, or build its commit from a blob with update-index, as the git lesson says.

## 2026-12-24

- Symptom: on Windows, path.relative from a project's root to a file that git named from --show-toplevel climbed out of the repository in a test, though both were in it.
- Cause: the temporary folder that Node.js gives may hold the 8.3 short name of a folder of its path, where git's --show-toplevel gives the long one: the two name one folder and share no prefix.
- Do: take a path that git names from the top of the repository to the project's root with git rev-parse --show-prefix, as workUpdate in modules/flow/update.ts does; never compare a folder that git gives with one that Node.js gives.

## 2026-12-24

- Symptom: a command that honsha prints for a session to run lost the apostrophes of its argument: it was quoted for PowerShell, an apostrophe written as two, and the session ran it in Git Bash.
- Cause: on Windows a session has both shells, and a printed line does not know which one reads it; '' is an apostrophe inside single quotes in PowerShell and nothing in sh, and a typographic one ends single quotes in PowerShell alone.
- Do: quote the value with shellQuoted in modules/flow/close.ts and join it to its option with =, which both shells read alike; never one where a " matters, as JSON, which Windows PowerShell 5.1 may lose. Test the line in sh through runVerify, with a function in the place of its program.

## 2026-12-24

- Symptom: nothing written in bin/honsha.cmd could make it hand its arguments on as they were written: with an empty file in its place, the line that called it was read the same way.
- Cause: Windows starts cmd for any .cmd file, and that cmd reads the whole line, arguments included, before the file runs; the file's own %* then gives the arguments a second reading.
- Do: give each shell a launcher that the shell runs itself, as bin/honsha.ps1 for PowerShell, which looks for a .ps1 before a .cmd of the same name; to see what is read before a launcher runs, try the line with an empty file in its place.

## 2026-12-24

- Symptom: a letter outside ASCII that was piped to bin/honsha.ps1 reached Node.js as a question mark in Windows PowerShell 5.1, though the launcher set $OutputEncoding to UTF-8 before it started the program.
- Cause: the launcher made the encoding with New-Object, whose result comes wrapped as a cmdlet's output does; Windows PowerShell 5.1 then takes the variable for no encoding and writes ASCII to the program. No test starts PowerShell, so only the person's trial by hand showed it.
- Do: make the encoding by .NET's own call, [System.Text.UTF8Encoding]::new($false), in the script that starts the program; and give the person, for a change of bin/honsha.ps1, one line that prints the version of PowerShell, tries the arguments and a piped letter outside ASCII, and what each should print.

## 2026-12-24

- Symptom: a reviewer named arguments that bin/honsha.ps1 would not hand on whole, as x="a b": the launcher escaped their double quotes and took any space for the sign that PowerShell puts quotes of its own around the argument.
- Cause: Windows PowerShell 5.1 adds its quotes only where a space stands after an even number of double quotes, and counts one after a backslash too, which a newer PowerShell leaves out; no test here can start either to see.
- Do: in the launcher, write the quotes of an argument with a space, each inner double quote as two; hold its patterns to the model of Windows in base/start.test.ts, each PowerShell by its count; give the person's trial an argument that tells the counts apart, as a\"b c.
