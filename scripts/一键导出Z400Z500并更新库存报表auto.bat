@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "PYTHON_CMD="
python --version >nul 2>&1
if %errorlevel% equ 0 set "PYTHON_CMD=python"
if not defined PYTHON_CMD (
    py -3 --version >nul 2>&1
    if %errorlevel% equ 0 set "PYTHON_CMD=py -3"
)
if not defined PYTHON_CMD (
    echo [ERROR] Python 3 was not found.
    echo Install: https://www.python.org/downloads/
    pause
    exit /b 1
)

echo [INFO] 专项：ZMMR001 Z400 / Z500（评估类分开导，不随日常一键导出）
echo [INFO] Locs 8301+4101+4301 each — deep-dive only; does NOT rebuild sheet1/ZPPR.
echo [INFO] Please keep SAP GUI open.
echo.

%PYTHON_CMD% sap_preflight.py
set "PREFLIGHT_CODE=%errorlevel%"
if not "%PREFLIGHT_CODE%"=="0" (
    echo.
    echo [FAIL] Preflight failed. Exit code: %PREFLIGHT_CODE%
    pause
    exit /b %PREFLIGHT_CODE%
)

REM 同一会话内两次查询：Z400、Z500 各带全库位，再合并进库存页签
%PYTHON_CMD% sap_export.py ZMMR001_Z400_Z500
set "EXIT_CODE=%errorlevel%"

echo.
if not "%EXIT_CODE%"=="0" (
    echo [FAIL] SAP export failed. Exit code: %EXIT_CODE%
    pause
    exit /b %EXIT_CODE%
)

echo [OK] Export finished (ZHONGJT_Z400_* + ZHONGJT_Z500_*).
echo [INFO] Writing ZMMR into inventory auto sheet4 only (main report sheets untouched)...
%PYTHON_CMD% build_auto_excel_com.py inventory-z400-only
if %errorlevel% neq 0 (
    echo [FAIL] Dedicated auto update failed.
    pause
    exit /b 1
)

echo.
echo [OK] Deep-dive Z400/Z500 sheet updated (inventory structure sheets unchanged).
pause
