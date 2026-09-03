@echo off
setlocal enabledelayedexpansion
chcp 65001 >nul
cd /d "%~dp0"

for %%I in ("%~dp0..") do set "ROOT=%%~fI"

REM 获取当前日期
for /f "tokens=1-3 delims=/ " %%a in ('wmic os get localdatetime ^| find "."') do (
  set "DT=%%a"
)
set "YYYY=!DT:~0,4!"
set "MM=!DT:~4,2!"
set "DD=!DT:~6,2!"
set "YYYY_MM_DD=!YYYY!.!MM!.!DD!"
set "YYYY年MM月DD日=!YYYY!年!MM!月!DD!日"

REM 查找最新的物流月看板文件
set "TARGET_XLSX="
for /f "delims=" %%F in ('dir /b /o-d "%ROOT%\1.数据源\物流\事业部供应链各环节效率数据月看板-*.xlsx" 2^>nul') do (
  set "TARGET_XLSX=%ROOT%\1.数据源\物流\%%F"
  goto :found_target
)
echo [错误] 未找到物流月看板文件！
pause
exit /b 1
:found_target

REM 生成auto文件名
set "AUTO_XLSX=%TARGET_XLSX:.xlsx=_auto.xlsx%"
if not exist "%AUTO_XLSX%" (
  set "AUTO_XLSX=%TARGET_XLSX:.XLSX=_auto.XLSX%"
)

set "RECORDINGS_DIR=%~dp0sap-recordings\物流月看板"
set "EXPORT_DIR=%ROOT%\1.数据源\SAP导出\物流月看板"

echo =============================================
echo   物流月看板一键导出
echo   %date% %time%
echo =============================================
echo.

if not exist "%TARGET_XLSX%" (
  echo [错误] 未找到目标文件:
  echo %TARGET_XLSX%
  pause
  exit /b 1
)

if not exist "%EXPORT_DIR%" (
  mkdir "%EXPORT_DIR%"
)

where cscript >nul 2>&1
if %errorlevel% neq 0 (
  echo [错误] 未找到 cscript，无法执行 SAP 录制脚本。
  pause
  exit /b 1
)

set "PYTHON_CMD="
python --version >nul 2>&1
if %errorlevel% equ 0 set "PYTHON_CMD=python"
if not defined PYTHON_CMD (
  py -3 --version >nul 2>&1
  if %errorlevel% equ 0 set "PYTHON_CMD=py -3"
)

if defined PYTHON_CMD (
  echo [预检查] SAP GUI 环境检查...
  %PYTHON_CMD% sap_preflight.py
  if %errorlevel% neq 0 (
    echo.
    echo [失败] SAP 预检查未通过，请先处理上方问题。
    pause
    exit /b 1
  )
  echo.
) else (
  echo [提示] 未找到 Python，跳过 sap_preflight.py 预检查。
  echo.
)

if not exist "%RECORDINGS_DIR%" (
  echo [错误] 未找到录制脚本目录:
  echo %RECORDINGS_DIR%
  echo.
  echo 请把你刚录制好的 VBS 放到上面这个目录，再重新运行本批处理。
  pause
  exit /b 1
)

dir /b /a-d "%RECORDINGS_DIR%\*.vbs" >nul 2>&1
if %errorlevel% neq 0 (
  echo [错误] 目录里没有找到任何 .vbs 录制脚本:
  echo %RECORDINGS_DIR%
  echo.
  echo 建议命名为 01-xxx.vbs、02-xxx.vbs，批处理会按文件名顺序依次执行。
  pause
  exit /b 1
)

set "SC_LOGISTICS_TARGET_XLSX=%TARGET_XLSX%"
set "SC_LOGISTICS_AUTO_XLSX=%AUTO_XLSX%"
set "SC_LOGISTICS_ROOT=%ROOT%"
set "SC_LOGISTICS_EXPORT_DIR=%EXPORT_DIR%"
set "SC_LOGISTICS_DATE_FROM=!YYYY!.!MM!.01"
set "SC_LOGISTICS_DATE_TO=!YYYY_MM_DD!"

echo [目标文件]
echo %SC_LOGISTICS_TARGET_XLSX%
echo.
echo [自动版输出]
echo %SC_LOGISTICS_AUTO_XLSX%
echo.
echo [SAP导出目录]
echo %SC_LOGISTICS_EXPORT_DIR%
echo.
echo [开始执行录制脚本]
echo Please keep SAP GUI logged in.
echo VBS files should read SC_LOGISTICS_* env vars when needed.
echo.

for %%F in ("%RECORDINGS_DIR%\*.vbs") do (
  echo -------------------------------------------------
  echo [执行] %%~nxF
  cscript //nologo "%%~fF"
  set "RUN_CODE=!errorlevel!"
  if not "!RUN_CODE!"=="0" (
    echo.
    echo [失败] 脚本执行出错: %%~nxF
    pause
    exit /b !RUN_CODE!
  )
)

echo.
echo [收尾] 复制生成 auto 版本...
powershell -NoProfile -Command "try { Copy-Item -LiteralPath '%TARGET_XLSX%' -Destination '%AUTO_XLSX%' -Force -ErrorAction Stop; exit 0 } catch { exit 1 }"
if %errorlevel% neq 0 (
  echo [失败] 无法生成 auto 文件，可能目标文件正在被 Excel 占用:
  echo %AUTO_XLSX%
  pause
  exit /b 1
)

echo.
echo =============================================
echo   完成！
echo   原文件: %TARGET_XLSX%
echo   Auto: %AUTO_XLSX%
echo =============================================
pause
