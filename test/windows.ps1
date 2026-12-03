# Exercises the Windows scripts left in bin/ on a real Windows machine: env.ps1 and
# vault-put.ps1. CI runs it on windows-latest.
#   test/windows.ps1 -Shell powershell|pwsh   the shell that runs the scripts
param([ValidateSet('powershell', 'pwsh')][string]$Shell = 'powershell')
$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$Temp = Join-Path ([IO.Path]::GetTempPath()) ('mem-island-windows-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $Temp | Out-Null
$env:MEM_ISLAND_DATA = Join-Path $Temp 'data'

function Run([string]$Script, [string[]]$Arguments = @()) {
  $output = & $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root "bin\$Script") @Arguments
  if ($LASTEXITCODE -ne 0) { throw "bin\$Script exited with $LASTEXITCODE" }
  $output
}

# bin\env.ps1 with its exit code and both of its output streams, as text.
function Invoke-Env([string[]]$Arguments) {
  $ErrorActionPreference = 'Continue'
  $output = @(& $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root 'bin\env.ps1') @Arguments 2>&1 | ForEach-Object { "$_" })
  [pscustomobject]@{ Code = $LASTEXITCODE; Output = $output }
}

function Check($Condition, [string]$What) {
  if (-not $Condition) { throw "not ok - $What" }
  Write-Output "ok - $What"
}

try {
  # Environment variables encrypted as the page does it, read back by env.ps1.
  $vault = Join-Path $env:MEM_ISLAND_DATA 'vault'
  New-Item -ItemType Directory -Force -Path $vault | Out-Null
  $encrypt = Join-Path $Temp 'encrypt.mjs'
  Set-Content -Path $encrypt -Encoding ASCII -Value @'
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const vars = [
  { name: 'PLAIN', value: 'abc-123' },
  { name: 'GREEK', value: '\u039a\u03b1\u03bb\u03b7\u03bc\u03ad\u03c1\u03b1' },
  { name: 'SPACED', value: 'two words' },
];
const salt = randomBytes(16);
const iv = randomBytes(12);
const key = pbkdf2Sync(process.env.MEM_ISLAND_ENV_PASSPHRASE, salt, 1000, 32, 'sha256');
const cipher = createCipheriv('aes-256-gcm', key, iv);
const lists = [{ name: 'Main', vars }];
const data = Buffer.concat([cipher.update(JSON.stringify({ lists })), cipher.final(), cipher.getAuthTag()]);
const kdf = { name: 'PBKDF2', hash: 'SHA-256', iterations: 1000, salt: salt.toString('base64') };
const env = { version: 1, cipher: 'AES-256-GCM', kdf, iv: iv.toString('base64'), data: data.toString('base64') };
writeFileSync(process.argv[2], JSON.stringify(env));
'@
  $show = Join-Path $Temp 'show.mjs'
  Set-Content -Path $show -Encoding ASCII -Value @'
import { writeFileSync } from 'node:fs';
const { PLAIN, GREEK, SPACED, MEM_ISLAND_ENV_PASSPHRASE } = process.env;
writeFileSync(process.argv[2], JSON.stringify({ PLAIN, GREEK, SPACED, passphrase: MEM_ISLAND_ENV_PASSPHRASE ?? null }));
'@
  $showCmd = Join-Path $Temp 'show.cmd'
  Set-Content -Path $showCmd -Encoding ASCII -Value "@echo off`r`n>`"%~1`" echo %PLAIN%`r`nexit /b 3"
  $env:MEM_ISLAND_ENV_PASSPHRASE = 'a passphrase for the test'
  node $encrypt (Join-Path $vault 'env.json')
  $greek = -join [char[]](0x39a, 0x3b1, 0x3bb, 0x3b7, 0x3bc, 0x3ad, 0x3c1, 0x3b1)

  $printed = @(Run 'env.ps1' @('vault'))
  Check ($printed -contains 'PLAIN=abc-123' -and $printed -contains "SPACED='two words'") 'env.ps1 prints the variables as a .env file'
  $dotenvFile = Join-Path $Temp 'written.env'
  Run 'env.ps1' @('vault', '-o', $dotenvFile) | Out-Null
  $written = [IO.File]::ReadAllText($dotenvFile)
  Check ($written -ceq "PLAIN=abc-123`nGREEK='$greek'`nSPACED='two words'`n") 'env.ps1 -o writes them in UTF-8'
  $seenFile = Join-Path $Temp 'seen.json'
  Run 'env.ps1' @('vault', '--', 'node', $show, $seenFile) | Out-Null
  $seen = [IO.File]::ReadAllText($seenFile) | ConvertFrom-Json
  Check ($seen.PLAIN -ceq 'abc-123' -and $seen.GREEK -ceq $greek -and $seen.SPACED -ceq 'two words') 'env.ps1 -- runs a command with the variables'
  Remove-Item $seenFile
  Run 'env.ps1' @('vault', '--list', 'main', '--', 'node', $show, $seenFile) | Out-Null
  $seen = [IO.File]::ReadAllText($seenFile) | ConvertFrom-Json
  Check ($seen.PLAIN -ceq 'abc-123') 'env.ps1 --list <name> -- runs a command with that list'
  Check ($null -eq $seen.passphrase) 'the command does not get the passphrase'
  $cmdOut = Join-Path $Temp 'cmd.txt'
  $batch = Invoke-Env @('vault', '--', $showCmd, $cmdOut)
  Check ($batch.Code -eq 3 -and (Get-Content $cmdOut -Raw).Trim() -ceq 'abc-123') 'env.ps1 runs a .cmd file and passes on its exit code'
  $env:MEM_ISLAND_ENV_PASSPHRASE = 'not the passphrase'
  $wrong = Invoke-Env @('vault')
  Check ($wrong.Code -eq 1 -and ($wrong.Output -join ' ') -match 'not the passphrase') 'env.ps1 refuses a wrong passphrase'
  Remove-Item Env:MEM_ISLAND_ENV_PASSPHRASE

  # vault-put.ps1 reaches bin\vault-put.mjs: without a file it says how to use it.
  $ErrorActionPreference = 'Continue'
  $usage = @(& $Shell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Root 'bin\vault-put.ps1') 'vault' 2>&1 | ForEach-Object { "$_" })
  $usageCode = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  Check ($usageCode -eq 2 -and ($usage -join ' ') -match 'Usage: bin/vault-put') 'vault-put.ps1 says how to use it'
} finally {
  Remove-Item $Temp -Recurse -Force -ErrorAction SilentlyContinue
}
# Every check passed. CI exits with the last command's code, and some above fail on purpose.
exit 0
