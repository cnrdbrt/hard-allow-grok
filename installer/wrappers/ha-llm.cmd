@echo off
setlocal
if not defined HA_DIR set "HA_DIR=%USERPROFILE%\.grok\hard-allow"
set "INVOKED=%~n0"
if /I "%INVOKED%"=="ha-llm" if defined HA_ENTRY (set "INVOKED=%HA_ENTRY%") else set "INVOKED=claude"
node "%HA_DIR%\llms\launch.mjs" --llm %INVOKED% %*
exit /b %ERRORLEVEL%
