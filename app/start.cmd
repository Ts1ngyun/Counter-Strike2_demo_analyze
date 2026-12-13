@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
if errorlevel 1 (pause & exit /b 1)
"%~dp0.venv\Scripts\python.exe" -X utf8 "%~dp0scripts\open_window.py"
if errorlevel 1 start "" http://127.0.0.1:8765
