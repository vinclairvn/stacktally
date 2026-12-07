@echo off
rem Double-click to open stacktally. Works from the unzipped release (next to bin\) and from scripts\launch\ in a clone.
rem Data folder: STACKTALLY_DATA if set, else %LOCALAPPDATA%\StackTally.
set "ROOT=%~dp0"
if not exist "%ROOT%bin\stacktally.js" set "ROOT=%~dp0..\..\"
cd /d "%ROOT%"
where node >nul 2>nul
if errorlevel 1 (
  echo stacktally needs Node.js 22 or newer: https://nodejs.org
  pause
  exit /b 1
)
node -e "process.exit(parseInt(process.versions.node)>=22?0:1)" >nul 2>nul
if errorlevel 1 (
  echo stacktally needs Node.js 22 or newer. Download it from https://nodejs.org
  pause
  exit /b 1
)
node bin\stacktally.js %*
if errorlevel 1 pause
