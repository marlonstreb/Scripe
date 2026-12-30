@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File desktop\build.ps1
pause
