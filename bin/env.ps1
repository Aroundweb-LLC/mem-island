# A project's environment variables outside the board, decrypted by bin/env.mjs.
# Windows counterpart of bin/env.
#   env.ps1 <project> [--list <name>]                   print a list as a .env file
#   env.ps1 <project> [--list <name>] -o <file>         write it to <file>
#   env.ps1 <project> [--list <name>] -- <command>...   run <command> with it in its environment
# --list can be left out when the project has only one list.
# The passphrase comes from MEM_ISLAND_ENV_PASSPHRASE, or else is asked on the terminal. Write the
# file with -o rather than >, which Windows PowerShell re-encodes as UTF-16.
$ErrorActionPreference = 'Stop'

$Script = Join-Path $PSScriptRoot 'env.mjs'

# PowerShell may drop the --, so an argument after the project (and --list <name>) that is
# not an option starts the command.
$rest = @($args | Select-Object -Skip 1)
$listArgs = @()
if ($rest.Count -ge 2 -and ($rest[0] -eq '--list' -or $rest[0] -eq '-l')) {
  $listArgs = @('--list', $rest[1])
  $rest = @($rest | Select-Object -Skip 2)
}
if ($rest.Count -gt 0 -and $rest[0] -eq '--') {
  $rest = @($rest | Select-Object -Skip 1)
} elseif ($rest.Count -gt 0 -and "$($rest[0])".StartsWith('-')) {
  $rest = @()
}
if ($rest.Count -eq 0) {
  & node $Script @args
  exit $LASTEXITCODE
}

# Node cannot start .cmd files such as npm by itself, so PowerShell runs the command. The
# variables come as ASCII JSON, which survives any console code page.
$json = & node $Script $args[0] @listArgs --json
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$vars = ($json -join "`n") | ConvertFrom-Json

# PowerShell hands $null to .NET as '', which PowerShell 7 keeps as an empty variable.
function Set-Env([string]$Name, $Value) {
  if ($null -eq $Value) {
    Remove-Item "Env:$Name" -ErrorAction SilentlyContinue
  } else {
    [Environment]::SetEnvironmentVariable($Name, [string]$Value)
  }
}

# Set for this process only, and put back afterwards in case the script runs in the caller's
# own session. The passphrase is not passed on.
$secrets = @('MEM_ISLAND_ENV_PASSPHRASE')
$names = @($vars.PSObject.Properties | ForEach-Object { $_.Name }) + $secrets
$before = @{}
foreach ($name in $names) { $before[$name] = [Environment]::GetEnvironmentVariable($name) }
try {
  foreach ($var in $vars.PSObject.Properties) { Set-Env $var.Name $var.Value }
  foreach ($name in $secrets) { Set-Env $name $null }
  $command = $rest[0]
  $commandArgs = @($rest | Select-Object -Skip 1)
  # The command's own messages on stderr are not errors of this script.
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 0
  try {
    & $command @commandArgs
    $ok = $?
    $code = $LASTEXITCODE
    if (-not $ok -and $code -eq 0) { $code = 1 }
  } catch {
    [Console]::Error.WriteLine("mem-island env: $_")
    $code = 127
  }
} finally {
  foreach ($name in $names) { Set-Env $name $before[$name] }
}
exit $code
