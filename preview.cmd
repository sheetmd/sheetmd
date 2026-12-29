@echo off
REM Double-click to preview the SheetMD site at http://localhost:4322
cd /d "%~dp0"
title SheetMD Website Preview (keep this window open)
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org or run:  winget install OpenJS.NodeJS.LTS & pause & exit /b 1)
node -e "const [a]=process.versions.node.split('.').map(Number);process.exit(a>=20?0:1)"
if errorlevel 1 (
  echo.
  echo SheetMD needs Node.js 20 or newer. You have:
  node -v
  echo Update it with:  winget upgrade OpenJS.NodeJS.LTS
  pause
  exit /b 1
)
call npm run dev -- --open
if errorlevel 1 pause
