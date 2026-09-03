@echo off
chcp 65001 >nul
cd /d "%~dp0.."

echo =============================================
echo   供应链数据一键更新（完整流程）
echo   %date% %time%
echo =============================================
echo.

echo [1/4] 从 SAP 导出最新数据（日常不含 Z400/Z500）...
cd scripts
set "PYTHON_CMD="
python --version >nul 2>&1
if %errorlevel% equ 0 set "PYTHON_CMD=python"
if not defined PYTHON_CMD (
    py -3 --version >nul 2>&1
    if %errorlevel% equ 0 set "PYTHON_CMD=py -3"
)
if not defined PYTHON_CMD (
    echo [警告] 未找到 Python，跳过 SAP 导出。
    cd ..
    goto after_sap_export
)
echo [INFO] 真正可用深挖请另跑: 一键导出Z400Z500并更新库存报表auto.bat
%PYTHON_CMD% sap_export.py
if %errorlevel% neq 0 (
    echo [警告] SAP 导出部分失败，继续处理已有文件...
)
cd ..

:after_sap_export

echo.
echo [2/4] 检查依赖...
where node >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未找到 Node.js（build-data.js 需要）
    pause
    exit /b 1
)

echo.
echo [3/4] 生成自动版 Excel 看板 + 库存报表...
%PYTHON_CMD% scripts\build_auto_excel_com.py
if %errorlevel% neq 0 (
    echo [失败] Excel 生成出错！
    pause
    exit /b 1
)

echo.
echo [3.5/4] 校验关键公式是否被破坏...
%PYTHON_CMD% scripts\check_formulas_com.py
if %errorlevel% neq 0 (
    echo [失败] 公式校验未通过，请查看上方报告（哪张表/哪一列有问题）
    pause
    exit /b 1
)

echo.
echo [4/4] 生成浏览器数据文件 data_auto.js...
node build-data.js --auto
if %errorlevel% neq 0 (
    echo [失败] build-data.js --auto 失败！
    pause
    exit /b 1
)

echo.
echo =============================================
echo   完成！查看效果：
echo   启动服务器: scripts\启动服务器.bat
echo   测试模式:   http://localhost:5500/production-assistant.html?auto=1
echo =============================================
pause
