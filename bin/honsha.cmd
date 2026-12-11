@rem Starts the command line of the plugin, `honsha`, on Windows. cmd looks for a program that is named without a
@rem folder in the current folder before the PATH, and the current folder may be a project's: the variable turns that
@rem off. Where the host has not set it, the value says that the plugin did, so that a command of the project's own
@rem runs as the host would run it (scripts/lib/programs.ts).
@setlocal
@if not defined NoDefaultCurrentDirectoryInExePath set "NoDefaultCurrentDirectoryInExePath=honsha"
@goto start

@rem Called by its name in quotes, the launcher would take the current folder for its own: in a subroutine, cmd names
@rem the launcher's folder whatever the call.
:plugin
@set "HONSHA_PLUGIN=%~dp0.."
@exit /b

@rem cmd reads the variable as it reads the line, and the line clears it before Node.js starts, so that Node.js does
@rem not get it. It is the last line that runs, so that the status of Node.js is the launcher's.
:start
@call :plugin
@set "HONSHA_PLUGIN=" & node "%HONSHA_PLUGIN%\scripts\start.mjs" cli %*
