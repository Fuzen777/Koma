@echo off
rem Starts Koma Dev beside the daily Koma, on its own copies of the boards: Vite reloads the UI live (with local Fuzen-Kit JS/CSS) and Cargo rebuilds Rust changes. Pass -LocalRust for local Fuzen-Kit Rust crates.
if exist "%~dp0..\..\Start-Dev.ps1" (
    powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0..\..\Start-Dev.ps1" -Project "%~dp0.." -AppName "Koma" %*
    exit /b %errorlevel%
)
cd /d "%~dp0..\koma" || exit /b 1
call npm run tauri dev -- --config src-tauri/tauri.dev.conf.json
