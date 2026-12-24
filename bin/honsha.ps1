# Starts the command line of the plugin, `honsha`, in PowerShell on Windows, which looks for this file before
# honsha.cmd. PowerShell starts Node.js itself here, so cmd reads nothing of the line, and an argument reaches the
# command as it was written, whatever sign of cmd's it holds. The file is ASCII: Windows PowerShell 5.1 reads a file
# with no mark as the system's own code page, and ASCII reads alike in each.

# What is piped to the launcher goes on in UTF-8, which Node.js reads, whatever the session is set to. The encoding
# is made by .NET's own call, with no mark before the text: one that a cmdlet gives comes wrapped, and Windows
# PowerShell 5.1 then writes ASCII, a question mark for each letter outside it.
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

# Windows PowerShell 5.1, and a newer one that is set to do as it does, hands a program an argument with its double
# quotes as they are, which the program takes for the end of the argument, and hands on no empty argument at all. So
# each double quote is escaped here as a program of Windows reads it, with the backslashes before it doubled. A number
# is left as PowerShell holds it, since that is how it hands it on as it was written.
#
# Such a PowerShell puts quotes of its own around an argument where a space stands after an even number of double
# quotes. A newer one leaves out of that count a quote that follows a backslash, and doubles the backslashes before
# the quote that it adds: there the escaped quotes are enough. Windows PowerShell counts every double quote and
# doubles nothing, so an argument with a space gets its quotes here, with each of its own double quotes written as
# two, which a program reads as one inside quotes: every space then stands after an odd number, and PowerShell adds
# nothing.
$passing = Get-Variable PSNativeCommandArgumentPassing -ValueOnly -ErrorAction Ignore
$given = $args
if ($null -eq $passing -or "$passing" -eq 'Legacy') {
    $old = $PSVersionTable.PSVersion.Major -lt 6
    $given = @(foreach ($one in $args) {
        if ($one -isnot [string]) { $one }
        elseif ($one -eq '') { '""' }
        elseif ($old -and $one -match '\s') {
            $kept = $one -replace '(\\*)"', '$1$1""' -replace '(\\+)\z', '$1$1'
            '"' + $kept + '"'
        }
        else { $one -replace '(\\*)"', '$1$1\"' }
    })
}

# Where Node.js cannot be started, no status is its own: the launcher then ends with an error's.
$global:LASTEXITCODE = 1
$start = Join-Path (Split-Path -Parent $PSScriptRoot) 'base\start.mjs'
if ($MyInvocation.ExpectingInput) { $input | & node $start cli @given } else { & node $start cli @given }
exit $LASTEXITCODE
