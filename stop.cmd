@echo off
rem Stops the stacktally server for the default data folder (or the one in STACKTALLY_DATA).
set "ROOT=%~dp0"
cd /d "%ROOT%"
node bin\stacktally.js stop %*
