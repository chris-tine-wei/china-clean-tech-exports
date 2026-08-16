@echo off
cd /d "%~dp0"
where python >nul 2>nul && (python "%~dp0serve.py") || (python3 "%~dp0serve.py")
pause
