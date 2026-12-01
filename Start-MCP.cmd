@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0bin\node\node.exe" set "PATH=%~dp0bin\node;%PATH%"
where node.exe >nul 2>nul
if errorlevel 1 (echo Node.js 24+ not found. Place portable node.exe in bin\node\& exit /b 2)
node "%~dp0src\mcp.mjs"
exit /b %ERRORLEVEL%
