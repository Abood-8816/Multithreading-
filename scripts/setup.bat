@echo off
setlocal
call "%~dp0windows-env.bat"
"%SEARCH_ENGINE_PYTHON%" "%~dp0windows_setup.py"
exit /b %errorlevel%
