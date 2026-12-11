@rem Starts the command line of the plugin, `honsha`, on Windows. cmd looks for a program that is named without a
@rem folder in the current folder before the PATH, and the current folder may be a project's: the variable turns that
@rem off. Where the host has not set it, the value says that the plugin did, so that a command of the project's own
@rem runs as the host would run it (scripts/lib/programs.ts).
@setlocal
@if not defined NoDefaultCurrentDirectoryInExePath set "NoDefaultCurrentDirectoryInExePath=honsha"
@node "%~dp0..\scripts\start.mjs" cli %*
