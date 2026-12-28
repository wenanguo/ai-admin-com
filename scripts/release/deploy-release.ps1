<#
.SYNOPSIS
  Upload the public-release artifact to a server (Windows / PowerShell).

.DESCRIPTION
  Two ways to authenticate:
    1) SSH key (preferred): -KeyFile C:\Users\me\.ssh\id_ed25519
    2) password: put the password in a LOCAL file (default
       scripts\release\.deploy-password.txt, git-ignored) - the password is
       handed to OpenSSH through SSH_ASKPASS, so it never shows up in a
       command line, in git, or in the repo.

  What it does:
    1) build (optional, -SkipBuild) with PUBLIC_PATH=<SubPath>
    2) tar the artifact (frontend\dist) into one file
    3) scp it to the server as <RemoteTmp>/release.tar.gz
    4) ssh: unpack it into <RemoteRoot><SubPath> (keep the old copy until
       the new one is in place), then report the result

  NOTE: keep this file ASCII-only (Windows PowerShell 5.1 reads .ps1 as ANSI
  unless the file has a BOM => UTF-8 Chinese comments break the script).

.EXAMPLE
  powershell -File scripts\release\deploy-release.ps1 `
    -Server 1.2.3.4 -User root -RemoteRoot /var/www/pmdict -SubPath /web2/
#>
param(
  [string]$Server = '',
  [string]$Port = '22',
  [string]$User = 'root',
  [string]$RemoteRoot = '/var/www/pmdict',
  [string]$SubPath = '/',
  [string]$RemoteDir = '',
  [string]$KeyFile = '',
  [string]$PasswordFile = '',
  [string]$RemoteTmp = '/tmp/aia-release',
  [switch]$SkipBuild,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path

if (-not $Server) {
  Write-Host '[x] -Server is required (e.g. -Server 1.2.3.4)'
  exit 1
}

# --- de-mangle paths that Git Bash / MSYS rewrote -----------------------------
# "PUBLIC_PATH=/web2/" style arguments become "C:/Program Files/Git/web2/" when
# the command is started from Git Bash (MSYS treats a leading slash as a path).
# => strip that prefix again, otherwise the remote paths are garbage.
function Un-Mangle([string]$Value) {
  if ($null -eq $Value) { return '' }
  $out = $Value -replace '\\', '/'
  if ($out -match '^/?[A-Za-z]:/') {
    $out = $out -replace '^/?[A-Za-z]:/', ''
    $out = $out -replace '^Program Files/Git/', ''
  }
  $out = $out.TrimStart('/')
  return $out
}

# --- normalize the sub path -------------------------------------------------
$SubPath = Un-Mangle $SubPath
$RemoteRoot = Un-Mangle $RemoteRoot
if (-not $SubPath.StartsWith('/')) { $SubPath = "/$SubPath" }
if (-not $SubPath.EndsWith('/')) { $SubPath = "$SubPath/" }
if (-not $RemoteRoot.StartsWith('/')) { $RemoteRoot = "/$RemoteRoot" }
# ⚠️ **-SubPath is the URL path** (what PUBLIC_PATH must be, e.g. /web2/)
#    **-RemoteDir is the directory on the server** (e.g. .../web/dist2)
#    => they are NOT the same thing (nginx serves it via `alias`).
if ($RemoteDir) {
  $RemoteDir = (Un-Mangle $RemoteDir)
  if (-not $RemoteDir.StartsWith('/')) { $RemoteDir = "/$RemoteDir" }
  $RemoteDir = $RemoteDir.TrimEnd('/')
} else {
  $RemoteDir = ($RemoteRoot.TrimEnd('/') + $SubPath).TrimEnd('/')
}

# --- artifact ---------------------------------------------------------------
$Dist = Join-Path $RepoRoot 'frontend\dist'
if (-not $SkipBuild) {
  Write-Host '[1/4] building ...'
  & cmd.exe /c "`"$RepoRoot\scripts\release\build-release.bat`" $SubPath"
  if ($LASTEXITCODE -ne 0) {
    Write-Host "[x] build failed (exit $LASTEXITCODE)"
    exit $LASTEXITCODE
  }
}
if (-not (Test-Path (Join-Path $Dist 'index.html'))) {
  Write-Host "[x] no artifact under $Dist - build first"
  exit 1
}
Write-Host "[1/4] artifact: $Dist (sub path $SubPath)"

