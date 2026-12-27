@rem Starts `honsha` in cmd on Windows; PowerShell takes honsha.ps1, beside this file. cmd reads the caller's line
@rem before this file runs, and the last line below once more: an argument that holds a sign of cmd or a double quote
@rem has to be escaped by the caller.
@rem
@rem cmd looks for a program in the current folder, which may be a project's, before the PATH: the variable stops it.
@rem Its value says that the plugin set it, so that a command of the project runs without it (base/programs.ts).
@setlocal
@if not defined NoDefaultCurrentDirectoryInExePath set "NoDefaultCurrentDirectoryInExePath=honsha"
@goto start

@rem Called by its name in quotes, the launcher would take the current folder for its own; in a subroutine, cmd gives
@rem the right one.
:plugin
@set "HONSHA_PLUGIN=%~dp0.."
@exit /b

@rem cmd expands the variable before the line clears it, so Node.js does not inherit it. The line runs last, so that the
@rem status is that of Node.js.
:start
@call :plugin
@set "HONSHA_PLUGIN=" & node "%HONSHA_PLUGIN%\base\start.mjs" cli %*
