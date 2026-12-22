@echo off
setlocal
set "PYTHON=py -3"
where py.exe >nul 2>nul || set "PYTHON=python"
%PYTHON% -E -s -B -c "import sys; sys.exit(sys.version_info < (3,10))" >nul 2>nul
if errorlevel 1 (
  echo Python 3.10 ou plus recent est requis. Verifie que Python est accessible sur ce PC.
  pause
  exit /b 1
)
set "MODE="
where adb.exe >nul 2>nul
if not errorlevel 1 (
  choice /C ON /M "Relier automatiquement le telephone par USB avec ADB ? O = oui, N = redirection manuelle dans Chrome"
  if not errorlevel 2 set "MODE=--usb"
)
%PYTHON% -E -s -B "%~dp0phone_launcher.py" %MODE%
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
