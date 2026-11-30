@echo off
setlocal
cd /d "%~dp0"
node "%~dp0src\admin.mjs" reset %*
if errorlevel 1 (echo Action did not complete.)
pause
