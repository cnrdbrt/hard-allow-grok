@echo off
setlocal EnableExtensions
set "HA=%USERPROFILE%\.grok\hard-allow"
if exist "%HA%\active.env.cmd" call "%HA%\active.env.cmd"
where claude >nul 2>&1
if errorlevel 1 (
  echo [ha] claude not on PATH. Start Claude Code from the Start menu, or add the CLI to PATH.
  echo [ha] HA is still wired in %%USERPROFILE%%\.claude\settings.json + rules + hooks.
  pause
  exit /b 1
)
REM Re-arm if requested
if /I "%~1"=="--hard-allow" (
  if exist "%HA%\ceremony.mjs" (
    where node >nul 2>&1 && node "%HA%\ceremony.mjs" && node "%HA%\arm.mjs" && node "%HA%\sync-claude-code.mjs"
  ) else (
    echo [ha] Use HA-ClaudeCode-Setup.exe to re-arm if Node is missing.
  )
  shift
)
claude %*
endlocal