# --- tar it (one file beats 200 scp round trips) ----------------------------
$tar = Join-Path $env:TEMP 'aia-release.tar.gz'
if (Test-Path $tar) { Remove-Item $tar -Force }
Write-Host '[2/4] packing ...'
# ⚠️ use the WINDOWS bsdtar (C:\Windows\System32\tar.exe):
#    Git's tar treats "C:\..." as a REMOTE HOST ("C:") => "Cannot connect to C:".
$tarExe = 'C:\Windows\System32\tar.exe'
if (-not (Test-Path $tarExe)) { $tarExe = 'tar.exe' }
& $tarExe -czf $tar -C $Dist .
if ($LASTEXITCODE -ne 0) {
  Write-Host '[x] tar failed (is tar.exe available?)'
  exit 1
}

# --- ssh options ------------------------------------------------------------
$sshArgs = @('-p', $Port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
if ($KeyFile) {
  $sshArgs += @('-i', $KeyFile)
  $scpArgs = @('-P', $Port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', '-i', $KeyFile)
} else {
  $scpArgs = @('-P', $Port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
}

# password auth via SSH_ASKPASS (never on the command line)
$askpass = $null
if (-not $KeyFile) {
  if (-not $PasswordFile) {
    $PasswordFile = Join-Path $PSScriptRoot '.deploy-password.txt'
  }
  if (-not (Test-Path $PasswordFile)) {
    Write-Host "[x] no password file at '$PasswordFile' (create it, keep it OUT of git)"
    exit 1
  }
  $password = (Get-Content -Raw -Encoding UTF8 $PasswordFile).Trim()
  $askpass = Join-Path $env:TEMP 'aia-askpass.cmd'
  # the helper prints the password from the environment (the file holds no secret)
  Set-Content -Path $askpass -Encoding ASCII -Value "@echo %AIA_DEPLOY_PASSWORD%"
  $env:AIA_DEPLOY_PASSWORD = $password
  $env:SSH_ASKPASS = $askpass
  $env:SSH_ASKPASS_REQUIRE = 'force'
  $env:DISPLAY = 'dummy'
  $sshArgs += @('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no')
  $scpArgs += @('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no')
}

$remote = "$User@$Server"
$remoteTar = "$RemoteTmp/release.tar.gz"

Write-Host "[3/4] uploading to ${remote}:$remoteTar ..."
if ($DryRun) {
  Write-Host "    (dry run) would run: scp $($scpArgs -join ' ') $tar ${remote}:$remoteTar"
  Write-Host "    (dry run) would run: ssh $($sshArgs -join ' ') $remote <unpack to $RemoteDir>"
  exit 0
}

# the remote temp dir must exist BEFORE the upload
& ssh.exe @sshArgs $remote "mkdir -p '$RemoteTmp'"
if ($LASTEXITCODE -ne 0) {
  Write-Host "[x] cannot create '$RemoteTmp' on the server (exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

& scp.exe @scpArgs $tar "${remote}:$remoteTar"
if ($LASTEXITCODE -ne 0) {
  Write-Host "[x] upload failed (exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

Write-Host "[4/4] unpacking into $RemoteDir ..."
$remoteCmd = @"
set -e
mkdir -p '$RemoteTmp' '$RemoteDir'
rm -rf '$RemoteDir'.new
mkdir -p '$RemoteDir'.new
tar -xzf '$remoteTar' -C '$RemoteDir'.new
rm -rf '$RemoteDir'.old
if [ -d '$RemoteDir' ]; then mv '$RemoteDir' '$RemoteDir'.old; fi
mv '$RemoteDir'.new '$RemoteDir'
rm -rf '$RemoteDir'.old
echo DEPLOYED_TO='$RemoteDir'
"@
$remoteCmd = $remoteCmd -replace "`r`n", "`n"
& ssh.exe @sshArgs $remote $remoteCmd
if ($LASTEXITCODE -ne 0) {
  Write-Host "[x] remote unpack failed (exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

Remove-Item $tar -Force -ErrorAction SilentlyContinue
if ($askpass) {
  Remove-Item $askpass -Force -ErrorAction SilentlyContinue
  Remove-Item Env:\AIA_DEPLOY_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\SSH_ASKPASS -ErrorAction SilentlyContinue
  Remove-Item Env:\SSH_ASKPASS_REQUIRE -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host ('[OK] deployed to ' + $RemoteDir)
Write-Host ('     remember: nginx needs  location ' + $SubPath + ' { ... try_files $uri $uri/ ' + $SubPath + 'index.html; }')
exit 0
