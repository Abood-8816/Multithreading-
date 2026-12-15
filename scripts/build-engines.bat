@echo off
setlocal
call "%~dp0windows-env.bat"
where javac.exe >nul 2>nul
if errorlevel 1 goto missing
where gcc.exe >nul 2>nul
if errorlevel 1 goto missing
if not exist build\java mkdir build\java
javac --release 17 -encoding UTF-8 -d build\java java-engine\*.java
if errorlevel 1 exit /b 1
for /f "delims=" %%V in ('gcc -dumpfullversion -dumpversion') do echo GCC %%V> build\c-toolchain.txt
for %%M in (sequential parallel) do (
    gcc -std=c17 -D_POSIX_C_SOURCE=200809L -O3 -Wall -Wextra -Wpedantic -Werror -pthread -static "c-engine\%%M_search.c" c-engine\search_worker.c c-engine\search_engine.c -o "build\c-%%M.exe"
    if errorlevel 1 exit /b 1
)
exit /b 0
:missing
echo Install Java JDK 17+ and MinGW-w64 GCC with winpthreads, then retry. 1>&2
exit /b 1
