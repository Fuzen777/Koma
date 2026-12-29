@echo off
rem Builds Koma Dev as an optimized app in D:\Dev\Apps\Koma Dev and opens it. The daily Koma and the agents that use it keep running, untouched.
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\..\Publish-Portable.ps1" -Project "%~dp0.." -AppName "Koma" -Dev -Destination "%~1"
exit /b %errorlevel%
