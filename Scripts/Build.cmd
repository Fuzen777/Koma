@echo off
rem Builds the release Koma app and its per-user NSIS installer in the configured Cargo target directory.
cd /d "%~dp0..\koma" || exit /b 1
call npm run tauri build
