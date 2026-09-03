@echo off
chcp 65001 >nul
echo =========================================
echo   订单匹配跟进助手 集成脚本 (Windows)
echo =========================================
echo.

set SCRIPT_DIR=%~dp0
set SCM_DIR=D:\曹金裕\供应链生产预警系统

echo 供应链预警系统目录: %SCM_DIR%
echo.

REM 检查目录是否存在
if not exist "%SCM_DIR%" (
    echo 错误: 供应链预警系统目录不存在: %SCM_DIR%
    echo 请修改脚本中的 SCM_DIR 变量为正确路径
    pause
    exit /b 1
)

REM Step 1: 创建目录结构
echo [1/6] 创建目录结构...
cd /d "%SCM_DIR%"
if not exist "ship_assistant" mkdir ship_assistant
if not exist "ship_assistant\data" mkdir ship_assistant\data
if not exist "ship_assistant\docs" mkdir ship_assistant\docs
if not exist "ship_assistant\scripts" mkdir ship_assistant\scripts
if not exist "ship_assistant\src\ship_assistant" mkdir ship_assistant\src\ship_assistant
if not exist "ship_assistant\output" mkdir ship_assistant\output
echo   √ 目录创建完成
echo.

REM Step 2: 复制文件
echo [2/6] 复制文件...
copy "%SCRIPT_DIR%requirements.txt" ship_assistant\
copy "%SCRIPT_DIR%README.md" ship_assistant\
copy "%SCRIPT_DIR%src\ship_assistant\__init__.py" ship_assistant\src\ship_assistant\
copy "%SCRIPT_DIR%src\ship_assistant\core.py" ship_assistant\src\ship_assistant\
copy "%SCRIPT_DIR%scripts\*.py" ship_assistant\scripts\
copy "%SCRIPT_DIR%docs\*.md" ship_assistant\docs\
copy "%SCRIPT_DIR%server_with_ship.js" ship_assistant\
echo   √ 文件复制完成
echo.

REM Step 3: 备份原 server.js
echo [3/6] 备份原 server.js...
if exist "server.js" (
    for /f "tokens=2 delims==" %%I in ('wmic os get localdatetime /value') do set datetime=%%I
    set datetime=%datetime:~0,8%_%datetime:~8,6%
    copy server.js server.js.backup.%datetime%
    echo   √ 已备份为: server.js.backup.*
) else (
    echo   ! 未找到 server.js，跳过备份
)
echo.

REM Step 4: 安装 Python 依赖（可选）
echo [4/6] 安装 Python 依赖...
cd ship_assistant
pip install -r requirements.txt
if errorlevel 1 (
    echo   ! 依赖安装可能失败，请手动运行: pip install -r requirements.txt
) else (
    echo   √ 依赖安装完成
)
echo.

REM Step 5: 初始化数据库
echo [5/6] 初始化数据库...
python scripts\init_secure_databases.py
if errorlevel 1 (
    echo   ! 数据库初始化可能失败，请手动运行
) else (
    echo   √ 数据库初始化完成
)
echo.

REM Step 6: 导入示例数据
echo [6/6] 导入示例船样数据...
if exist "..\1.数据源\船样\船样.xlsx" (
    python scripts\import_ship_sample.py --file "..\1.数据源\船样\船样.xlsx" --snapshot-date "2026-06-25"
    if errorlevel 1 echo   ! 导入失败，请手动导入
) else (
    echo   ! 未找到船样.xlsx，跳过导入
)

if exist "..\1.数据源\船样\船样2.xlsx" (
    python scripts\import_ship_sample.py --file "..\1.数据源\船样\船样2.xlsx" --snapshot-date "2026-06-26"
    if errorlevel 1 echo   ! 导入失败，请手动导入
) else (
    echo   ! 未找到船样2.xlsx，跳过导入
)
echo   √ 示例数据导入完成
echo.

echo =========================================
echo   集成完成！
echo =========================================
echo.
echo 下一步操作：
echo 1. 查看 ship_assistant\server_with_ship.js
echo 2. 根据需要替换或扩展原有的 server.js
echo 3. 启动服务: cd %SCM_DIR% ^&^& node server.js
echo 4. 访问: http://localhost:5500
echo.
echo 详细文档请参考: %SCRIPT_DIR%INTEGRATION_GUIDE.md
echo.
pause
