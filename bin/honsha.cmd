@rem Starts the command line of the plugin, `honsha`, in cmd on Windows: PowerShell takes honsha.ps1, beside this
@rem file. cmd reads the line that calls this file before the file runs, and the last line below once more. So an
@rem argument that holds a sign of cmd or a double quote is written as cmd wants it, here and wherever this file is
@rem called by its name; honsha.ps1 is given it as it was written.
@rem
@rem cmd looks for a program that is named without a folder in the current folder before the PATH, and the current
@rem folder may be a project: the variable turns that off. Where the host has not set it, the value says that the
@rem plugin did, so that a command of the project runs as the host would run it (base/programs.ts).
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
@set "HONSHA_PLUGIN=" & node "%HONSHA_PLUGIN%\base\start.mjs" cli %*
