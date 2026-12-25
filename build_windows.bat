@echo off
setlocal
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm are required to build the application.
  exit /b 1
)

set "PYTHON="
where py >nul 2>nul
if not errorlevel 1 (
  set "PYTHON=py -3"
) else (
  where python >nul 2>nul
  if not errorlevel 1 set "PYTHON=python"
)
if not defined PYTHON (
  echo Python 3 was not found. Install Python and add it to PATH.
  exit /b 1
)

set "BUILD_DIR=%CD%\build"
set "BUILD_TMP=%TEMP%\lpc-spritesheet-build-%RANDOM%-%RANDOM%"
mkdir "%BUILD_DIR%" 2>nul
mkdir "%BUILD_TMP%" || exit /b 1

%PYTHON% -m venv "%BUILD_TMP%\venv"
if errorlevel 1 goto :fail
set "VENV_PYTHON=%BUILD_TMP%\venv\Scripts\python.exe"
"%VENV_PYTHON%" -m pip install --upgrade pip
if errorlevel 1 goto :fail
"%VENV_PYTHON%" -m pip install -r requirements.txt pyinstaller
if errorlevel 1 goto :fail

call npm run build
if errorlevel 1 goto :fail
set "DESKTOP_ICON_DIR=%BUILD_TMP%\icons"
call npm run desktop:icons
if errorlevel 1 goto :fail

"%VENV_PYTHON%" -m PyInstaller ^
  --noconfirm ^
  --clean ^
  --onefile ^
  --windowed ^
  --name LPC-Spritesheet-Character-Generator ^
  --icon "%BUILD_TMP%\icons\app.ico" ^
  --distpath "%BUILD_DIR%" ^
  --workpath "%BUILD_TMP%\work" ^
  --specpath "%BUILD_TMP%" ^
  --add-data "%CD%\dist;dist" ^
  --add-data "%BUILD_TMP%\icons\app.ico;assets" ^
  --collect-all webview ^
  --hidden-import webview.platforms.edgechromium ^
  desktop_app.py
if errorlevel 1 goto :fail

if not exist "%BUILD_DIR%\LPC-Spritesheet-Character-Generator.exe" (
  echo PyInstaller did not create the expected executable.
  goto :fail
)

rmdir /s /q "%BUILD_TMP%"
echo Windows executable created: "%BUILD_DIR%\LPC-Spritesheet-Character-Generator.exe"
exit /b 0

:fail
set "BUILD_EXIT_CODE=%ERRORLEVEL%"
if "%BUILD_EXIT_CODE%"=="0" set "BUILD_EXIT_CODE=1"
if exist "%BUILD_TMP%" rmdir /s /q "%BUILD_TMP%"
exit /b %BUILD_EXIT_CODE%
