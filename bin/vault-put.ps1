# Sends files to a project's vault on the cloud board, sealed to its key, by bin/vault-put.mjs.
# Windows counterpart of bin/vault-put.
#   vault-put.ps1 <project> <file>...
# MEM_ISLAND_URL is the board's address and MEM_ISLAND_TOKEN a token made in the page.
$ErrorActionPreference = 'Stop'

& node (Join-Path $PSScriptRoot 'vault-put.mjs') @args
exit $LASTEXITCODE
