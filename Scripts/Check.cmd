@echo off
rem Checks Rust formatting, Clippy with warnings as errors, workspace tests (which also export ts-rs bindings),
rem and frontend type-check, ESLint, and Vitest checks. Prunes old workspace crate artifacts afterward.
cd /d "%~dp0..\koma" || exit /b 1
call :checks
set "RESULT=%ERRORLEVEL%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Prune-Build.ps1"
exit /b %RESULT%

:checks
cargo fmt --all --check || exit /b 1
cargo clippy --workspace --all-targets -- -D warnings || exit /b 1
cargo test --workspace || exit /b 1
call npm run check || exit /b 1
echo All checks passed.
exit /b 0
