@echo off
setlocal DisableDelayedExpansion
if defined npm_node_execpath if exist "%npm_node_execpath%" goto npm_node
set "aioNode="
for %%N in (node.exe) do set "aioNode=%%~$PATH:N"
if defined aioNode goto direct_node
echo Node.js executable not found. Use the AIO-GI start menu or launch npm with an installed Node.js. 1>&2
exit /b 1
:npm_node
"%npm_node_execpath%" %*
exit /b %errorlevel%
:direct_node
"%aioNode%" %*
exit /b %errorlevel%
