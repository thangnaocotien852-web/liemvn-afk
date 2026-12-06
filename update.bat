@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"
set "URL=https://raw.githubusercontent.com/thangnaocotien852-web/liemvn-afk/main"
if not "%~1"=="" set "URL=%~1"
set "TMPD=%TEMP%\liemvn-upd"
rmdir /s /q "%TMPD%" 2>nul
mkdir "%TMPD%"
echo Dang tai ban moi tu GitHub...
for %%F in (bot.js web-viewer.js license.js license-pub.json start.bat run.bat pixel-banner.js ram-stats.js config.example.json) do (
  curl.exe -fsSL "%URL%/%%F" -o "%TMPD%\%%F"
  if errorlevel 1 (del "%TMPD%\%%F" 2>nul) else echo   Da tai %%F
)
for %%F in (bot.js web-viewer.js license.js license-pub.json) do (
  if not exist "%TMPD%\%%F" (
    echo Khong tai duoc %%F, huy cap nhat. Kiem tra mang roi chay lai.
    goto fail
  )
)
where node >nul 2>nul
if not errorlevel 1 (
  for %%F in ("%TMPD%\*.js") do (
    node --check "%%F"
    if errorlevel 1 (
      echo File moi bi loi, huy cap nhat.
      goto fail
    )
  )
)
for /f %%i in ('powershell -nologo -command "Get-Date -Format yyyyMMdd-HHmmss"') do set "TS=%%i"
mkdir "backup\%TS%" 2>nul
for %%F in ("%TMPD%\*") do (
  if exist "%%~nxF" copy /y "%%~nxF" "backup\%TS%\" >nul
  move /y "%%F" "%%~nxF" >nul
)
if not exist config.json if exist config.example.json copy /y config.example.json config.json >nul
rmdir /s /q "%TMPD%" 2>nul
echo.
echo Cap nhat xong. Ban cu nam trong backup\%TS%. config.json va key cua ban khong bi dung toi.
if not exist node_modules\mineflayer (
  echo Lan dau: dang cai dat va khoi dong bot...
  call start.bat
) else (
  echo Hay tat bot ^(dong cua so^) neu dang chay, roi mo lai start.bat.
  pause
)
exit /b 0
:fail
rmdir /s /q "%TMPD%" 2>nul
pause
exit /b 1
