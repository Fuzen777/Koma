@echo off
rem Starts Koma Dev beside the daily Koma, on its own copies of the boards: Vite reloads the UI live and Cargo rebuilds Rust changes.
cd /d "%~dp0..\koma" || exit /b 1
call npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
