@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if not errorlevel 1 goto hasnode
if exist "%ProgramFiles%\nodejs\node.exe" goto addpath
where winget >nul 2>nul
if errorlevel 1 goto manual
echo Chua co Node.js, dang cai ban LTS. Neu Windows hoi quyen, bam Yes.
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
if not exist "%ProgramFiles%\nodejs\node.exe" goto manual
:addpath
set "PATH=%ProgramFiles%\nodejs;%APPDATA%\npm;%PATH%"
goto hasnode
:manual
echo Khong tu cai duoc Node.js. Hay cai ban LTS tu trang vua mo, roi chay lai file nay.
start "" https://nodejs.org
pause
exit /b 1
:hasnode
if not exist node_modules\mineflayer call npm install mineflayer socks
if not exist node_modules\mineflayer (echo Cai thu vien that bai & pause & exit /b 1)
call run.bat
