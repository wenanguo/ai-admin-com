@echo off
REM ============================================================================
REM  build-release.bat - build the static artifact for a PUBLIC release (Windows)
REM
REM  Usage:
REM    scripts\release\build-release.bat            -> root deploy (/)
REM    scripts\release\build-release.bat /web2/     -> sub-path deploy (/web2/)
REM    scripts\release\build-release.bat web2       -> same (normalized to /web2/)
REM
REM  Output: frontend\dist\  (index.html + hashed assets)
REM
REM  WHY PUBLIC_PATH MATTERS:
REM    without it, assets are referenced from the ROOT path (/_project__frontend_x.css)
REM    => on a sub-path site (https://host/web2/) the browser asks the ROOT for them
REM    => nginx falls back to index.html (text/html)
REM    => browser refuses: "MIME type ('text/html') is not executable".
REM    With it, references become /web2/_project__frontend_x.css => works.
REM
REM  NOTE: do NOT run "PUBLIC_PATH=/web2/ npm run build" from Git Bash:
REM    MSYS rewrites a leading-slash value into "C:/Program Files/Git/web2/".
REM    This script uses cmd semantics => no rewriting.
REM
REM  No credentials are involved in the build step.
REM
REM  NOTE: the flow uses goto labels instead of if-blocks on purpose:
REM    a parenthesized if-block right after `call npm run build` makes cmd
REM    swallow the following lines (the build output is long => easy to miss).
REM ============================================================================
setlocal EnableDelayedExpansion

set "REPO_ROOT=%~dp0..\.."
for %%I in ("%REPO_ROOT%") do set "REPO_ROOT=%%~fI"
if not exist "%REPO_ROOT%\frontend\package.json" goto :no_repo
pushd "%REPO_ROOT%"

REM -- sub path (empty = root) -------------------------------------------------
set "RAW=%~1"
if "%RAW%"=="" set "RAW=/"
for /f "usebackq delims=" %%P in (`powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO_ROOT%\scripts\release\normalize-public-path.ps1" -Raw "%RAW%"`) do set "PUBLIC_PATH=%%P"
if not defined PUBLIC_PATH set "PUBLIC_PATH=/"

echo ============================================================
echo  Public release build
echo    repo    : %REPO_ROOT%
echo    sub path: %PUBLIC_PATH%
echo ============================================================

REM -- node version baseline (this repo needs >= 24.9) -------------------------
where node >nul 2>&1
if errorlevel 1 goto :no_node
for /f "tokens=*" %%V in ('node -v') do set "NODE_V=%%V"
set "NODE_NUM=!NODE_V:v=!"
for /f "tokens=1,2 delims=." %%A in ("!NODE_NUM!") do (
  set "NODE_MAJOR=%%A"
  set "NODE_MINOR=%%B"
)
if !NODE_MAJOR! LSS 24 goto :node_too_old
if !NODE_MAJOR! EQU 24 if !NODE_MINOR! LSS 9 goto :node_too_old
echo [1/3] node !NODE_V!  OK

REM -- build ------------------------------------------------------------------
echo [2/3] building frontend\dist ...
set "PUBLIC_PATH=%PUBLIC_PATH%"
pushd frontend
call npm run build
set "BUILD_EXIT=%ERRORLEVEL%"
popd
if not "%BUILD_EXIT%"=="0" goto :build_failed

REM -- self check: every asset reference carries the sub path prefix -----------
echo [3/3] checking asset references in dist\index.html ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%REPO_ROOT%\scripts\release\verify-release.ps1" -Dist "%REPO_ROOT%\frontend\dist" -Prefix "%PUBLIC_PATH%"
if errorlevel 1 goto :verify_failed

echo.
echo ============================================================
echo  [OK] artifact: %REPO_ROOT%\frontend\dist\
echo  upload its CONTENT to the site path: %PUBLIC_PATH%
echo  nginx needs: location %PUBLIC_PATH% { ... try_files $uri $uri/ %PUBLIC_PATH%index.html; }
echo ============================================================
popd
endlocal
exit /b 0

:no_repo
echo [x] frontend\package.json not found under "%REPO_ROOT%"
exit /b 1

:no_node
echo [x] node not found - install Node 24.9 or newer first
exit /b 1

:node_too_old
echo [x] Node !NODE_V! is too old - need 24.9 or newer
popd
exit /b 1

:build_failed
echo [x] build failed (exit %BUILD_EXIT%)
popd
exit /b %BUILD_EXIT%

:verify_failed
echo [x] self check failed - do NOT publish this artifact
popd
exit /b 1
