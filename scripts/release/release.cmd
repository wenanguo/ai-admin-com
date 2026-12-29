@echo off
REM ============================================================================
REM  release.cmd - one command for a PUBLIC release (Windows)
REM
REM  Usage:
REM    scripts\release\release.cmd                              -> build + self check only
REM    scripts\release\release.cmd /web2/                       -> build + self check (/web2/)
REM    scripts\release\release.cmd /web2/ -Server 1.2.3.4 -User root ^
REM        -RemoteDir /var/www/pmdict/dist2                    -> build + check + deploy
REM
REM  It just forwards everything to release.ps1 (the real implementation).
REM
REM  NOTE: this file MUST use CRLF line endings (LF makes cmd mis-parse).
REM ============================================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0release.ps1" %*
exit /b %ERRORLEVEL%
