# Starts `honsha` in PowerShell, which finds this file before honsha.cmd: cmd then reads nothing of the line, and each
# argument arrives as it was written. Keep the file ASCII: Windows PowerShell 5.1 reads one with no mark in the system's
# code page.

# Piped input goes on in UTF-8, as Node.js reads it, with no mark before the text. The encoding is made by .NET's own
# call: one that a cmdlet gives comes wrapped, and Windows PowerShell 5.1 then writes ASCII.
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

# Windows PowerShell 5.1, and a newer one set to `Legacy`, hands on double quotes unescaped and drops an empty argument.
# So each double quote is escaped here, with the backslashes before it doubled; a number goes on right as it is.
#
# Both also put quotes around an argument where a space follows an even number of double quotes. The newer one does not
# count a quote after a backslash, and doubles the backslashes before the quote that it adds: there the escaped quotes
# are enough. Windows PowerShell counts every quote and doubles nothing. So an argument with a space is quoted here,
# each of its own double quotes written as two: every space then follows an odd number, and it adds none.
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

# The status where Node.js cannot be started.
$global:LASTEXITCODE = 1
$start = Join-Path (Split-Path -Parent $PSScriptRoot) 'base\start.mjs'
if ($MyInvocation.ExpectingInput) { $input | & node $start cli @given } else { & node $start cli @given }
exit $LASTEXITCODE
