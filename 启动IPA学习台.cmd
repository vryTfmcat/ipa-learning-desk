@echo off
chcp 65001 >nul
setlocal
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"
set "IPA_PYTHON=%USERPROFILE%\miniforge3\python.exe"
if not exist "%IPA_PYTHON%" (
  echo 未找到 Python：%IPA_PYTHON%
  pause
  exit /b 1
)
cd /d "%~dp0"
"%IPA_PYTHON%" "%~dp0launch.py" %*
set "IPA_RESULT=%ERRORLEVEL%"
if not "%IPA_RESULT%"=="0" pause
exit /b %IPA_RESULT%
