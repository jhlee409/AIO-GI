@echo off
setlocal DisableDelayedExpansion
title AIO-GI
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start-AioGi.ps1" %*
if errorlevel 1 (
  echo AIO-GI could not start. Please send the error above to the project administrator.
  pause
)
endlocal
