@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0Install-PluginAutostart.ps1" %*
set "PLUGIN_EXIT_CODE=%ERRORLEVEL%"
if /I not "%OU_NO_PAUSE%"=="1" pause
exit /b %PLUGIN_EXIT_CODE%
