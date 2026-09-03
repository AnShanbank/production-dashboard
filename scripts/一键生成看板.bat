@echo off
chcp 65001 >nul
cd /d "%~dp0.."

set "PYTHON_CMD="
python --version >nul 2>&1
if %errorlevel% equ 0 set "PYTHON_CMD=python"
if not defined PYTHON_CMD (
    py -3 --version >nul 2>&1
    if %errorlevel% equ 0 set "PYTHON_CMD=py -3"
)
if not defined PYTHON_CMD (
    echo [错误] 未找到 Python 3
    pause
    exit /b 1
)

echo =============================================
echo   自动生成生产运营看板 ^& 库存报表
echo   %date% %time%
echo =============================================
echo.

:: 检查 SAP 导出数据
if not exist "1.数据源\SAP导出\CHANLIANG_*.XLSX" (
    if not exist "1.数据源\SAP导出\CHANLIANG_*.xlsx" (
        echo [错误] 未找到 SAP 导出文件，请先运行 SAP 数据导出
        pause
        exit /b 1
    )
)

echo [1/2] 从 SAP 原始数据生成 Excel 看板...
cd scripts
%PYTHON_CMD% build_auto_excel_com.py
if %errorlevel% neq 0 (
    echo [失败] 看板生成出错，请检查上方错误信息
    pause
    exit /b 1
)
cd ..

echo.
echo [2/2] 生成浏览器数据文件（测试模式）...
node build-data.js --auto
if %errorlevel% neq 0 (
    echo [警告] build-data.js --auto 失败，但看板文件已生成
)

echo.
echo =============================================
echo   完成！生成文件：
echo   1.数据源\制造一部\生产中心运营看板_auto.xlsx
echo   1.数据源\制造二部\生产中心运营看板-制造二部_auto.xlsx
echo   1.数据源\制造一部\26年库存报表_auto.xlsx
echo =============================================
pause
