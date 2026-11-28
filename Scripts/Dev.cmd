@echo off
rem Starts Koma in development: Vite reloads the UI live and Cargo rebuilds Rust changes.
cd /d "%~dp0..\koma" || exit /b 1
call npm run tauri dev
