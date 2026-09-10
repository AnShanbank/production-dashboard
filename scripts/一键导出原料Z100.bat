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
    pause
    exit /b 1
)

echo [INFO] 专项：ZMMR001 原料监控 Z100（与 Z400/Z500 分开）
echo [INFO] 库位：不限（全量导出，下游按监控库位清洗）
echo [INFO] 布局：KC / cccc
echo [INFO] 请保持 SAP GUI 已登录。
echo.

%PYTHON_CMD% sap_preflight.py
set "PREFLIGHT_CODE=%errorlevel%"
if not "%PREFLIGHT_CODE%"=="0" (
    echo.
    echo [FAIL] Preflight failed. Exit code: %PREFLIGHT_CODE%
    pause
    exit /b %PREFLIGHT_CODE%
)

%PYTHON_CMD% sap_export.py ZMMR001_Z100
set "EXIT_CODE=%errorlevel%"

echo.
if not "%EXIT_CODE%"=="0" (
    echo [FAIL] SAP export failed. Exit code: %EXIT_CODE%
    pause
    exit /b %EXIT_CODE%
)

echo [OK] 已导出 YUANLIAO_Z100_*.XLSX
echo [INFO] 可运行 node build-data.js 刷新原料监控页
pause
