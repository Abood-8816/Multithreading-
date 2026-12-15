@echo off
rem Called by the other scripts; keep changes in their SETLOCAL environment.
cd /d "%~dp0.."
if defined JAVA_HOME if exist "%JAVA_HOME%\bin\javac.exe" set "PATH=%JAVA_HOME%\bin;%PATH%"
if not defined JAVA_HOME for /d %%J in ("%ProgramFiles%\Java\jdk-*") do if exist "%%~J\bin\javac.exe" set "JAVA_HOME=%%~J"
if defined JAVA_HOME set "PATH=%JAVA_HOME%\bin;%PATH%"
where gcc.exe >nul 2>nul
if errorlevel 1 if exist "C:\msys64\mingw64\bin\gcc.exe" set "PATH=C:\msys64\mingw64\bin;%PATH%"
if not defined SEARCH_ENGINE_PYTHON for /d %%P in ("%LocalAppData%\Programs\Python\Python3*") do if exist "%%~P\python.exe" set "SEARCH_ENGINE_PYTHON=%%~P\python.exe"
if not defined SEARCH_ENGINE_PYTHON for /d %%P in ("%USERPROFILE%\AppData\Local\Programs\Python\Python3*") do if exist "%%~P\python.exe" set "SEARCH_ENGINE_PYTHON=%%~P\python.exe"
if not defined SEARCH_ENGINE_PYTHON set "SEARCH_ENGINE_PYTHON=python"
exit /b 0
