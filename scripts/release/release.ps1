<#
.SYNOPSIS
  对外发布一条龙：构建 → 自检 → 打包 → 上传 → 解包。（Windows / PowerShell 5.1）

.DESCRIPTION
  一个脚本走完，不用记两条命令：

    ① 构建：PUBLIC_PATH=<子路径> npm run build（cmd 语义 ⇒ 没有 Git Bash 的 MSYS 坑）
    ② 自检：dist\index.html 里每个 js/css 引用都必须带子路径前缀（不过就红，不许发布）
    ③ 打包：把 frontend\dist 打成一个 tar.gz（一个文件比 200 次 scp 快得多）
    ④ 上传：scp 到服务器（密码走 SSH_ASKPASS ⇒ 不出现在命令行、不进 git）
    ⑤ 解包：远端先落到 <RemoteDir>.new，再切换，旧的留成 <RemoteDir>.old（可回退）

  不给 -Server ⇒ 只做 ①②（本地构建 + 自检）。

  为什么必须有 PUBLIC_PATH（issue #589）：
    不带 ⇒ 产物里的资源引用是**根路径**（/_project__frontend_x.css）
    ⇒ 站点在子路径（https://host/web2/）时浏览器去**根路径**要资源
    ⇒ nginx 找不到 ⇒ 回退 index.html（text/html）
    ⇒ 浏览器报「MIME type ('text/html') is not executable」。

  为什么 nginx 的回退必须指回自己的子路径：
    location /web2 { alias .../dist2; try_files $uri $uri/ /web2/index.html; }
    ⇒ 写成 /web/index.html 时，深路由刷新会返回**另一个站点**的首页
    ⇒ 浏览器按那份首页去根路径要资源 ⇒ 同一个 MIME 报错。

  NOTE: keep this file ASCII-only.
    Windows PowerShell 5.1 reads .ps1 files as ANSI unless they carry a BOM
    => UTF-8 Chinese comments break the script.

.EXAMPLE
  # 只构建 + 自检（本地）
  powershell -File scripts\release\release.ps1 /web2/

