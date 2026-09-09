@echo off
setlocal
set "HA=%USERPROFILE%\.grok\hard-allow"
if exist "%HA%\disarm.mjs" (
  where node >nul 2>&1 && node "%HA%\disarm.mjs" && node "%HA%\sync-claude-code.mjs" --disarm
)
if exist "%HA%\active.env" del /f /q "%HA%\active.env"
if exist "%HA%\active.env.cmd" del /f /q "%HA%\active.env.cmd"
if exist "%HA%\ARMED" del /f /q "%HA%\ARMED"
echo [ha] HARD ALLOW disarmed. Restart Claude Code.
endlocal
