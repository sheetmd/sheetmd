@echo off
REM Double-click to start the SheetMD watcher and choose a folder, or drop a folder on this file.
where node >nul 2>nul || (echo Node.js is not installed. Get version 20 or newer from https://nodejs.org & pause & exit /b 1)
node "%~dp0watcher.mjs" %*
if errorlevel 1 pause
