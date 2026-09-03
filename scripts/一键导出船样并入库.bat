@echo off
REM ASCII-only launcher. Logic lives in ship_export_pipeline.py
cd /d "%~dp0"
set "EXIT_CODE=0"

REM ============================================================
REM Default: auto-detect the currently logged-in SAP account.
REM Optional:  一键导出船样并入库.bat SD010
REM ============================================================
set "SAP_SHIP_USER="
set "SAP_REQUIRED_USER="
set "USER_ARGS="
if not "%~1"=="" (
  set "SAP_SHIP_USER=%~1"
  set "SAP_REQUIRED_USER=%~1"
  set "USER_ARGS=--user %~1"
)

set "PYTHON_CMD="
python --version >nul 2>&1
if %errorlevel% equ 0 set "PYTHON_CMD=python"
if not defined PYTHON_CMD (
    py -3 --version >nul 2>&1
    if %errorlevel% equ 0 set "PYTHON_CMD=py -3"
)
if not defined PYTHON_CMD (
    echo [ERROR] Python 3 not found.
    echo Install: https://www.python.org/downloads/
    set "EXIT_CODE=1"
    goto :END
)

echo [INFO] Starting ship sample export pipeline...
echo [INFO] Keep SAP GUI open and logged in ^(Easy Access^).
echo [INFO] First-time tip: if SAP still asks to allow script, fully restart SAP Logon once.
if defined SAP_SHIP_USER (
  echo [INFO] Will use SAP account: %SAP_SHIP_USER%
) else (
  echo [INFO] Will auto-detect the current SAP login account.
)
echo.

%PYTHON_CMD% ship_export_pipeline.py %USER_ARGS%
set "EXIT_CODE=%errorlevel%"

echo.
if not "%EXIT_CODE%"=="0" (
    echo [FAIL] Pipeline exit code: %EXIT_CODE%
) else (
    echo [OK] Pipeline finished.
)

:END
echo.
echo Press any key to close...
pause >nul
exit /b %EXIT_CODE%
