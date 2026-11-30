@echo off
setlocal
cd /d "%~dp0"
node "%~dp0src\admin.mjs" verify all
pause
