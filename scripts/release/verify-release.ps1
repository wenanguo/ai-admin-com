<#
.SYNOPSIS
  Verify a public-release artifact: every js/css reference inside
  dist\index.html must start with the expected sub path prefix.

.DESCRIPTION
  Why this exists (see also issue #589 / #602):
    on a sub-path deployment (https://host/web2/), if the artifact still
    references assets from the ROOT path (/_project__frontend_xxx.css)
    the browser asks the root for them => nginx falls back to index.html
    (text/html) => the browser refuses with
    "MIME type ('text/html') is not executable".
    => This script blocks that BEFORE publishing.

  NOTE: keep this file ASCII-only (Windows PowerShell 5.1 reads .ps1 as
  ANSI unless it has a BOM => UTF-8 Chinese comments break the script).

.PARAMETER Dist
  Artifact directory (default frontend\dist).

.PARAMETER Prefix
  Expected sub path prefix (default / => only "starts with /" is checked).

.EXAMPLE
  powershell -File scripts\release\verify-release.ps1 -Dist frontend\dist -Prefix /web2/
#>
param(
  [string]$Dist = 'frontend\dist',
  [string]$Prefix = '/'
)

$ErrorActionPreference = 'Stop'

$index = Join-Path $Dist 'index.html'
if (-not (Test-Path $index)) {
  Write-Host "[x] no index.html under '$Dist' - build first"
  exit 1
}

$html = Get-Content -Raw -Encoding UTF8 $index
$refs = @(
  [regex]::Matches($html, '(?:src|href)="([^"]+\.(?:js|css))"') |
    ForEach-Object { $_.Groups[1].Value }
)

if ($refs.Count -eq 0) {
  Write-Host '[x] no asset reference found in index.html - the build is broken'
  exit 1
}

# normalize the prefix: leading + trailing slash (root stays '/')
if (-not $Prefix.StartsWith('/')) { $Prefix = "/$Prefix" }
if (-not $Prefix.EndsWith('/')) { $Prefix = "$Prefix/" }

$bad = @($refs | Where-Object { -not $_.StartsWith($Prefix) })
if ($bad.Count -gt 0) {
  Write-Host "[x] $($bad.Count) reference(s) do NOT start with '$Prefix':"
  $bad | Select-Object -First 8 | ForEach-Object { Write-Host "    $_" }
  Write-Host '    -> rebuild with PUBLIC_PATH set (scripts\release\build-release.bat)'
  exit 1
}

Write-Host "    OK: $($refs.Count) asset reference(s) all start with '$Prefix'"

# a backslash means the URL was built with Node's path.join (Windows) => broken
$backslash = @($refs | Where-Object { $_ -like '*\*' })
if ($backslash.Count -gt 0) {
  Write-Host "[x] $($backslash.Count) reference(s) contain a backslash:"
  $backslash | Select-Object -First 5 | ForEach-Object { Write-Host "    $_" }
  exit 1
}

exit 0
