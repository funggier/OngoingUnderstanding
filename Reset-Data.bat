@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0bin\node\node.exe" set "PATH=%~dp0bin\node;%PATH%"
node "%~dp0src\admin.mjs" reset %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" echo Action did not complete.
if /I not "%OU_NO_PAUSE%"=="1" pause
exit /b %RC%
