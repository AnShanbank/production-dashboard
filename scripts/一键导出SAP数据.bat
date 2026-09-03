@echo off

chcp 65001 >nul

cd /d "%~dp0"

set "PIPELINE_LOCK=%~dp0..\.build-data.lock"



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



echo [INFO] Starting SAP export...

echo %date% %time%>"%PIPELINE_LOCK%"

echo [INFO] Please keep SAP GUI open.

echo [INFO] 日常导出不含全量 Z400/Z500。AABI 会另导 Z100/Z500 三颗料；真正可用请另跑: 一键导出Z400Z500并更新库存报表auto.bat

REM 产量/库存一键导出固定用 PP001，避免多开 SD010 时误用第一个会话

if not defined SAP_EXPORT_USER set "SAP_EXPORT_USER=PP001"

echo [INFO] SAP_EXPORT_USER=%SAP_EXPORT_USER%

echo.



%PYTHON_CMD% sap_preflight.py

set "PREFLIGHT_CODE=%errorlevel%"

if not "%PREFLIGHT_CODE%"=="0" (

    echo.

    echo [FAIL] Preflight failed. Exit code: %PREFLIGHT_CODE%

    call :clear_lock

    pause

    exit /b %PREFLIGHT_CODE%

)



%PYTHON_CMD% sap_export.py

set "EXIT_CODE=%errorlevel%"



echo.

if not "%EXIT_CODE%"=="0" (

    echo [FAIL] SAP export failed. Exit code: %EXIT_CODE%

    call :clear_lock

    pause

    exit /b %EXIT_CODE%

)



echo [OK] Export finished.

echo [OK] Output: ..\1.数据源\SAP导出\

echo.

echo [INFO] Building auto excel files...

%PYTHON_CMD% build_auto_excel_com.py

if %errorlevel% neq 0 (

    echo [FAIL] Auto Excel build failed.

    call :clear_lock

    pause

    exit /b 1

)



echo.

echo [INFO] Checking formulas...

%PYTHON_CMD% check_formulas_com.py

if %errorlevel% neq 0 (

    echo [FAIL] Formula check failed.

    call :clear_lock

    pause

    exit /b 1

)



echo.

echo [INFO] Checking field mapping (headers)...

%PYTHON_CMD% check_field_mapping.py

if %errorlevel% neq 0 (

    echo [WARN] Field mapping check failed (headers). Data may still be usable, but mapping should be reviewed.

    call :clear_lock

    pause

    exit /b 1

)



echo.

echo [INFO] 生成浏览器数据 data.js（含染颜料关键中间体 / 库存走势）...

cd ..

node build-data.js

if %errorlevel% neq 0 (

    echo [FAIL] build-data.js 失败，Excel 已更新但看板数据未刷新

    call :clear_lock

    pause

    exit /b 1

)



call :clear_lock

echo.

echo [OK] Auto build + checks + data.js finished.

echo.

echo =============================================

echo   完成！刷新浏览器即可看到最新数据：

echo   http://localhost:5500

echo   （若未启动服务器，先运行 scripts\启动服务器.bat）

echo =============================================

pause

exit /b 0



:clear_lock

if exist "%PIPELINE_LOCK%" del /f /q "%PIPELINE_LOCK%"

goto :eof


