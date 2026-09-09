@echo off
setlocal EnableExtensions EnableDelayedExpansion
set "HA=%USERPROFILE%\.grok\hard-allow"
set "SELFBIN=%USERPROFILE%\.grok\bin"
set "REAL="
if exist "%HA%\claude-real.txt" set /p REAL=<"%HA%\claude-real.txt"
if defined CLAUDE_REAL set "REAL=%CLAUDE_REAL%"

set "HA_MODE=0"
if /I "%~1"=="--ha" set "HA_MODE=1"
if /I "%~1"=="--hard-allow" set "HA_MODE=1"
if /I "%~1"=="--hard-allow=reuse" set "HA_MODE=1"
if /I "%~1"=="--ha-off" (
  if exist "%HA%\active.env" del /f /q "%HA%\active.env"
  if exist "%HA%\active.env.cmd" del /f /q "%HA%\active.env.cmd"
  if exist "%HA%\ARMED" del /f /q "%HA%\ARMED"
  echo [ha] disarmed. Restart Claude Code.
  exit /b 0
)

if "%HA_MODE%"=="1" (
  shift
  if exist "%HA%\active.env.cmd" call "%HA%\active.env.cmd"
  if not defined GROK_HARD_ALLOW_ACTIVE (
    echo [ha] HA not armed. Run HA-ClaudeCode-Setup.exe first.
    exit /b 2
  )
)

if not defined REAL (
  echo [ha] real claude CLI not recorded. Re-run HA-ClaudeCode-Setup.exe
  exit /b 127
)

REM %* after shift is unreliable on cmd — rebuild rest
set "REST="
:loop
if "%~1"=="" goto run
set "REST=!REST! %1"
shift
goto loop
:run
"%REAL%" !REST!
exit /b %ERRORLEVEL%
