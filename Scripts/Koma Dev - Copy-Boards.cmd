@echo off
rem Copies the boards of every project Koma tracks into Koma Dev, never the other way. Close Koma Dev first. Its previous copies are kept beside the new ones.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Copy-Boards-To-Dev.ps1" %*
exit /b %errorlevel%