.EXAMPLE
  # 构建 + 自检 + 部署
  powershell -File scripts\release\release.ps1 /web2/ -Server 1.2.3.4 -User root `
    -RemoteDir /usr/local/app/AiAdmin/docker/nginx/web/dist2
#>
param(
  # 位置参数 1 = 部署子路径（URL 前缀），如 /web2/
  [Parameter(Position = 0)]
  [string]$SubPath = '/',

  [string]$Server = '',
  [string]$Port = '22',
  [string]$User = 'root',
  [string]$RemoteDir = '',
  [string]$RemoteTmp = '/tmp/aia-release',
  [string]$KeyFile = '',
  [string]$PasswordFile = '',
  [string]$RepoRoot = '',
  [switch]$SkipBuild,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

if (-not $RepoRoot) {
  $RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
}

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

# Git Bash / MSYS rewrites a leading-slash ARGUMENT into a Windows path
# ("/web2/" => "C:/Program Files/Git/web2/") => strip that prefix again.
function Un-Mangle([string]$Value) {
  if ($null -eq $Value) { return '' }
  $out = $Value -replace '\\', '/'
  if ($out -match '^/?[A-Za-z]:/') {
    $out = $out -replace '^/?[A-Za-z]:/', ''
    $out = $out -replace '^Program Files/Git/', ''
  }
  return $out.TrimStart('/')
}

# normalize a sub path: leading + trailing slash (root stays '/')
# "/web2/" | "web2" | "/a/b/"  =>  "/web2/" | "/web2/" | "/a/b/"
function Normalize-SubPath([string]$Value) {
  $v = Un-Mangle $Value
  if ([string]::IsNullOrWhiteSpace($v)) { return '/' }
  $segments = @($v.Split('/') | Where-Object { $_ -ne '' })
  if ($segments.Count -eq 0) { return '/' }
  return ('/' + ($segments -join '/') + '/')
}

# ---------------------------------------------------------------------------
# 0) arguments
# ---------------------------------------------------------------------------
$SubPath = Normalize-SubPath $SubPath
$Dist = Join-Path $RepoRoot 'frontend\dist'

if ($RemoteDir) {
  $RemoteDir = '/' + (Un-Mangle $RemoteDir).TrimEnd('/')
}

Write-Host '============================================================'
Write-Host '  Public release'
Write-Host ('    repo    : ' + $RepoRoot)
Write-Host ('    sub path: ' + $SubPath)
if ($Server) {
  Write-Host ('    server  : ' + $User + '@' + $Server + ':' + $Port)
  Write-Host ('    target  : ' + $RemoteDir)
}
Write-Host '============================================================'

# ---------------------------------------------------------------------------
# 1) node baseline (this repo needs >= 24.9)
# ---------------------------------------------------------------------------
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host '[x] node not found - install Node 24.9 or newer first'
  exit 1
}
$nodeVersion = (& node -v).Trim()
$nodeNum = $nodeVersion.TrimStart('v')
$parts = $nodeNum.Split('.')
if ([int]$parts[0] -lt 24 -or ([int]$parts[0] -eq 24 -and [int]$parts[1] -lt 9)) {
  Write-Host ("[x] Node $nodeVersion is too old - need 24.9 or newer")
  exit 1
}
Write-Host ("[1/5] node $nodeVersion  OK")

# ---------------------------------------------------------------------------
# 2) build (PUBLIC_PATH as an env var => the child process inherits it)
# ---------------------------------------------------------------------------
if (-not $SkipBuild) {
  Write-Host '[2/5] building frontend\dist ...'
  $env:PUBLIC_PATH = $SubPath
  Push-Location (Join-Path $RepoRoot 'frontend')
  try {
    & npm.cmd run build
    $buildExit = $LASTEXITCODE
  } finally {
    Pop-Location
  }
  if ($buildExit -ne 0) {
    Write-Host "[x] build failed (exit $buildExit)"
    exit $buildExit
  }
} else {
  Write-Host '[2/5] build skipped'
}

# ---------------------------------------------------------------------------
# 3) self check: every asset reference must carry the sub path prefix
# ---------------------------------------------------------------------------
$index = Join-Path $Dist 'index.html'
if (-not (Test-Path $index)) {
  Write-Host "[x] no artifact under '$Dist' - build first"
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
$bad = @($refs | Where-Object { -not $_.StartsWith($SubPath) })
if ($bad.Count -gt 0) {
  Write-Host "[x] $($bad.Count) reference(s) do NOT start with '$SubPath':"
  $bad | Select-Object -First 8 | ForEach-Object { Write-Host "    $_" }
  Write-Host '    -> rebuild with PUBLIC_PATH set (or pass the sub path to this script)'
  exit 1
}
$backslash = @($refs | Where-Object { $_ -like '*\*' })
if ($backslash.Count -gt 0) {
  Write-Host "[x] $($backslash.Count) reference(s) contain a backslash:"
  $backslash | Select-Object -First 5 | ForEach-Object { Write-Host "    $_" }
  exit 1
}
Write-Host ("[3/5] self check OK: $($refs.Count) asset reference(s) all start with '$SubPath'")

if (-not $Server) {
  Write-Host ''
  Write-Host ('[OK] artifact: ' + $Dist)
  Write-Host ('     upload its CONTENT to the site path: ' + $SubPath)
  exit 0
}

# ---------------------------------------------------------------------------
# 4) pack + upload
# ---------------------------------------------------------------------------
$tar = Join-Path $env:TEMP 'aia-release.tar.gz'
if (Test-Path $tar) { Remove-Item $tar -Force }
Write-Host '[4/5] packing ...'
# use the WINDOWS bsdtar: Git's tar treats "C:\..." as a REMOTE HOST ("C:")
$tarExe = 'C:\Windows\System32\tar.exe'
if (-not (Test-Path $tarExe)) { $tarExe = 'tar.exe' }
& $tarExe -czf $tar -C $Dist .
if ($LASTEXITCODE -ne 0) {
  Write-Host '[x] tar failed (is tar.exe available?)'
  exit 1
}

$sshArgs = @('-p', $Port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
$scpArgs = @('-P', $Port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15')
if ($KeyFile) {
  $sshArgs += @('-i', $KeyFile)
  $scpArgs += @('-i', $KeyFile)
} else {
  # password auth via SSH_ASKPASS: the password never shows up on a command line
  if (-not $PasswordFile) { $PasswordFile = Join-Path $PSScriptRoot '.deploy-password.txt' }
  if (-not (Test-Path $PasswordFile)) {
    Write-Host "[x] no password file at '$PasswordFile' (create it, keep it OUT of git)"
    exit 1
  }
  $password = (Get-Content -Raw -Encoding UTF8 $PasswordFile).Trim()
  $askpass = Join-Path $env:TEMP 'aia-askpass.cmd'
  Set-Content -Path $askpass -Encoding ASCII -Value '@echo %AIA_DEPLOY_PASSWORD%'
  $env:AIA_DEPLOY_PASSWORD = $password
  $env:SSH_ASKPASS = $askpass
  $env:SSH_ASKPASS_REQUIRE = 'force'
  $env:DISPLAY = 'dummy'
  $sshArgs += @('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no')
  $scpArgs += @('-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no')
}

$remote = "$User@$Server"
$remoteTar = "$RemoteTmp/release.tar.gz"

if ($DryRun) {
  Write-Host ('    (dry run) would run: scp ' + ($scpArgs -join ' ') + ' ' + $tar + ' ' + $remote + ':' + $remoteTar)
  Write-Host ('    (dry run) would run: ssh ' + ($sshArgs -join ' ') + ' ' + $remote + ' <unpack to ' + $RemoteDir + '>')
  exit 0
}

# the remote temp dir must exist BEFORE the upload
& ssh.exe @sshArgs $remote "mkdir -p '$RemoteTmp'"
if ($LASTEXITCODE -ne 0) {
  Write-Host "[x] cannot create '$RemoteTmp' on the server (exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

Write-Host ('[4/5] uploading to ' + $remote + ':' + $remoteTar + ' ...')
& scp.exe @scpArgs $tar "${remote}:$remoteTar"
if ($LASTEXITCODE -ne 0) {
  Write-Host "[x] upload failed (exit $LASTEXITCODE)"
  exit $LASTEXITCODE
}

# ---------------------------------------------------------------------------
# 5) unpack on the server (new dir first, then swap, old one kept as .old)
# ---------------------------------------------------------------------------
Write-Host ('[5/5] unpacking into ' + $RemoteDir + ' ...')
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

# --- cleanup ---------------------------------------------------------------
Remove-Item $tar -Force -ErrorAction SilentlyContinue
if ($askpass) {
  Remove-Item $askpass -Force -ErrorAction SilentlyContinue
  Remove-Item Env:\AIA_DEPLOY_PASSWORD -ErrorAction SilentlyContinue
  Remove-Item Env:\SSH_ASKPASS -ErrorAction SilentlyContinue
  Remove-Item Env:\SSH_ASKPASS_REQUIRE -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host ('[OK] deployed to ' + $RemoteDir)
Write-Host ('     nginx needs: location ' + $SubPath + ' { ... try_files $uri $uri/ ' + $SubPath + 'index.html; }')
exit 0
