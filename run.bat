@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 set "PATH=%ProgramFiles%\nodejs;%PATH%"
if not exist bot.js (echo Khong thay bot.js trong thu muc nay & pause & exit /b 1)
if not exist node_modules\mineflayer (echo Chua cai thu vien, hay chay start.bat truoc & pause & exit /b 1)
set FAILS=0
:run
node --max-old-space-size=768 bot.js
if %errorlevel% equ 0 goto end
set /a FAILS+=1
if %FAILS% geq 5 goto end
echo Bot bi tat bat thuong, chay lai sau 15 giay...
timeout /t 15 /nobreak >nul
goto run
:end
pause
