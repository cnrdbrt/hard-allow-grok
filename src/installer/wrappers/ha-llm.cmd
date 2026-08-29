@echo off
setlocal
if not defined HA_DIR set "HA_DIR=%USERPROFILE%\.grok\hard-allow"
set "INVOKED=%~n0"
if /I "%INVOKED%"=="ha-llm" set "INVOKED=claude"
node "%HA_DIR%\llms\launch.mjs" --llm %INVOKED% %*
exit /b %ERRORLEVEL%
